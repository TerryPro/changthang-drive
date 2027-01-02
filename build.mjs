// 打包成可直接双击的单文件：羌塘无人区.html
import {namcoPack} from './model/namco-pack.mjs';
import * as esbuild from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const at = (...p) => path.join(root, ...p);
const MOBILE=process.argv.includes('--mobile');
const outputRoot=MOBILE?at('.tools','android-web'):path.resolve(process.env.CHANGTHANG_OUT||root);
if(MOBILE){
  if(process.argv.includes('--web')||process.argv.includes('--full'))throw Error('移动版需单独构建');
  // Never reuse a private model, or stale script chunks, in a subsequent public build.
  if(existsSync(outputRoot)){
    if(await realpath(outputRoot)!==outputRoot||!existsSync(path.join(outputRoot,'.generated')))
      throw Error('请选择空的移动构建目录 '+outputRoot);
    await rm(outputRoot,{recursive:true});
  }
  await mkdir(path.join(outputRoot,'media'),{recursive:true});
  await writeFile(path.join(outputRoot,'.generated'),'Changthang Android assets');
}
await mkdir(outputRoot,{recursive:true});
const out=(...p)=>path.join(outputRoot,...p);

const localTank = process.argv.includes('--local-tank');
const OUT = localTank ? '羌塘无人区-V7.1.3写实版.html' : '羌塘无人区.html';
// --web：输出 dist/（JS 外置，便于 CDN 缓存），不改写离线版
const WEB = process.argv.includes('--web');
const FULL=process.argv.includes('--full');
const WAILS=process.argv.includes('--wails');
if(WAILS&&!FULL)throw Error('Wails desktop requires the HD bundle');
if(FULL&&WEB)throw Error('请单独构建高清版');
const pack=out(localTank?'full-local':'full');
const hd={'asphalt.jpg':'asphalt_04','ground_diff.jpg':'dry_ground_rocks','gravel.jpg':'rocky_trail','rock_diff.jpg':'cliff_side','scree_diff.jpg':'brown_mud_rocks_01'};
if(FULL){
  await mkdir(path.join(pack,'media'),{recursive:true});
  const manifest=JSON.parse(await readFile(at('hd/manifest.json'),'utf8'));
  async function checked(file){
    const bytes=await readFile(at('hd',file));
    if(createHash('sha256').update(bytes).digest('hex')!==manifest[file])throw Error('高清资源不匹配 '+file);
    return bytes;
  }
  await writeFile(path.join(pack,'NOTICE.txt'),await readFile(at('hd/NOTICE.txt')));
  for(const name of [...Object.values(hd),'snow_01']){
    const file=name+'_diff_4k.ktx2';
    await writeFile(path.join(pack,'media',file),await checked(file));
  }
  for(const file of ['basis_transcoder.wasm','basis_transcoder.js','README.md']){
    await writeFile(path.join(pack,'media',file),await readFile(at('node_modules/three/examples/jsm/libs/basis',file)));
  }
  await writeFile(path.join(pack,'media/nature.meshopt'),await checked('nature.meshopt'));
  await writeFile(path.join(pack,'serve.mjs'),await readFile(at('model/serve-full.mjs')));
  await writeFile(path.join(pack,'private.flag'),localTank?'1':'0');
  await writeFile(path.join(pack,'Start.cmd'),'@echo off\r\ncd /d "%~dp0"\r\nnode serve.mjs\r\npause\r\n');
}
if (localTank && WEB) throw new Error('本地车模不参与 Web 发布');
const allowed = JSON.parse(await readFile(at('free-assets.json'), 'utf8'));

// Only index filenames for offline builds. Private audio never enters the bundle or dist.
const localMusic = !WAILS && !MOBILE && !WEB && (!FULL||localTank) && existsSync(at('music')) ?
  (await readdir(at('music'), {withFileTypes:true}))
    .filter(entry=>entry.isFile() && /\.mp3$/i.test(entry.name))
    .map(entry=>entry.name).sort((a,b)=>a.localeCompare(b,'zh',{numeric:true})) : [];
const MIME = {
  '.wav':'audio/wav', '.bin': 'application/octet-stream',
  '.mp3': 'audio/mpeg',
  '.glb': 'model/gltf-binary',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.gif': 'image/gif', '.avif': 'image/avif', '.svg': 'image/svg+xml',
};

// In the source and HD editions the launcher fetches WebP files directly.
// Standalone HTML embeds them. The CDN build emits only the requested files.
const covers={};
for(const [name,digest] of Object.entries(allowed)){
  if(!name.startsWith('cover-')||FULL||MOBILE)continue;
  const data=await readFile(at('assets',name));
  if(createHash('sha256').update(data).digest('hex')!==digest)throw Error('场景预览指纹不符 '+name);
  if(WEB){
    await mkdir(out('dist','assets'),{recursive:true});
    const file=name.replace('.webp','-'+digest.slice(0,12)+'.webp');
    await writeFile(out('dist','assets',file),data);
    covers[name]='/assets/'+file;
  }else covers[name]='data:image/webp;base64,'+data.toString('base64');
}

// import assets from 'game-assets' => { 'sky.webp': 'data:image/webp;base64,...', ... }
const locationPhotos=await namcoPack(process.env.CHANGTHANG_PHOTOS);
// Do not make the JS parser minify 100+ MB of already encoded binary
// data. The standalone edition gets a literal data table before the IIFE.
let standaloneMedia;
const gameAssets = {
  name: 'game-assets',
  setup(build) {
    build.onResolve({ filter: /^game-assets$/ }, () => ({ path: 'game-assets', namespace: 'game-assets' }));
    build.onLoad({ filter: /.*/, namespace: 'game-assets' }, async () => {
      const dir = at('assets');
      const names = Object.keys(allowed).sort();
      const entries = await readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        if (e.name === '.DS_Store') continue;
        if (!e.isFile() || !names.includes(e.name)) throw new Error(`未审核的素材：${e.name}`);
      }
      const dict = {};
      async function include(key,data) {
        if(WEB){
          // Cache and stream only selected data and previews. Keeping the
          // complete album out of the JS graph also avoids base64 copies.
          const ext=path.extname(key),tag=createHash('sha256').update(data).digest('hex').slice(0,12);
          const name=path.basename(key,ext)+'-'+tag+ext;
          await writeFile(out('dist','assets',name),data);
          dict[key]='/assets/'+name;
        }else if(MOBILE){
          const name=key.replace('local/','private-');
          await writeFile(out('media',name),data);
          dict[key]='media/'+name;
        }else dict[key]=`data:${MIME[path.extname(key).toLowerCase()]};base64,${data.toString('base64')}`;
      }
      for (const name of names) {
        if(Object.hasOwn(covers,name))continue;
        if (!entries.some(e => e.isFile() && e.name === name)) throw new Error(`缺少基础版素材：${name}`);
        const data = await readFile(path.join(dir, name));
        if (createHash('sha256').update(data).digest('hex') !== allowed[name]) {
          throw new Error(`素材指纹不符：${name}，请先核对授权`);
        }
        if(!(MOBILE&&localTank&&name==='tank-parts.glb'))await include(name,data);
      }
      for(const {key,file} of locationPhotos)await include(key,await readFile(file));
      if (localTank) {
        // Private inputs live outside the audited public asset directory.
        for (const file of ['vehicle.glb','1.jpg','2.jpg','3.jpg','4.jpg','6.jpg']) {
          const data = await readFile(at('.tools','local-tank',file));
          await include('local/'+file,data);
        }
        delete dict['tank-parts.glb'];
      }
      if(FULL){
        for(const key of Object.keys(dict)){
          if(key==='nature.bin'){dict[key]='media/nature.meshopt';continue;}
          if(hd[key]){dict[key]='media/'+hd[key]+'_diff_4k.ktx2';continue;}
          const name=key.replace('local/','private-');
          await writeFile(path.join(pack,'media',name),Buffer.from(dict[key].split(',')[1],'base64'));
          dict[key]='media/'+name;
        }
        dict['snow']='media/snow_01_diff_4k.ktx2';
      }
      if(!FULL&&!WEB&&!MOBILE){
        standaloneMedia=JSON.stringify(dict);
        return {contents:'export default __OFFLINE_MEDIA__;',loader:'js'};
      }
      return { contents: `export default ${JSON.stringify(dict)};`, loader: 'js' };
    });
  },
};

// 防止内联内容提前结束 <script>/<style>，或让 HTML 解析器进入注释状态
const safeScript = (code) => code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '\\x3C!--');
const safeStyle = (css) => css.replace(/<\/(style)/gi, '<\\/$1');
const safeComment = (text) => text.replace(/--/g, '- -');

async function licenses(inputs) {
  // three 一定附带；其余按实际打进包里的依赖收集
  const packages = new Set(['three']);
  for (const input of Object.keys(inputs)) {
    const match = input.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)\//);
    if (match) packages.add(match[1]);
  }
  const blocks = [];
  for (const name of [...packages].sort()) {
    const dir = at('node_modules', name);
    const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license'].find((f) => existsSync(path.join(dir, f)));
    if (!file) throw new Error(`找不到依赖 ${name} 的 license 文件`);
    const { version } = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
    blocks.push(`${name} ${version}\n\n${(await readFile(path.join(dir, file), 'utf8')).trim()}`);
  }
  return blocks.join('\n\n');
}

const common = { absWorkingDir: root, bundle: true, write: false, minify: true, charset: 'utf8', logLevel: 'warning' };

const split=WEB||MOBILE;
const js = await esbuild.build({
  ...common,
  entryPoints: ['launch.js'],
  define: { __MOBILE__:JSON.stringify(MOBILE), __COVERS__:JSON.stringify(covers), __FULL__:JSON.stringify(FULL), __LOCAL_MP3__: WAILS?'globalThis.__DRIVE_SONGS__':JSON.stringify(localMusic), __LOCAL_TANK__: JSON.stringify(localTank) },
  format: split?'esm':'iife',
  splitting: split,
  platform: 'browser',
  target: MOBILE?'chrome100':'es2022',
  legalComments: 'inline',
  metafile: true,
  ...(split ? {outdir:'web-assets',chunkNames:'drive-[hash]'} : {outfile:'bundle.js'}),
  plugins: [gameAssets],
});

// 不允许 CSS 通过 url() 从任意路径绕过素材清单。
const css = await esbuild.build({
  ...common,
  entryPoints: [MOBILE?'mobile/style.css':'style.css'],
  outfile: 'bundle.css',
});

const template = await readFile(at('index.html'), 'utf8');
for (const mark of ['/*BUNDLE*/', '/*STYLE*/']) {
  const count = template.split(mark).length - 1;
  if (count !== 1) throw new Error(`index.html 中 ${mark} 应恰好出现 1 次，实际 ${count} 次`);
}

const entry=split?js.outputFiles.find(f=>path.basename(f.path)==='launch.js'):js.outputFiles[0];
const parts = {
  BUNDLE: (standaloneMedia?'const __OFFLINE_MEDIA__='+safeScript(standaloneMedia)+';':'')+safeScript(entry.text),
  STYLE: safeStyle(css.outputFiles[0].text),
};
let page = template;
if (localTank) page = page.replace('<title>羌塘无人区', '<title>羌塘无人区 V7.1.3 写实版（本地）');
let jsName;
if (split) {
  const tag = '<script>/*BUNDLE*/</script>';
  if (!page.includes(tag)) throw new Error(`index.html 中找不到 ${tag}`);
  jsName = `game-${createHash('sha256').update(parts.BUNDLE).digest('hex').slice(0, 16)}.js`;
  page = page.replace(tag, () => `<script type="module" src="/assets/${jsName}"></script>`);
}

// 单次替换 + 函数返回值：内容里的 $& 或占位符不会被二次处理
let html = page.replace(/\/\*(BUNDLE|STYLE)\*\//g, (_, key) => parts[key]);

const notice = `<!--
${safeComment(await readFile(at('LICENSE'), 'utf8'))}
Credits
${localTank ? 'Private build. 3D66 model 24328785 and textures are excluded from the ISC license. Do not distribute.' : ''}
- sky.webp: "Everestpanoram.jpg" by W. Mason Fuller (public domain), Kloppenheim 06 and Kloofendal 48d Partly Cloudy (Poly Haven, CC0).
- Ground textures: dry_ground_rocks, rocky_trail, gravelly_sand, cliff_side, brown_mud_rocks_01 (Poly Haven, CC0).
- V5 seven scenic sectors and V3 relief and tracks produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
- V7.1.3 terrain, seven route surveys and summit insets produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA. All rights reserved.
- X105 route, water and local ways © OpenStreetMap contributors, ODbL 1.0. https://github.com/TerryPro/changthang-drive/blob/main/data/expeditions.json
- Atlas: ESA WorldCover project 2020–2021. Contains modified Copernicus Sentinel data (2020, 2021) processed by ESA WorldCover consortium, CC BY 4.0. https://esa-worldcover.org/en/data-access
- Adapted OSM atlas database: https://github.com/TerryPro/changthang-drive/blob/main/data/atlas.json (ODbL 1.0)
- Road data © OpenStreetMap contributors (ODbL 1.0). https://www.openstreetmap.org/copyright
  Adapted database: https://github.com/TerryPro/changthang-drive/blob/main/data/roads.json
- Surface brightness derived from NASA EOSDIS GIBS, Terra MODIS Corrected Reflectance True Color.
- Asphalt 04, Boulder 01, Grass Medium 01 (Poly Haven, CC0).
- Vehicle sound: original loop source generated with Sound.
- HD edition uses Poly Haven asphalt_04, rocky_trail, dry_ground_rocks, cliff_side, brown_mud_rocks_01, snow_01 (CC0), Basis Universal (Apache 2.0) and meshoptimizer (MIT).
- Driving music: three original instrumentals generated with Sound, mixed for this game.

Field reference images from Wikimedia Commons and iNaturalist. Each retains its separate license.
The mapped lettering on the 3D pass stone adapts the image by 白云悠悠, CC BY-SA 3.0. The mapped face is shared under the same terms.
The Sonam Dargye plaque uses Liuxingy (CC BY-SA 4.0), the Sejila marker uses ping lin (CC BY-SA 3.0).
The Rutog gateway uses Eric Feng (CC BY-SA 2.0) and the historical checkpoint uses guan (CC BY 3.0).
Their cropped faces remain under their respective licenses. Each source is linked below.
${safeComment(locationPhotos.map(({photo:p})=>[p.title,p.author,p.source,p.license,p.terms].join(' | ')).join('\n'))}

Third-party licenses

${safeComment(await licenses(js.metafile.inputs))}
-->`;

const doctype = html.match(/^\uFEFF?\s*<!doctype[^>]*>/i);
html = doctype
  ? `${doctype[0]}\n${notice}${html.slice(doctype[0].length)}`
  : `<!doctype html>\n${notice}\n${html}`;

async function emit(file, content) {
  await writeFile(out(`${file}.tmp`), content);
  await rename(out(`${file}.tmp`), out(file));
  console.log(`已生成 ${file}（${(Buffer.byteLength(content) / 1048576).toFixed(2)} MB）`);
}

if(MOBILE){
  await mkdir(out('assets'),{recursive:true});
  for(const chunk of js.outputFiles)await emit('assets/'+(chunk===entry?jsName:path.basename(chunk.path)),chunk.contents);
  await emit('index.html',html);
}else if (WEB) {
  await mkdir(out('dist', 'assets'), { recursive: true });
  // 文件名带内容哈希：旧版本保留，同名文件不改写。先写 JS，再切换 index.html
  for(const chunk of js.outputFiles){
    if(chunk!==entry)await emit('dist/assets/'+path.basename(chunk.path),chunk.text);
  }
  const file = `dist/assets/${jsName}`;
  if (!existsSync(out(file))) await emit(file, parts.BUNDLE);
  else if ((await readFile(out(file), 'utf8')) !== parts.BUNDLE) throw new Error(`${file} 已存在且内容不同，未覆盖`);
  await emit('dist/index.html', html);
} else if(FULL){
  await writeFile(path.join(pack,'index.html'),html);
  console.log('高清资源版 '+pack);
} else {
  await emit(OUT, html);
}
