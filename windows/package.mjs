// npm run build:exe[:local]. Build only from a clean staging directory: stale private assets
// must never end up in the public binary. No HTTP server or asset extraction at runtime.
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {workspace} from './workspace.mjs';
import {mkdir,readFile,writeFile,copyFile,readdir,rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
const root=fileURLToPath(new URL('../',import.meta.url));
if(process.platform!=='win32')throw Error('The desktop build requires Windows and MSVC x64.');
const local=process.argv.includes('--local-tank');
const cache=path.resolve(process.env.CHANGTHANG_WINDOWS||path.join(os.tmpdir(),'ChangthangBuild'));
const out=path.resolve(process.env.CHANGTHANG_OUT||root);
await Promise.all([cache,out].map(dir=>mkdir(dir,{recursive:true})));
const work=await workspace(cache,'win64-');
try{await pack(work.dir);}finally{await work.clean();}
async function pack(stage){
const bundle=path.join(stage,local?'full-local':'full');
const name=local?'羌塘无人区-V7.1.3高清写实版.exe':'羌塘无人区-V7.1.3高清基础版.exe';
function run(cmd,args){
  const r=spawnSync(cmd,args,{cwd:root,env:{...process.env,CHANGTHANG_OUT:stage},windowsHide:true,stdio:'inherit'});
  if(r.error)throw r.error;
  if(r.status!==0)throw Error(cmd+' failed ('+r.status+')');
}
run(process.execPath,['build.mjs','--full',...(local?['--local-tank']:[])]);
const types={html:'text/html; charset=utf-8',bin:'application/octet-stream',glb:'model/gltf-binary',
  js:'text/javascript',wasm:'application/wasm',wav:'audio/wav',jpg:'image/jpeg',mp3:'audio/mpeg',
  webp:'image/webp',ktx2:'image/ktx2',meshopt:'application/octet-stream',txt:'text/plain; charset=utf-8'};
const catalog=[],resources=[];
async function add(url,file) {
  const num=200+catalog.length;
  const type=types[url.split('.').pop().toLowerCase()];
  if(!type||!/^[a-zA-Z0-9%_.~!'()*\/-]+$/.test(url))throw Error('Unexpected asset '+url);
  const data='data'+num+'.raw';
  await copyFile(file,path.join(stage,data));
  catalog.push('{'+num+',L"'+url+'",L"'+type+'"}');
  resources.push(num+' RCDATA "'+data+'"');
}
const licensePanel=`<script>
addEventListener('keydown',async e=>{
  if(e.code!=='F1')return;
  e.preventDefault();e.stopImmediatePropagation();
  const old=document.getElementById('desktop-notice');if(old){old.close();return}
  const panel=document.createElement('dialog');
  panel.id='desktop-notice';
  panel.style='margin:auto;max-width:min(90vw,880px);padding:24px;border:1px solid #527076;border-radius:18px;background:#102832;color:#fff6e7';
  const close=document.createElement('button');close.textContent='羌塘无人区  /  组件许可　　　　关闭 ×';
  panel.append(close);document.body.append(panel);panel.showModal();close.onclick=()=>panel.close();panel.onclose=()=>panel.remove();
  for(const file of ['notice.txt','loader-license.txt','loader-notice.txt']){
    const pre=document.createElement('pre');pre.style='text-align:left;white-space:pre-wrap;margin-top:22px;font-size:12px;user-select:text';
    pre.textContent=await (await fetch(file)).text();panel.append(pre);
  }
},true);
</script>`;
const html=(await readFile(path.join(bundle,'index.html'),'utf8')).replace('</head>',licensePanel+'</head>');
await writeFile(path.join(bundle,'desktop.html'),html);
await add('index.html',path.join(bundle,'desktop.html'));
await add('notice.txt',path.join(bundle,'NOTICE.txt'));
for(const file of ['loader-license.txt','loader-notice.txt']){
  const id=200+catalog.length;
  catalog.push('{'+id+',L"'+file+'",L"text/plain; charset=utf-8"}');
  resources.push(id+' RCDATA "'+file+'"');
}
for(const file of (await readdir(path.join(bundle,'media'))).sort()){
  if(file==='README.md')continue;
  if(!local&&file.startsWith('private-'))throw Error('Private asset in public build');
  await add('media/'+file,path.join(bundle,'media',file));
}
if(local){
  const music=path.join(root,'music');
  const files=await readdir(music,{withFileTypes:true}).catch(e=>{if(e.code==='ENOENT')return [];throw e});
  for(const f of files)if(f.isFile()&&/\.mp3$/i.test(f.name))await add('music/'+encodeURIComponent(f.name),path.join(music,f.name));
}
await copyFile(path.join(root,'windows','drive.ico'),path.join(stage,'drive.ico'));
await writeFile(path.join(stage,'catalog.h'),'constexpr wchar_t profile[]=L"'+(local?'HD-Local':'HD-Public')+'";\nconstexpr Asset assets[]={\n'+catalog.join(',\n')+'\n};\n');
const [a,b,c]=JSON.parse(await readFile(path.join(root,'package.json'),'utf8')).version.split('.').map(Number);
await writeFile(path.join(stage,'game.rc'),`#pragma code_page(65001)
1 ICON "drive.ico"
1 VERSIONINFO
FILEVERSION ${a},${b},${c},0
PRODUCTVERSION ${a},${b},${c},0
FILEOS 0x40004
FILETYPE 1
BEGIN
 BLOCK "StringFileInfo"
 BEGIN
  BLOCK "080404b0"
  BEGIN
   VALUE "FileDescription", "羌塘无人区 · ${local?'高清写实版':'高清基础版'}"
   VALUE "ProductName", "Changthang Drive"
   VALUE "FileVersion", "${a}.${b}.${c}"
   VALUE "ProductVersion", "${a}.${b}.${c}"
  END
 END
 BLOCK "VarFileInfo"
 BEGIN
  VALUE "Translation", 0x804,1200
 END
END
${resources.join('\n')}
`);
run('powershell.exe',['-NoProfile','-NonInteractive','-File',path.join(root,'windows','compile.ps1'),'-Stage',stage,'-Cache',cache]);
const target=path.join(out,name);
await copyFile(path.join(stage,'game.exe'),target+'.tmp');
await rename(target+'.tmp',target);
const buffer=await readFile(target);
console.log(target,(buffer.length/1048576).toFixed(2)+' MiB',catalog.length+' resources',createHash('sha256').update(buffer).digest('hex'));
}
