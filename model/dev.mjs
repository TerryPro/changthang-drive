// Direct ES modules in Chrome, using the same assets as the HD edition.
// Only known game resources are accessible. No build output or installation.
import http from 'node:http';
import {readFile,readdir,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const types={html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',json:'application/json',jpg:'image/jpeg',
  wasm:'application/wasm',webp:'image/webp',glb:'model/gltf-binary',ktx2:'image/ktx2',mp3:'audio/mpeg',wav:'audio/wav'};
const hd={'asphalt.jpg':'asphalt_04','ground_diff.jpg':'dry_ground_rocks','gravel.jpg':'rocky_trail','rock_diff.jpg':'cliff_side','scree_diff.jpg':'brown_mud_rocks_01'};

export async function serveSource({local=false,source=root,port=0,photoDir}={}){
  const files=new Map(),assets={};
  const mount=(url,file)=>files.set('/'+url,path.resolve(root,file));
  const asset=(key,url,file)=>{mount(url,file);assets[key]='/'+url;};
  for(const file of await readdir(source)){
    if(/^[\w-]+\.(js|css)$/.test(file))mount(file,path.join(source,file));
  }
  for(const file of ['atlas','highlights','roads','expeditions'])mount('data/'+file+'.json','data/'+file+'.json');
  for(const file of Object.keys(JSON.parse(await readFile(path.join(root,'free-assets.json'),'utf8')))){
    if(file==='tank-parts.glb'&&local)continue;
    if(file==='nature.bin')asset(file,'media/nature.meshopt','hd/nature.meshopt');
    else if(hd[file])asset(file,'media/'+hd[file]+'.ktx2','hd/'+hd[file]+'_diff_4k.ktx2');
    else asset(file,'media/'+file,'assets/'+file);
  }
  asset('snow','media/snow.ktx2','hd/snow_01_diff_4k.ktx2');
  for(const f of ['basis_transcoder.wasm','basis_transcoder.js'])mount('media/'+f,'node_modules/three/examples/jsm/libs/basis/'+f);
  if(local)for(const f of ['vehicle.glb','1.jpg','2.jpg','3.jpg','4.jpg','6.jpg'])asset('local/'+f,'media/private-'+f,'.tools/local-tank/'+f);
  // Optional local preview. Expose only numeric thumbnails and catalog data,
  // never a pack's HTML, full-size originals or other private files.
  if(photoDir){
    const base=path.resolve(photoDir);
    const catalog=JSON.parse(await readFile(path.join(base,'catalog.json'),'utf8'));
    if(catalog.route!=='namco'||!catalog.stops?.length)throw Error('请指定纳木错东岸实拍图集目录');
    asset('routePhotos','field/route-photos.js','model/route-photos.js');
    mount('field/card.css','model/route-photos.css');
    mount('field/catalog.json',path.join(base,'catalog.json'));
    for(const file of await readdir(path.join(base,'preview'),{withFileTypes:true})){
      if(file.isFile()&&/^\d+\.jpg$/.test(file.name))
        mount('field/'+file.name,path.join(base,'preview',file.name));
    }
  }
  const songs=!local?[]:(await readdir(path.join(root,'music'),{withFileTypes:true}).catch(()=>[]))
    .filter(f=>f.isFile()&&/\.mp3$/i.test(f.name)).map(f=>f.name).sort((a,b)=>a.localeCompare(b,'zh',{numeric:true}));
  for(const s of songs)mount('music/'+encodeURIComponent(s),'music/'+s);
  const imports={three:'/three/build/three.module.js','three/addons/':'/three/examples/jsm/','game-assets':'/assets.js'};
  const entry=files.has('/launch.js')?'/launch.js':'/main.js';
  const script='<script type="importmap">'+JSON.stringify({imports})+'</script><script>const __FULL__=true,__LOCAL_TANK__='+local+',__LOCAL_MP3__='+JSON.stringify(songs).replaceAll('<','\\u003c')+';</script><script type="module" src="'+entry+'"></script>';
  const server=http.createServer(async(req,res)=>{
    const url=req.url.split('?')[0];
    const refuse=()=>res.writeHead(404).end();
    if(req.headers.host!=='127.0.0.1:'+server.address().port||!['GET','HEAD'].includes(req.method))return refuse();
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Cache-Control','no-store');
    try{
      if(url==='/'||url==='/index.html'){
        const html=await readFile(path.join(source,'index.html'),'utf8');
        res.writeHead(200,{'Content-Type':types.html}).end(html.replace('<style>/*STYLE*/</style>','<link rel="stylesheet" href="/style.css">').replace('<script>/*BUNDLE*/</script>',()=>script));return;
      }
      if(url==='/assets.js'){res.writeHead(200,{'Content-Type':types.js}).end('export default '+JSON.stringify(assets));return;}
      const isThree=/^\/three\/(?:build|examples\/jsm)\/(?:[\w-]+\/)*[\w.-]+\.js$/.test(url);
      const file=isThree?path.join(root,'node_modules',url):files.get(url);
      if(!file)return refuse();
      const size=(await stat(file)).size;
      const type=types[path.extname(file).slice(1).toLowerCase()]||'application/octet-stream';
      res.writeHead(200,{'Content-Length':size,'Content-Type':type});
      if(req.method==='HEAD')return res.end();
      createReadStream(file).on('error',()=>res.destroy()).pipe(res);
    }catch{refuse();}
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
  return {url:'http://127.0.0.1:'+server.address().port+'/',close:()=>server.close()};
}
if(path.resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)){
  const {url}=await serveSource({port:Number(process.env.PORT||51860),local:process.argv.includes('--local-tank'),photoDir:process.env.CHANGTHANG_PHOTOS});
  console.log(url);
}
