"""Audit photo-site map nodes using the original route PBFs. No image GPS is inferred.

NORTH has the same qinghai.osm.pbf and tibet.osm.pbf used by bake-corridor.py.
Map node IDs are parsed from the table in photo-sites.js so the check covers
the actual constants in the browser bundle. All distances use original metres.
"""
import json
import math
import os
import re
from pathlib import Path

import osmium
from pyproj import Transformer


ROOT = Path(__file__).resolve().parents[1]


def entries():
    src = (ROOT / "photo-sites.js").read_text(encoding="utf8")
    table = src.split("const points={", 1)[1].split("};", 1)[0]
    route = None
    for match in re.finditer(r"(\w+):\[|\[(\d+),(\d+),(-?[\d.]+),(-?[\d.]+),'([^']+)'\]", table):
        if match[1]:
            route = match[1]
        else:
            yield int(match[2]), (route, int(match[3]), float(match[4]), float(match[5]), match[6])


def main():
    nodes = dict(entries())
    if len(nodes) != 9:
        raise ValueError("Expected nine distinct map nodes")
    routes = json.loads((ROOT / "data/expeditions.json").read_text(encoding="utf8"))
    seen = set()
    for region in ("qinghai", "tibet"):
        pbf = Path(os.environ["NORTH"]) / (region + ".osm.pbf")
        wanted = [oid for oid, data in nodes.items() if (data[0] == "g109") == (region == "qinghai")]
        for node in osmium.FileProcessor(str(pbf), osmium.osm.NODE).with_filter(osmium.filter.IdFilter(wanted)):
            key, m, east, south, name = nodes[node.id]
            if node.id in seen:
                raise ValueError("Duplicate node")
            seen.add(node.id)
            cx, cy = routes[key]["center"]
            proj = Transformer.from_crs(4326, f"+proj=aeqd +lat_0={cy} +lon_0={cx} +datum=WGS84 +units=m",
                                        always_xy=True)
            x, y = proj.transform(node.location.lon, node.location.lat)
            offset = math.hypot(x-east, y+south)
            points = routes[key]["samples"]
            distance, i = min((math.hypot(x-p[0], y-p[1]), i) for i, p in enumerate(points))
            if i*25 != m or offset > .071:
                raise ValueError((key, node.id, name, m, i*25, offset))
            print(name, node.id, m, "road distance", round(distance, 1), "rounding", round(offset, 3))
    if seen != set(nodes):
        raise ValueError("Missing map nodes " + str(set(nodes)-seen))
    print("PASS", len(nodes), "map anchors, 25 m station and 0.1 m coordinate rounding")


if __name__ == "__main__":
    main()
