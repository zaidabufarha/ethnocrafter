"""Build 14 FairFace composites (7 races x 2 genders) + shared landmarks/triangles.

Pass 1 detects landmarks + head pose (cached in data/detections.npz).
Pass 2 triangulates the global mean shape, warps every kept face onto its
group's mean shape and averages the pixels.
"""
import csv, json, random, sys
from pathlib import Path

import cv2
import numpy as np
from scipy.spatial import Delaunay

ROOT = Path(__file__).parent
DATA = ROOT / "data"
OUT = ROOT.parent / "public" / "faces"
S = 512                      # output size
PER_GROUP = 300              # faces averaged per group
CANDIDATES = 1500            # faces run through the detector per group
MAX_YAW, MAX_PITCH = 10, 10  # degrees; pitch is relative to the dataset median
RACES = ["White", "Black", "Latino_Hispanic", "East Asian", "Southeast Asian", "Indian", "Middle Eastern"]
GENDERS = ["Male", "Female"]
key = lambda race, g: f"{race.lower().replace(' ', '_')}_{g.lower()}"
# 8 border points so the background warps along with the face
BORDER = np.array([[0, 0], [S/2, 0], [S-1, 0], [S-1, S/2], [S-1, S-1], [S/2, S-1], [0, S-1], [0, S/2]], np.float32)


def detect():
    import mediapipe as mp
    from mediapipe.tasks.python import vision, BaseOptions
    lm = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(DATA / "face_landmarker.task")),
        output_facial_transformation_matrixes=True, num_faces=1))
    rows = []
    for f in ("train_labels.csv", "val_labels.csv"):
        rows += [r for r in csv.DictReader(open(DATA / f)) if r["age"] in ("20-29", "30-39")]
    random.seed(0)
    random.shuffle(rows)
    out = {}
    for race in RACES:
        for g in GENDERS:
            files, pts, poses = [], [], []
            for r in [r for r in rows if r["race"] == race and r["gender"] == g][:CANDIDATES]:
                res = lm.detect(mp.Image.create_from_file(str(DATA / r["file"])))
                if not res.face_landmarks:
                    continue
                files.append(r["file"])
                pts.append([(p.x, p.y) for p in res.face_landmarks[0]])
                poses.append(cv2.RQDecomp3x3(np.array(res.facial_transformation_matrixes[0])[:3, :3])[0][:2])
            k = key(race, g)
            out[k + "_files"], out[k + "_pts"], out[k + "_pose"] = np.array(files), np.float32(pts), np.float32(poses)
            print(k, len(files), "detected", flush=True)
    np.savez_compressed(DATA / "detections.npz", **out)


def warp_maps(dst, src, tris, tri_map, inv):
    """Per output pixel: source coords via barycentric coords in the dst triangle."""
    ys, xs = np.mgrid[0:S, 0:S].astype(np.float32)
    t = tri_map
    # barycentric (l1, l2) from precomputed inverse matrices; l0 = 1 - l1 - l2
    dx, dy = xs - dst[tris[t, 0], 0], ys - dst[tris[t, 0], 1]
    l1 = inv[t, 0, 0] * dx + inv[t, 0, 1] * dy
    l2 = inv[t, 1, 0] * dx + inv[t, 1, 1] * dy
    l0 = 1 - l1 - l2
    s = src[tris[t]]  # (S, S, 3, 2)
    mx = l0 * s[..., 0, 0] + l1 * s[..., 1, 0] + l2 * s[..., 2, 0]
    my = l0 * s[..., 0, 1] + l1 * s[..., 1, 1] + l2 * s[..., 2, 1]
    return mx.astype(np.float32), my.astype(np.float32)


def raster(dst, tris):
    tri_map = np.full((S, S), -1, np.int32)
    for i, t in enumerate(tris):
        cv2.fillConvexPoly(tri_map, np.round(dst[t] * 16).astype(np.int32), i, cv2.LINE_8, shift=4)
    assert (tri_map >= 0).all(), "mesh does not cover the image"
    a, b, c = dst[tris[:, 0]], dst[tris[:, 1]], dst[tris[:, 2]]
    inv = np.linalg.inv(np.stack([b - a, c - a], axis=2))  # columns = edge vectors
    return tri_map, inv


def build():
    d = np.load(DATA / "detections.npz")
    pitch0 = np.median(np.concatenate([d[key(r, g) + "_pose"][:, 0] for r in RACES for g in GENDERS]))
    groups = {}
    for race in RACES:
        for g in GENDERS:
            k = key(race, g)
            pose = d[k + "_pose"]
            ok = (np.abs(pose[:, 1]) < MAX_YAW) & (np.abs(pose[:, 0] - pitch0) < MAX_PITCH)
            idx = np.flatnonzero(ok)[:PER_GROUP]
            assert len(idx) >= 200, f"{k}: only {len(idx)} frontal faces"
            pts = np.clip(d[k + "_pts"][idx] * S, 0, S - 1)
            groups[k] = (d[k + "_files"][idx], pts, pts.mean(0))
            print(k, f"{ok.sum()}/{len(pose)} frontal, using {len(idx)}")

    mean_all = np.mean([m for _, _, m in groups.values()], 0)
    tris = Delaunay(np.vstack([mean_all, BORDER])).simplices.astype(np.int32)

    OUT.mkdir(parents=True, exist_ok=True)
    shapes = {}
    for k, (files, pts, mean) in groups.items():
        dst = np.vstack([mean, BORDER])
        tri_map, inv = raster(dst, tris)
        # self-check: warping a shape onto itself is the identity map
        mx, my = warp_maps(dst, dst, tris, tri_map, inv)
        assert np.abs(mx - np.arange(S)[None]).max() < 1e-2 and np.abs(my - np.arange(S)[:, None]).max() < 1e-2
        acc = np.zeros((S, S, 3), np.float64)
        for f, p in zip(files, pts):
            img = cv2.imread(str(DATA / f))
            sc = img.shape[1] / S  # landmarks are in output space; sample the small source image
            src = np.vstack([p, BORDER]) * sc
            mx, my = warp_maps(dst, src, tris, tri_map, inv)
            acc += cv2.remap(img, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
        comp = np.clip(acc / len(files), 0, 255).astype(np.uint8)
        cv2.imwrite(str(OUT / f"{k}.png"), comp)
        cv2.imwrite(str(OUT / f"{k}.webp"), comp, [cv2.IMWRITE_WEBP_QUALITY, 95])
        shapes[k] = np.round(dst, 1).tolist()
        print("wrote", k, flush=True)

    json.dump({"size": S, "triangles": tris.tolist(), "shapes": shapes}, open(OUT / "landmarks.json", "w"), separators=(",", ":"))
    contact_sheet()


def contact_sheet():
    tile = 256
    sheet = np.full((2 * (tile + 28), 7 * tile, 3), 255, np.uint8)
    for gi, g in enumerate(GENDERS):
        for ri, race in enumerate(RACES):
            img = cv2.resize(cv2.imread(str(OUT / f"{key(race, g)}.png")), (tile, tile), interpolation=cv2.INTER_AREA)
            y, x = gi * (tile + 28), ri * tile
            sheet[y:y + tile, x:x + tile] = img
            cv2.putText(sheet, f"{race} {g}", (x + 6, y + tile + 20), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 1, cv2.LINE_AA)
    cv2.imwrite(str(ROOT / "contact_sheet.png"), sheet)
    print("contact sheet:", ROOT / "contact_sheet.png")


if __name__ == "__main__":
    if "--skip-detect" not in sys.argv or not (DATA / "detections.npz").exists():
        detect()
    build()
