// Exercise the actual binary from an otherwise empty directory. The
// executable has no Go/Node on PATH and the test uses a separate profile.
import {copyFile,readFile,readdir,mkdir,stat} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {workspace} from '../windows/workspace.mjs';

const src=fileURLToPath(new URL('.',import.meta.url));
const local=process.argv.includes('--local-tank');
const {version}=JSON.parse(await readFile(path.join(src,'../package.json'),'utf8'));
const output=path.resolve(process.env.CHANGTHANG_OUT||path.join(src,'build','bin'));
const from=path.join(output,'羌塘驾驶-V'+version+'-'+(local?'高清写实版':'高清基础版')+'-Wails.exe');
const work=await workspace(process.env.CHANGTHANG_WINDOWS||os.tmpdir(),'desktop-test-');
const qa=path.resolve(process.env.CHANGTHANG_QA||path.join(src,'build','checks'));
const folder=path.join(work.dir,'单文件 试驾'),app=path.join(folder,'高原驾驶.exe');
const prefix=local?'local':'public';
async function run(resume){
  const env={...process.env,TMP:work.dir,TEMP:work.dir,DRIVE_CHECK_ROADS:process.env.ROADS||'',
    DRIVE_CHECK_RESUME:resume?'1':'0'};
  for(const k of Object.keys(env))if(k.toLowerCase()==='path')env[k]=process.env.SystemRoot+'\\System32';
  const proc=spawn(app,['--self-test'],{cwd:folder,windowsHide:true,env,stdio:['ignore','pipe','pipe']});
  console.log('EXE',proc.pid,(await stat(app)).size);
  let log='';
  proc.stdout.on('data',data=>{log+=data;process.stdout.write(data)});
  proc.stderr.on('data',data=>process.stderr.write(data));
  const timeout=setTimeout(()=>proc.kill(),resume?60000:580000);
  try{
    const exit=await new Promise((resolve,reject)=>{proc.once('error',reject);proc.once('close',resolve)});
    assert.equal(exit,0,'native exit');
    assert(!log.includes('FAIL')&&log.includes('COMPLETE'),'self test did not finish');
    if(resume)assert(log.includes('PASS persistence'));
    else assert(log.includes('PASS route')&&log.includes('tracks, decode'));
  }finally{clearTimeout(timeout)}
}
try{
  await mkdir(folder);await mkdir(qa,{recursive:true});
  await copyFile(from,app);
  await run(false);
  assert.deepEqual(await readdir(folder),['高原驾驶.exe']);
  if(!process.env.ROADS||process.env.ROADS.split(',').includes('g318'))
    await copyFile(path.join(work.dir,'drive-qa-view.jpg'),path.join(qa,prefix+'-cockpit.jpg'));
  await mkdir(path.join(folder,'music'));
  await copyFile(path.join(src,'../assets/lake-light.mp3'),path.join(folder,'music','旅途 #01 新歌曲.mp3'));
  await run(true);console.log('PASS native close and re-open');
}finally{await work.clean()}
