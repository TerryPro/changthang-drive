// Re-render an identical pose late in the route. Thin dashboard trim used to
// shimmer even when the simulation had not advanced a single tick.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {serveSource} from './dev.mjs';
const html=resolve(process.env.CHANGTHANG_OUT||'.','羌塘无人区-V7.1.2写实版.html');
const direct=process.argv.includes('--source');
const browser=await chromium.launch({channel:'chrome',args:direct?['--enable-gpu']:['--enable-unsafe-swiftshader']});
let host;
try{
  const p=await browser.newPage({viewport:{width:960,height:470}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300));});
  p.setDefaultTimeout(130000);
  if(direct)host=await serveSource({local:true});
  await p.goto((host?.url||pathToFileURL(html).href)+'?test&alignment='+(direct?'scenic':'highlights')+'&route=g219&time=day&weather=clear&quality=high&optics=film');
  await p.waitForFunction(()=>!!window.game);
  await p.evaluate(()=>{game.reset(13440);game.action('driver');game.step(7);});
  for(let i=0;i<3;i++)await p.keyboard.press('i');
  const result=await p.evaluate(()=>{
    const {renderer,render,step,drive}=game;
    const source=renderer.domElement;
    if(!renderer.extensions.has('EXT_color_buffer_float'))throw Error('Float render target required for test');
    const scratch=document.createElement('canvas');scratch.width=960;scratch.height=470;
    const ctx=scratch.getContext('2d',{willReadFrequently:true});
    const sample=()=>{
      render();ctx.drawImage(source,0,0,960,470);
      return ctx.getImageData(30,155,870,295).data;
    };
    let prior=sample();
    function check(dt){
      let changed=0,delta=0;
      for(let i=0;i<9;i++){
        if(dt)step(dt);
        const pixels=sample();
        for(let j=1;j<pixels.length;j+=4){
          const diff=Math.abs(pixels[j]-prior[j]);
          changed+=Number(diff>24);delta+=diff;
        }
        prior=pixels;
      }
      return {changed:changed/9,mean:delta/(870*295*9)};
    }
    const still=check(0),s=drive.s,moving=check(1/30);
    return {still,moving,distance:drive.s-s,gl:renderer.getContext().getError()};
  });
  console.log('Dashboard, 960 x 470',result);
  assert(result.still.mean<.6 && result.still.changed<700,'static cockpit shimmer');
  assert(result.distance>2 && result.moving.mean<2.6,'driving reprojection');
  assert.equal(result.gl,0);
  assert.deepEqual(errors,[]);
}finally{host?.close();await browser.close()}
