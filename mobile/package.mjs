// Build a clean offline web tree, sync Capacitor, then sign a local test APK.
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,copyFileSync,statSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const win=process.platform==='win32',env={...process.env};
const local=process.argv.includes('--local-tank');
const output=path.resolve(env.CHANGTHANG_APK_OUT||path.join(root,'.tools','apk'));
const java=win?'java.exe':'java';
const android=path.join(root,'android');
function run(bin,args,cwd=root){
  const result=spawnSync(bin,args,{env,cwd,stdio:'inherit'});
  if(result.error)throw result.error;
  if(result.status!==0)process.exit(result.status||1);
}

if(win){
  const programs=env.ProgramFiles;
  const javaDir=path.join(programs,'Java');
  const candidates=[env.CHANGTHANG_JDK,env.JAVA_HOME,path.join(programs,'Android','Android Studio','jbr')];
  if(existsSync(javaDir))for(const dir of readdirSync(javaDir))candidates.push(path.join(javaDir,dir));
  const jdk=candidates.find(home=>{
    if(!home||!existsSync(path.join(home,'bin',java)))return false;
    const test=spawnSync(path.join(home,'bin',java),['-version'],{encoding:'utf8'});
    return /version "21[."]/.test(test.stderr);
  });
  if(!jdk)throw Error('请将 CHANGTHANG_JDK 指向 JDK 21。');
  env.JAVA_HOME=jdk;
  env.ANDROID_HOME??=env.ANDROID_SDK_ROOT||path.join(env.LOCALAPPDATA,'Android','Sdk');
}
run(process.execPath,['build.mjs','--mobile',...(local?['--local-tank']:[])]);
run(process.execPath,['node_modules/@capacitor/cli/bin/capacitor','sync','android']);
const args=[':app:assemblePersonal','--console=plain','--max-workers=4'];
if(win)run(env.ComSpec||'cmd.exe',['/d','/c','gradlew.bat',...args],android);
else run('sh',['gradlew',...args],android);
mkdirSync(output,{recursive:true});
const apk=path.join(output,'Changthang-7.1.1'+(local?'-Mate70':'')+'.apk');
copyFileSync(path.join(android,'app/build/outputs/apk/personal/app-personal.apk'),apk);
console.log('已生成个人测试包',apk,(statSync(apk).size/1048576).toFixed(1),'MiB');
