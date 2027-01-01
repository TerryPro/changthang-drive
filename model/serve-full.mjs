// Serve only the game's own files on loopback. No directory listings.
import http from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
const types={html:'text/html; charset=utf-8',js:'text/javascript',wasm:'application/wasm',jpg:'image/jpeg',webp:'image/webp',mp3:'audio/mpeg',wav:'audio/wav',ktx2:'image/ktx2'};
const music=new URL('../music/',import.meta.url);
const privateBuild=await readFile(new URL('private.flag',import.meta.url),'utf8').catch(()=>'0');
const tracks=new Map();
if(privateBuild==='1'){
  for(const f of await readdir(music,{withFileTypes:true}).catch(()=>[])){
    if(f.isFile()&&/\.mp3$/i.test(f.name))tracks.set('music/'+encodeURIComponent(f.name),new URL(encodeURIComponent(f.name),music));
  }
}
const server=http.createServer(async(req,res)=>{
  const path=req.url.split('?')[0].slice(1)||'index.html';
  if(!['GET','HEAD'].includes(req.method) || req.headers.host!=='127.0.0.1:'+server.address().port ||
    !(tracks.has(path)||path==='index.html'||/^media\/[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(path))){
    res.writeHead(404).end();return;
  }
  try{
    const data=await readFile(tracks.get(path)??new URL(path,import.meta.url));
    res.writeHead(200,{'content-type':types[path.split('.').pop().toLowerCase()]||'application/octet-stream','cross-origin-resource-policy':'same-origin','content-length':data.length});
    res.end(data);
  }catch{res.writeHead(404).end();}
});
server.listen(process.env.PORT?Number(process.env.PORT):51875,'127.0.0.1',()=>{
  const url='http://127.0.0.1:'+server.address().port+'/';
  console.log(url);
  if(process.platform==='win32'&&!process.argv.includes('--headless'))spawn('explorer.exe',[url],{windowsHide:true});
});
