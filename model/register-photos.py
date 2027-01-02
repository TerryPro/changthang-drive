"""Recompute each geotag's station on the sampled reference road.

The sum of straight chords is shorter than the road's 25 m station clock
around bends. Project onto a segment, then interpolate the original clock
and the 20 km scenic clock on that same segment. No image data is changed.
"""
import argparse
import json
import math
from pathlib import Path

from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[1] / "data"


def register(photo, points, transform, stations):
    x, y = transform.transform(photo["lon"], photo["lat"])
    best = math.inf
    for index, (a, b) in enumerate(zip(points, points[1:])):
        dx, dy = b[0] - a[0], b[1] - a[1]
        extent = dx * dx + dy * dy
        if not extent:
            continue
        t = min(1, max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / extent))
        delta = math.hypot(x - a[0] - dx * t, y - a[1] - dy * t)
        if delta < best:
            best = delta
            ref = (index + t) * 25
    if best > 500:
        raise ValueError(f'Outside route, manually review {photo["id"]}')
    m = round(ref)
    i = min(m // 25, len(points) - 2)
    t = m / 25 - i
    a, b = points[i], points[i + 1]
    photo.update(meters=m, drive=round(a[4] + (b[4] - a[4]) * t), offset=round(best),
                 spot=min(range(len(stations)), key=lambda j: abs(m - stations[j][0])) + 1)
    camera = photo.get("camera", {})
    if camera.get("azimuth") is not None:
        camera.update(east=round(x - a[0] - t * (b[0] - a[0]), 2),
                      north=round(y - a[1] - t * (b[1] - a[1]), 2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Write only to the specified file. Default is verification.")
    args = parser.parse_args()
    routes, stops, catalog = [
        json.loads((ROOT / f"{name}.json").read_text(encoding="utf8"))
        for name in ("expeditions", "range-stations", "range-photos")
    ]
    changes = []
    for key, photos in catalog.items():
        sheet = routes[key]
        lon, lat = sheet["center"]
        local = f"+proj=aeqd +lat_0={lat} +lon_0={lon} +datum=WGS84 +units=m"
        transform = Transformer.from_crs(4326, local, always_xy=True)
        for photo in photos:
            if photo.get("area"):
                continue
            saved = json.dumps(photo, sort_keys=True)
            before = photo["meters"]
            register(photo, sheet["samples"], transform, stops[key])
            if saved != json.dumps(photo, sort_keys=True):
                changes.append((key, photo["id"], before, photo["meters"]))
    for row in changes:
        print(*row)
    print("Changed", len(changes), "max station drift", max((abs(v-u) for _, _, u, v in changes), default=0))
    if args.output:
        args.output.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf8", newline="\n")
    elif changes:
        raise SystemExit("Inconsistent photo stations")


if __name__ == "__main__":
    main()
