"""Sharpen raw/{group}.png with CodeFormer into public/faces/{group}.png + .webp.

Each composite is aligned to CodeFormer's FFHQ 5-point template, restored on the GPU,
warped back and blended in with a feathered face mask, so landmarks.json still fits.
Needs Python 3.13: onnxruntime has no newer wheels yet.
"""
import json, sys
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort

ROOT = Path(__file__).parent
DATA, RAW, OUT = ROOT / "data", ROOT / "raw", ROOT.parent / "public" / "faces"
# 0 = invent the most detail, 1 = stay closest to the input. Higher keeps it looking like an average.
FIDELITY = float(sys.argv[1]) if len(sys.argv) > 1 else 0.7
# FFHQ 512 template used by CodeFormer/GFPGAN: eyes, nose tip, mouth corners (image left to right)
TEMPLATE = np.float32([[192.98, 239.95], [318.90, 240.19], [256.63, 314.02], [201.26, 371.41], [313.09, 371.15]])
EYES, NOSE, MOUTH = (468, 473), 1, (61, 291)  # MediaPipe: iris centers, nose tip, mouth corners
# MediaPipe face oval, for the blend mask
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152,
        148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]


def five(p):
    by_x = lambda ids: sorted((p[i] for i in ids), key=lambda q: q[0])
    return np.float32([*by_x(EYES), p[NOSE], *by_x(MOUTH)])


def restore(sess, img, pts):
    M = cv2.estimateAffinePartial2D(five(pts), TEMPLATE, method=cv2.LMEDS)[0]
    crop = cv2.warpAffine(img, M, (512, 512), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
    x = (crop[:, :, ::-1].astype(np.float32) / 127.5 - 1).transpose(2, 0, 1)[None]
    y = sess.run(["output"], {"input": x, "weight": np.array(FIDELITY, np.float64)})[0][0]
    y = ((y.transpose(1, 2, 0).clip(-1, 1) + 1) * 127.5)[:, :, ::-1]
    back = cv2.warpAffine(y, cv2.invertAffineTransform(M), img.shape[1::-1], flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
    mask = np.zeros(img.shape[:2], np.float32)
    cv2.fillPoly(mask, [np.int32(pts[OVAL])], 1.0)
    mask = cv2.GaussianBlur(cv2.erode(mask, np.ones((15, 15))), (0, 0), 10)[..., None]
    return np.clip(mask * back + (1 - mask) * img, 0, 255).astype(np.uint8)


def landmark_drift(paths, shapes):
    """Mean distance (px) between MediaPipe's landmarks on each restored face and the stored shape."""
    import mediapipe as mp
    from mediapipe.tasks.python import vision, BaseOptions
    lm = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(DATA / "face_landmarker.task")), num_faces=1))
    for k, p in paths.items():
        got = np.float32([(q.x, q.y) for q in lm.detect(mp.Image.create_from_file(str(p))).face_landmarks[0]]) * 512
        yield k, float(np.linalg.norm(got - shapes[k][:478], axis=1).mean())


def main():
    ort.preload_dlls()  # load the pip-installed CUDA/cuDNN libraries, or CUDA silently falls back to CPU
    sess = ort.InferenceSession(str(DATA / "codeformer.onnx"), providers=["CUDAExecutionProvider", "CPUExecutionProvider"])
    print("running on", sess.get_providers()[0], "fidelity", FIDELITY)
    shapes = {k: np.float32(v) for k, v in json.load(open(OUT / "landmarks.json"))["shapes"].items()}
    raw_paths, out_paths, rows = {}, {}, []
    for k, pts in shapes.items():
        raw = cv2.imread(str(RAW / f"{k}.png"))
        out = restore(sess, raw, pts)
        cv2.imwrite(str(OUT / f"{k}.png"), out)
        cv2.imwrite(str(OUT / f"{k}.webp"), out, [cv2.IMWRITE_WEBP_QUALITY, 95])
        raw_paths[k], out_paths[k] = RAW / f"{k}.png", OUT / f"{k}.png"
        rows.append((k, raw, out))
        print("restored", k, flush=True)

    # restoration must not move features, or the runtime mesh warp would misalign them
    before, after = dict(landmark_drift(raw_paths, shapes)), dict(landmark_drift(out_paths, shapes))
    for k in shapes:
        print(f"{k:24s} landmark error raw {before[k]:.2f}px  restored {after[k]:.2f}px")
        assert after[k] < before[k] + 1.5, f"{k}: restoration moved the features"

    # contact sheet: raw above restored, per gender
    tile = 384
    sheet = np.full((4 * tile, 7 * tile, 3), 255, np.uint8)
    for i, (k, raw, out) in enumerate(rows):
        col, row = i // 2, (i % 2) * 2
        for j, im in enumerate((raw, out)):
            sheet[(row + j) * tile:(row + j + 1) * tile, col * tile:(col + 1) * tile] = cv2.resize(im, (tile, tile), interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(ROOT / "contact_sheet.png"), sheet)
    print("contact sheet (rows: male raw, male restored, female raw, female restored):", ROOT / "contact_sheet.png")


if __name__ == "__main__":
    main()
