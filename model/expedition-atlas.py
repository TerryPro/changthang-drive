"""Bake the north-up V6 maps using the existing Sentinel-2 COG reader."""
from pathlib import Path
import json,hashlib,importlib.util
from PIL import Image

root=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('atlas',root/'model/map-build.py')
atlas=importlib.util.module_from_spec(spec)
spec.loader.exec_module(atlas)
routes=json.loads((root/'data/expeditions.json').read_text('utf8'))
atlas.level_for=lambda w:2 if w>38000 else 1
todo={key:(None,r['bounds'],r['width']) for key,r in routes.items()}
atlas.cache_rgb(todo)
manifest=json.loads((root/'free-assets.json').read_text('utf8'))
for key,(_,bounds,w) in todo.items():
    name='expedition-'+key+'.webp'
    path=root/'assets'/name
    print('map',name,flush=True)
    Image.fromarray(atlas.satellite(bounds,w)).save(path,quality=85,method=5)
    manifest[name]=hashlib.sha256(path.read_bytes()).hexdigest()
(root/'free-assets.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
