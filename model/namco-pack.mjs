// Only verified, unmodified Wikimedia Commons previews. Originals, extra
// photos in a user's album and executable content never enter the build.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const cache=join(root,'.tools','namco','preview');
const {photos:namco}=JSON.parse(await readFile(join(root,'data','namco-photos.json'),'utf8'));
const routes=JSON.parse(await readFile(join(root,'data','range-photos.json'),'utf8'));
const photos=[...namco,...Object.values(routes).flat()];
const valid=(p,data)=>createHash('sha256').update(data).digest('hex')===p.previewSHA256;
export async function namcoPack(dir){
  const found=[];
  for(const photo of photos){
    const name=photo.id+'.jpg';
    for(const base of dir?[join(dir,'preview'),cache]:[cache]){
      const file=join(base,name);
      const bytes=await readFile(file).catch(e=>{if(e.code!=='ENOENT')throw e});
      if(!bytes)continue;
      if(!valid(photo,bytes))throw Error('实拍文件校验失败 '+name);
      found.push({file,name,key:(namco.includes(photo)?'namco-':'range-')+name,photo});
      break;
    }
  }
  return found;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  await mkdir(cache,{recursive:true});
  const group=process.argv[2];
  if(group&&group!=='namco'&&!routes[group])throw Error('未知实拍线路');
  const queue=group==='namco'?namco:routes[group]??photos;
  for(const photo of queue){
    const out=join(cache,photo.id+'.jpg');
    const saved=await readFile(out).catch(()=>null);
    if(saved&&valid(photo,saved))continue;
    const url=new URL(photo.previewURL);
    if(url.protocol!=='https:'||!['upload.wikimedia.org','thumb.wikimedia.org'].includes(url.host))throw Error('Invalid preview URL');
    for(let attempt=0;attempt<4;attempt++){
      const res=await fetch(url,{headers:{'User-Agent':'ChangthangDrive/7.1 (https://github.com/TerryPro/changthang-drive)'},signal:AbortSignal.timeout(50000)}).catch(()=>null);
      if(res?.ok){
        const data=Buffer.from(await res.arrayBuffer());
        if(!valid(photo,data))throw Error('来源图已更新，请人工复核 '+photo.source);
        await writeFile(out,data);
        break;
      }
      if(attempt===3)throw Error('下载失败 '+photo.source);
      await new Promise(done=>setTimeout(done,Math.max(3,Number(res?.headers.get('retry-after'))||0)*1000));
    }
    await new Promise(done=>setTimeout(done,1500));
  }
  console.log('已校验实拍参考图',queue.length);
}
