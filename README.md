# Ethnocrafter

The reverse of EthnoGuessr: mix ethnic groups or nationalities with sliders and watch a face morph live.

## Running the site

```sh
npm install
npm run dev      # local dev server
npm test         # slider budget, mixing and share-link logic
npm run build    # static site in dist/
```

It's a static Vite + React app with no backend. On Vercel, import the repo and keep the defaults (Vite preset, output `dist`). Share links keep the mix in the URL hash, so no rewrites are needed.

How the face is drawn (`src/face.ts`): each frame takes the weighted average of the 14 landmark shapes, draws each active composite warped onto that shape with the shared triangle mesh, and adds them together weighted. Weights come from the race mix (in Countries mode, each country's mix weighted by its slider) times the gender slider.

## Country data

`src/countries.json` is generated from the per-continent files in `pipeline/countries/*.txt`, one country per line:

```
MX|Mexico|15 1 83 1 0 0 0    # white black latino_hispanic east_asian southeast_asian indian middle_eastern
```

After editing them, run `pipeline/.venv/Scripts/python pipeline/countries.py` (needs `pip install pycountry`). It checks that every mix sums to 100, that every ISO code is valid and unique, and that the country count is right, then writes the JSON and adds the flags.

## Rerunning the face pipeline

The pipeline builds 14 composite faces (7 FairFace race groups x 2 genders) into `public/faces/`.

Requirements: Python 3.13+ and ~1 GB of free disk.

```sh
cd pipeline
python -m venv .venv
.venv/Scripts/pip install mediapipe numpy opencv-python scipy pillow gdown   # macOS/Linux: .venv/bin/pip

# FairFace (padding 0.25) images + labels, and the MediaPipe face landmarker model
mkdir data && cd data
../.venv/Scripts/gdown 1Z1RqRo0_JiavaZw2yzZG6WETdZQ8qX86 -O fairface025.zip && unzip -q fairface025.zip
../.venv/Scripts/gdown 1i1L3Yqwaio7YSOCj7ftgk8ZZchPG7dmH -O train_labels.csv
../.venv/Scripts/gdown 1wOdja-ezstMEp81tX1a-EYkFebev4h7D -O val_labels.csv
curl -Lo face_landmarker.task https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task
cd ..

.venv/Scripts/python build.py                 # full run (detection takes a while)
.venv/Scripts/python build.py --skip-detect   # reuse data/detections.npz, e.g. after tweaking filters
```

What it does:

1. Keeps ages 20–39 and runs MediaPipe Face Landmarker (478 points) on up to 1,500 shuffled faces per group.
2. Drops faces with |yaw| ≥ 10° or pitch more than 10° from the dataset median (from the landmarker's head-pose matrix).
3. Takes the first 300 frontal faces per group, warps each onto the group's mean landmark shape (piecewise affine over one Delaunay mesh built on the mean of all groups, plus 8 border points), and averages the pixels.

Outputs:

- `public/faces/{race}_{gender}.png` (and a `.webp` copy for the site), 512x512
- `public/faces/landmarks.json`: `{ size, triangles: [[i,j,k]...], shapes: { "white_male": [[x,y]...] } }`. Every shape has the same 486 points in the same order (478 face + 8 border), in pixels.
- `pipeline/contact_sheet.png`: all 14 composites at a glance

Tunables (`PER_GROUP`, `CANDIDATES`, `MAX_YAW`, `MAX_PITCH`) are at the top of `pipeline/build.py`.

## Attribution

Face composites are derived from [FairFace](https://github.com/joojs/fairface) (Kärkkäinen & Joo, 2021), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The images were aligned, warped and averaged. Flag emoji font from [Twemoji](https://github.com/jdecked/twemoji) (CC BY 4.0), via `country-flag-emoji-polyfill`.
