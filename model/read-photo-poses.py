"""Read camera metadata from verified Commons originals. No image export."""
import os
import json
import math
import hashlib
from pathlib import Path
from datetime import datetime
from PIL import Image
from pyproj import Transformer
from ppigrf import igrf

root = Path(__file__).resolve().parents[1]
folder = Path(os.environ['NAMCO_ORIGINALS'])
path = root/'data/namco-photos.json'
catalog = json.loads(path.read_text('utf8'))
r = json.loads((root/'data/expeditions.json').read_text('utf8'))['namco']
lon0, lat0 = r['center']
pr = Transformer.from_crs(4326, f'+proj=aeqd +lat_0={lat0} +lon_0={lon0} +datum=WGS84 +units=m', always_xy=True)


def decimal(deg):
    return sum(float(v)/k for v, k in zip(deg, (1, 60, 3600)))


def camera(file, photo):
    if hashlib.sha1(file.read_bytes()).hexdigest() != photo['originalSHA1']:
        raise ValueError(f'Mismatched original {file.name}')
    with Image.open(file) as image:
        header = image.getexif()
        exif = header.get_ifd(34665)
        gps = header.get_ifd(34853)
    date = exif.get(36867)
    if not date:
        return
    try:
        dt = datetime.strptime(date.strip(), '%Y:%m:%d %H:%M:%S')
    except ValueError:
        return
    data = {'time': dt.isoformat(timespec='seconds')}
    if exif.get(41989):
        data['mm35'] = int(exif[41989])
    if 6 in gps and gps.get(5, 0) in (0, b'\0'):
        data['altitude'] = round(float(gps[6]), 1)
    if gps.get(1) == 'N' and 2 in gps and gps.get(3) == 'E' and 4 in gps:
        lat, lon = decimal(gps[2]), decimal(gps[4])
        data.update(lat=round(lat, 6), lon=round(lon, 6))
        if 17 in gps and gps.get(16) in ('M', 'T') and 0 <= float(gps[17]) < 360:
            compass = float(gps[17])
            variation = 0
            if gps[16] == 'M':
                east, north, _ = igrf(lon, lat, data.get('altitude', 4700)/1000, dt)
                variation = math.degrees(math.atan2(east.item(), north.item()))
            data.update(reference=gps[16], bearing=round(compass, 2), variation=round(variation, 2),
                        azimuth=round((compass+variation) % 360, 2))
        i = min(len(r['samples'])-2, int(photo['meters']//25))
        t = photo['meters']/25-i
        x, y = pr.transform(lon, lat)
        def along(col):
            return (1-t)*r['samples'][i][col]+t*r['samples'][i+1][col]
        # Never extrapolate distant images into the road mesh. The source
        # position of the camera and the mapped subject may be different.
        if not photo.get('area') and math.hypot(x-along(0), y-along(1)) <= 550:
            data.update(east=round(x-along(0), 2), north=round(y-along(1), 2))
    return data


for p in catalog['photos']:
    f = folder/f"{p['id']}.jpg"
    if not f.is_file():
        continue
    data = camera(f, p)
    if data:
        p['camera'] = data
for key in ('time', 'altitude', 'bearing', 'azimuth', 'east'):
    print(key, sum(key in p.get('camera', {}) for p in catalog['photos']))
path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2)+'\n', encoding='utf8', newline='\n')
