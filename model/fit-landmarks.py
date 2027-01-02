"""Reproduce the six estimated reference cameras without editing the catalogue.

Inputs are annotations on the original previews, in pixels and model metres.
Checks are held out of the solve, not independent photographic surveys.
Optional --hor reads Copernicus GLO-30 from DEM71 for the ridge comparison.
"""
import argparse
import json
import os
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

DATA = Path(__file__).resolve().parents[1] / "data"
START = {
    "152958641": [.4, 1.68, 10, 0, 2.2, 38],
    "152533828": [-4, 1.56, 23.5, 0, 1.85, 33],
    "59619785": [.5, 1.51, 7.1, .3, 2.05, 52],
    "85457514": [-.33, 1.62, 33, -.8, 6.8, 31],
    "54469968": [14, 1.64, 10, 2.8, 4.3, 34],
    "144956615": [-1.28, 1.5, 12, 3.5, 2.48, 36],
}


def errors(camera, marks, size):
    x, y, z, aim, height, fov = camera
    view = np.array([aim - x, height - y, -z])
    view /= np.linalg.norm(view)
    right = np.cross(view, [0, 1, 0])
    right /= np.linalg.norm(right)
    up = np.cross(right, view)
    xyz = (marks[:, 2:] - camera[:3]) @ np.stack([right, -up, view], axis=1)
    focal = size[1] / 2 / np.tan(np.radians(fov) / 2)
    pixel = size * .5 + focal * xyz[:, :2] / xyz[:, 2, None]
    return (pixel - marks[:, :2]) / np.linalg.norm(size)


def fit(key, ref):
    size = np.asarray(ref["size"])
    start = np.array(START[key], dtype=float)
    picks = np.array(ref["marks"])
    weights = np.array([.004, .009, .0005, .001, .001, .0004])
    low = [-6, 1.28, 4, -5, .45, 21]
    high = [6, 3.6, 65, 7, 10, 70]
    if key == "54469968":  # oblique view of checkpoint
        low[0], high[0], high[-1], weights[0] = 5, 32, 75, .0009
    if key == "152533828":
        low[0], high[0] = -5.9, -2

    def objective(cam):
        return np.r_[errors(cam, picks, size).ravel(), (cam - start) * weights]

    camera = least_squares(objective, start, bounds=(low, high)).x.round(3)
    print(key, camera.tolist())
    if not np.allclose(camera, ref["camera"], atol=.003, rtol=0):
        raise ValueError(f"Lens calibration changed for {key}")
    for group in ("marks", "checks"):
        distance = np.linalg.norm(errors(camera, np.array(ref[group]), size), axis=1) * 100
        if np.sqrt(np.mean(distance**2)) > 4 or distance.max() > 8:
            raise ValueError(f"{key} {group} exceeds framing tolerances")


def hor():
    import tifffile
    # Approximate azimuth from the ridge on photo 144956615. Sweep around
    # the observer on a north-up raster, assuming a level optical axis.
    photos = json.loads((DATA / "range-photos.json").read_text(encoding="utf8"))
    photo = next(p for p in photos["kailash"] if p["id"] == 144956615)
    lat, lon = photo["lat"], photo["lon"]
    tile = tifffile.imread(next(Path(os.environ["DEM71"]).glob("*N30*E081*.tif")))
    angles = np.radians(np.arange(0, 360, .1))[:, None]
    dist = np.arange(145, 22200, 30)
    px = (lon + np.sin(angles) * dist / (111320 * np.cos(np.radians(lat))) - 81) * tile.shape[1]
    py = (31 - lat - np.cos(angles) * dist / 110850) * tile.shape[0]
    h = tile[py.round().astype(int), px.round().astype(int)]
    base = tile[int((31 - lat) * tile.shape[0]), int((lon - 81) * tile.shape[1])]
    profile = np.degrees(np.arctan2(h-base-1.7-dist**2/12742000, dist)).max(axis=1)
    x = [0,42,65,88,100,117,145,176,212,238,257,280,303,324,356,387,407,424,455,478,495,508,527,555,600,648,709,751,791]
    y = [151,144,139,125,121,120,131,136,125,130,122,112,107,119,136,141,134,139,146,158,169,175,180,197,226,243,256,262,234]
    for fov in [21, 24, 28, 30, 37, 40]:
        focal = 533 / 2 / np.tan(np.radians(fov / 2))
        dx = np.degrees(np.arctan2(np.array(x)-400, focal))
        dy = np.degrees(np.arctan2(266.5-np.array(y), np.hypot(focal, np.array(x)-400)))
        horizon = profile[(np.arange(3600)[:, None] + (dx * 10).round().astype(int)) % 3600]
        rmse = np.mean((horizon - dy)**2, axis=1)**.5
        print(f"Hor, vertical FOV {fov}°, estimated bearing {rmse.argmin()*.1:.1f}°, RMS {rmse.min():.2f}°")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hor", action="store_true")
    options = parser.parse_args()
    for key, record in json.loads((DATA / "landmark-frames.json").read_text(encoding="utf8")).items():
        fit(key, record)
    if options.hor:
        hor()
