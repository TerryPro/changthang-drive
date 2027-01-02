// Wails uses a throwaway project for each build. Never embed the repository,
// the Go toolchain or a previous run's media in a personal or public EXE.
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {workspace} from '../windows/workspace.mjs';

if(process.platform!=='win32')throw Error('Build the Windows desktop edition on Windows.');
const src=fileURLToPath(new URL('.',import.meta.url)),root=path.resolve(src,'..');
const local=process.argv.includes('--local-tank');
const out=path.resolve(process.env.CHANGTHANG_OUT||path.join(root,'desktop','build','bin'));
const cache=path.resolve(process.env.CHANGTHANG_WINDOWS||path.join(os.tmpdir(),'ChangthangBuild'));
const {version}=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
const env={...process.env,GOWORK:'off'};
function run(bin,args,cwd,read=false){
  const r=spawnSync(bin,args,{cwd,env,windowsHide:true,encoding:'utf8',
    stdio:read?['ignore','pipe','inherit']:'inherit'});
  if(r.error)throw r.error;
  if(r.status!==0)throw Error(path.basename(bin)+' failed ('+r.status+')');
  return r.stdout?.trim();
}
const goPath=run('go',['env','GOPATH'],src,true).split(path.delimiter)[0];
const goBin=run('go',['env','GOBIN'],src,true)||path.join(goPath,'bin');
const installed=path.join(goBin,'wails.exe');
const cli=process.env.WAILS_CLI||(existsSync(installed)?installed:'wails.exe');
const ver=run(cli,['version'],src,true).match(/v2\.\d+\.\d+/)?.[0];
if(ver!=='v2.12.0')throw Error('Use the pinned CLI: go install github.com/wailsapp/wails/v2/cmd/wails@v2.12.0');

await fs.mkdir(out,{recursive:true});
const temp=await workspace(cache,'wails-');
try{
  const stage=temp.dir,project=path.join(stage,'app'),host=path.join(project,'host');
  env.CHANGTHANG_OUT=stage;
  run(process.execPath,['build.mjs','--full','--wails',...(local?['--local-tank']:[])],root);
  const hd=path.join(stage,local?'full-local':'full');
  const win=path.join(project,'build','windows');
  for(const folder of [win,host])await fs.mkdir(folder,{recursive:true});
  for(const file of ['go.mod','go.sum','main.go','resources.go','selftest.go','selftest.js','host/desktop.js']){
    await fs.copyFile(path.join(src,file),path.join(project,file));
  }
  const config=JSON.parse(await fs.readFile(path.join(src,'wails.json'),'utf8'));
  config.info.productVersion=version;
  config.info.productName='羌塘驾驶 · '+(local?'高清写实版':'高清基础版');
  await fs.writeFile(path.join(project,'wails.json'),JSON.stringify(config,null,2));
  await fs.copyFile(path.join(root,'windows','drive.ico'),path.join(win,'icon.ico'));
  const input=await fs.readFile(path.join(hd,'index.html'),'utf8');
  if(!input.includes('globalThis.__DRIVE_SONGS__')||!input.includes('</head>'))throw Error('Missing desktop boot hook');
  await fs.writeFile(path.join(host,'index.html'),input.replace('</head>',
    '<script src="/playlist.js"></script><script src="/desktop.js" defer></script></head>'));
  // Move just the verified media, not Start.cmd, private.flag or serve.mjs.
  const media=path.join(hd,'media'),files=await fs.readdir(media);
  if(files.some(n=>n.startsWith('private-'))!==local)throw Error('Incorrect vehicle assets');
  if(files.filter(n=>n.endsWith('.ktx2')).length!==6)throw Error('HD textures missing');
  const refs=files.filter(n=>/^(namco|range)-\d+\.jpg$/.test(n));
  await fs.rename(media,path.join(host,'media'));
  const songs=[];
  if(local){
    const library=path.join(root,'music');
    const list=await fs.readdir(library,{withFileTypes:true}).catch(err=>{
      if(err.code==='ENOENT')return [];throw err;
    });
    await fs.mkdir(path.join(host,'audio'));
    const personal=list.filter(f=>f.isFile()&&/\.mp3$/i.test(f.name));
    personal.sort((a,b)=>a.name.localeCompare(b.name,'zh',{numeric:true}));
    for(const f of personal){
      await fs.copyFile(path.join(library,f.name),path.join(host,'audio',String(songs.length).padStart(4,'0')+'.mp3'));
      songs.push(f.name);
    }
  }
  await fs.writeFile(path.join(host,'build.json'),JSON.stringify({version,private:local,songs}));
  const notices=[await fs.readFile(path.join(hd,'NOTICE.txt'),'utf8'),
    input.match(/<!--([\s\S]*?)-->/)?.[1]||''];
  // Include licences for linked dependencies in the desktop F1 panel.
  const deps=run('go',['list','-tags','desktop,production,webview2_error','-deps','-f',
    '{{if .Module}}{{.Module.Dir}}{{end}}','.'],project,true);
  for(const dir of [...new Set(deps.split(/\r?\n/))].sort()){
    if(!dir||dir===project)continue;
    const license=(await fs.readdir(dir)).find(f=>/^licen[cs]e(\.md|\.txt)?$/i.test(f));
    if(license)notices.push(path.basename(dir)+'\n'+await fs.readFile(path.join(dir,license),'utf8'));
  }
  await fs.writeFile(path.join(host,'notice.txt'),notices.join('\n\n'));
  console.log('Wails',ver,'HD ·',files.length,'assets,',refs.length,'reference images,',songs.length,'personal tracks');
  // All embed inputs already exist. Avoid a second package scan by the CLI.
  run(cli,['build','-platform','windows/amd64','-s','-skipbindings','-skipembedcreate','-m','-nosyncgomod',
    '-trimpath','-webview2','error','-nocolour','-o','ChangthangDrive.exe'],project);
  const binary=path.join(project,'build','bin','ChangthangDrive.exe');
  const edition=local?'高清写实版':'高清基础版';
  const target=path.join(out,'羌塘驾驶-V'+version+'-'+edition+'-Wails.exe');
  await fs.copyFile(binary,target);
  console.log(target,((await fs.stat(target)).size/1048576).toFixed(1),'MiB');
}finally{
  await temp.clean();
}
