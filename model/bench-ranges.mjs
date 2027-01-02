// Each scene is timed in a separate Chrome launch. Normal game loop, no
// simulated time steps. Fixed setting, same dashboard and actual GPU only.
import {spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import routes from '../data/expeditions.json' with {type:'json'};
const folder=process.env.BENCH_DIR||'.tools/v71/rates';
const samples={wild:21200,g109:37600,g318:20250,g219:26350,everest:20600,kailash:39500};
await mkdir(folder,{recursive:true});
for(const [id,m] of Object.entries(samples)){
  if(process.env.ROADS&&!process.env.ROADS.split(',').includes(id))continue;
  const game=routes[id].samples[m/25][4];
  const child=spawnSync(process.execPath,[fileURLToPath(new URL('./live-bench.mjs',import.meta.url)),id],{
    env:{...process.env,ALIGNMENT:'scenic',ROAD:id,START:String(game),ONLY_DRIVER:'1',BENCH_DIR:folder,
      WIDTH:'1280',HEIGHT:'720',RESOLUTION:'fixed',QUALITY:'high',OPTICS:'film'},stdio:'inherit'});
  if(child.status!==0)throw Error('Benchmark failed '+id);
  const result=JSON.parse(await readFile(join(folder,id+'.json'),'utf8'));
  const frame=result.tests[0];
  if(frame.buffer.join('x')!=='1280x720'||frame.ms<10000||frame.gl!==0)throw Error('Invalid measurement '+id);
  const record={id,reference:m,drive:game,fps:frame.fps,p95:frame.p95Ms,frames:frame.frames,
    ms:frame.ms,gpu:result.gpu,pass:frame.fps>=45&&frame.p95Ms<=1000/30};
  await writeFile(join(folder,id+'-rate.json'),JSON.stringify(record,null,2));
  console.log('MEASURED',JSON.stringify(record));
}