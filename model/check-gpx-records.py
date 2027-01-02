"""Check the saved evidence against public OpenStreetMap trace points.

Set GPX_DIR to a local directory of osm-<route>-<page>.gpx responses.
Use --fetch to request missing pages from the public API. New uploads can
change pagination. Never treat the absence of a matching point as a pass.
"""
from datetime import datetime, timezone
from pathlib import Path
from xml.etree import ElementTree
import argparse
import json
import math
import os
import time
import urllib.request

from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[1]
source = ROOT / "data"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--fetch", action="store_true")
parser.add_argument("--export", type=Path, help="Export only the matched road corridor of the two public G109 journeys")
args = parser.parse_args()
folder = Path(os.environ.get("GPX_DIR", ROOT / ".tools" / "tracks"))
folder.mkdir(exist_ok=True, parents=True)
index = json.loads((source / "route-tracks.json").read_text(encoding="utf8"))
photos = json.loads((source / "range-photos.json").read_text(encoding="utf8"))
routes = json.loads((source / "expeditions.json").read_text(encoding="utf8"))


def public_points(route, metadata):
    for page in range(metadata["pages"]):
        file = folder / f"osm-{route}-{page}.gpx"
        if args.fetch and not file.exists():
            url = "https://api.openstreetmap.org/api/0.6/trackpoints"
            query = f"?bbox={metadata['bbox']}&page={page}"
            req = urllib.request.Request(url + query, headers={
                "User-Agent": "ChangthangDrive/7.1 (https://github.com/TerryPro/changthang-drive)"
            })
            with urllib.request.urlopen(req, timeout=60) as result:
                body = result.read()
            ElementTree.fromstring(body)
            file.write_bytes(body)
            time.sleep(1.1)
        for record in ElementTree.parse(file).findall("{*}trk"):
            link = record.findtext("{*}url", "")
            if not link.startswith("/user/"):
                continue
            for p in record.findall(".//{*}trkpt"):
                stamp = p.findtext("{*}time")
                if stamp:
                    yield ("https://www.openstreetmap.org" + link, int(datetime.fromisoformat(stamp).timestamp()),
                           float(p.get("lon")), float(p.get("lat")))


def check(ok, label):
    if not ok:
        raise ValueError(f"Unverified GPS data: {label}")


count = 0
for route, record in index["traces"].items():
    samples = set(public_points(route, record))
    for key, stamp, x, y, distance in record["nearest"].values():
        url = record["tracks"][str(key)]
        check((url, int(datetime.fromisoformat(stamp).timestamp()), x, y) in samples, (route, key, stamp))
        count += 1
    if route != "g109":
        continue
    if args.export:
        args.export.mkdir(parents=True, exist_ok=True)
        for url in sorted({p["track"]["source"] for p in photos["g109"] if p.get("track")}):
            key = url.split("/")[-1]
            gpx = ElementTree.Element("gpx", version="1.1", creator="ChangthangDrive", xmlns="http://www.topografix.com/GPX/1/1")
            metadata = ElementTree.SubElement(gpx, "metadata")
            ElementTree.SubElement(metadata, "desc").text = "© OpenStreetMap contributors · ODbL 1.0 · G109 road excerpt"
            ElementTree.SubElement(metadata, "link", href=url)
            trek = ElementTree.SubElement(gpx, "trk")
            ElementTree.SubElement(trek, "name").text = "G109 · OSM " + key
            prev = None
            total = 0
            for ref, stamp, x, y in sorted(samples):
                if url != ref:
                    continue
                if prev is None or stamp-prev > 60:
                    seg = ElementTree.SubElement(trek, "trkseg")
                pt = ElementTree.SubElement(seg, "trkpt", lat=str(y), lon=str(x))
                ElementTree.SubElement(pt, "time").text = datetime.fromtimestamp(stamp, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                prev = stamp
                total += 1
            check(total > 0, key)
            ElementTree.ElementTree(gpx).write(args.export / f"G109-{key}.gpx", encoding="utf-8", xml_declaration=True)
            print("Public GPX excerpt", key, total)
    for photo in photos["g109"] + index["extras"]:
        t = photo.get("track")
        if not t:
            continue
        link = t["source"]
        (u, x0, y0), (v, x1, y1) = t["samples"]
        check(all((link, ts, x, y) in samples for ts, x, y in t["samples"]), photo["id"])
        times = [ts for ref, ts, _, _ in samples if ref == link]
        check(not any(u < ts < v for ts in times), photo["id"])
        stamp = t.get("time") or photo["camera"]["time"]
        delta = datetime.fromisoformat(stamp + "+08:00").timestamp() - u
        check(0 <= delta <= v - u and v > u, photo["id"])
        frac = delta / (v - u)
        x, y = x0 + frac * (x1 - x0), y0 + frac * (y1 - y0)
        lon, lat = routes[route]["center"]
        local = f"+proj=aeqd +lat_0={lat} +lon_0={lon} +datum=WGS84 +units=m"
        pr = Transformer.from_crs(4326, local, always_xy=True)
        east, north = pr.transform(x, y)
        sample = routes[route]["samples"]
        i = t["meters"] // 25
        f = t["meters"] / 25 - i
        a, b = sample[i:i+2]
        dx = east - (a[0] + f * (b[0] - a[0]))
        dy = north - (a[1] + f * (b[1] - a[1]))
        check(abs(math.hypot(dx, dy) - t["offset"]) < 1, photo["id"])
        check(abs(a[4] + f * (b[4] - a[4]) - t["drive"]) <= .501, photo["id"])
print("PASS public samples", count, "and photo timestamps", sum("track" in p for p in photos["g109"] + index["extras"]))
