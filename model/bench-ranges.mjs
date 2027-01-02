// Time the unmodified game loop. Keep all launches from one invocation and
// require every run, including the last warm run, to meet both criteria.
import {spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import routes from '../data/expeditions.json' with {type:'json'};
const folder=process.env.BENCH_DIR||'.tools/v71/rates';
const samples={wild:21200,g109:37600,g318:20250,g219:26350,everest:20600,kailash:39500,namco:41875};
const rounds=Number(process.env.ROUNDS||2);
if(!Number.isInteger(rounds)||rounds<1)throw Error('Invalid count');
const roads=process.env.ROADS?.split(',')??Object.keys(samples);
if(roads.some(id=>!Object.hasOwn(samples,id)))throw Error('Invalid route selection');
const runs=Object.fromEntries(roads.map(id=>[id,[]]));
const batch=new Date().toISOString().replaceAll(':','-');
const raw=join(folder,batch);
await mkdir(raw,{recursive:true});
for(const id of roads)await writeFile(join(folder,id+'-rate.json'),JSON.stringify({id,batch,pending:true}));
for(let round=1;round<=rounds;round++)for(const id of roads){
  const m=samples[id],game=routes[id].samples[m/25][4],name=id+'-'+round;
  const child=spawnSync(process.execPath,[fileURLToPath(new URL('./live-bench.mjs',import.meta.url)),name],{
    env:{...process.env,ALIGNMENT:'scenic',ROAD:id,START:String(game),ONLY_DRIVER:'1',SAMPLE_SECONDS:'10',BENCH_DIR:raw,
      WIDTH:'1280',HEIGHT:'720',RESOLUTION:'fixed',QUALITY:'high',OPTICS:'film'},stdio:'inherit'});
  if(child.status!==0)throw Error('Benchmark failed '+id);
  const result=JSON.parse(await readFile(join(raw,name+'.json'),'utf8'));
  const frame=result.tests[0],params=new URLSearchParams(result.url);
  const requested={route:id,alignment:'scenic',car:'tank300',quality:'high',resolution:'fixed',optics:'film',time:'day',weather:'clear'};
  const valid=new URLSearchParams(result.launch).get('drive')==='1'&&Object.entries(requested).every(([k,v])=>params.get(k)===String(v));
  if(!valid||!result.film||frame.mode!=='cabin'||+frame.from<42||frame.buffer.join('x')!=='1280x720'||
    frame.ms<10000||frame.gl!==0||frame.frames!==frame.times.length)throw Error('Invalid measurement '+name);
  // Decide using raw intervals, not rounded FPS or a pooled percentile.
  const elapsed=frame.times.reduce((sum,n)=>sum+n,0);
  const sorted=[...frame.times].sort((a,b)=>a-b);
  const fps=frame.frames*1000/elapsed,p95=sorted[Math.ceil(sorted.length*.95)-1];
  const record={id,round,reference:m,drive:game,fps:frame.fps,p95:frame.p95Ms,frames:frame.frames,
    p99:+sorted[Math.ceil(sorted.length*.99)-1].toFixed(2),over50:sorted.filter(n=>n>50).length,
    ms:frame.ms,gpu:result.gpu,privateCar:process.env.LOCAL_TANK!=='0',
    file:batch+'/'+name+'.json',pass:fps>=45&&p95<=33.3+1e-6};
  const seq=runs[id];seq.push(record);
  const summary={id,batch,rounds,pending:round<rounds,runs:seq.length,measurements:seq,
    fps:Math.min(...seq.map(x=>x.fps)),p95:Math.max(...seq.map(x=>x.p95)),
    pass:round===rounds&&rounds>=2&&seq.every(x=>x.pass&&x.privateCar)};
  await writeFile(join(folder,id+'-rate.json'),JSON.stringify(summary,null,2));
  console.log('MEASURED',id,round,record.fps,record.p95,record.p99,record.pass);
}
