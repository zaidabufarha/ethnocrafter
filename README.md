# Ethnocrafter

The reverse of EthnoGuessr: mix ethnic groups or nationalities with sliders and watch a face morph live.

> **This project was vibe coded.** It was built by directing Claude Code, an AI coding agent: writing the spec, reviewing results at checkpoints (such as the composite faces before any frontend existed) and steering the design and fixes. The AI wrote all of the code and this README.

## Run the site

Needs Node 20 or newer.

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # checks the slider, mixing and share-link logic
npm run build    # production build into dist/
```

## Deploy

The site is fully static: no backend, database or storage. On Vercel, import the repo and keep every default (it detects Vite and serves `dist/`). Share links keep the mix in the URL after `#`, so no redirect rules are needed.

## How it works

- `public/faces/` holds 14 composite faces (7 FairFace groups × 2 genders) and `landmarks.json`, which gives the 486 face points of each composite and one shared triangle mesh.
- In Countries mode, each country's ethnic mix (`src/countries.json`) is weighted by its slider and summed into 7 group weights. In Ethnic groups mode, the sliders are the group weights. The gender slider splits each group into its male and female composite.
- `src/face.ts` draws the face with WebGL. Each redraw averages the 14 landmark shapes by weight, warps every active composite onto that shape, and adds them up by weight.

## Project layout

```
src/                  the React app
  App.tsx             UI
  face.ts             WebGL face renderer
  mix.ts              slider budget, mixing and share-link logic (tested in mix.test.ts)
  countries.json      generated, do not edit by hand (see "Edit the country data")
public/faces/         generated composites and landmarks.json
pipeline/             offline Python scripts that generate the above
  build.py            detects landmarks, then averages faces into raw composites
  restore.py          sharpens the raw composites with CodeFormer
  countries.py        validates the country files and writes src/countries.json
  countries/*.txt     country data, one file per continent
```

## Rebuild the faces

You only need this to change the composites; the generated files are already committed.

### One-time setup

Needs Python 3.13 (the GPU runtime has no newer build yet), about 2 GB of disk, and ideally an NVIDIA GPU. Without one, `restore.py` falls back to the CPU and is slower.

From the `pipeline/` folder, in Git Bash on Windows:

```sh
py -3.13 -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt

mkdir -p data && cd data
# FairFace images (padding 0.25) and labels
../.venv/Scripts/python -m gdown 1Z1RqRo0_JiavaZw2yzZG6WETdZQ8qX86 -O fairface025.zip && unzip -q fairface025.zip
../.venv/Scripts/python -m gdown 1i1L3Yqwaio7YSOCj7ftgk8ZZchPG7dmH -O train_labels.csv
../.venv/Scripts/python -m gdown 1wOdja-ezstMEp81tX1a-EYkFebev4h7D -O val_labels.csv
# models: face landmarks and face restoration
curl -Lo face_landmarker.task https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task
curl -Lo codeformer.onnx https://github.com/facefusion/facefusion-assets/releases/download/models-3.0.0/codeformer.onnx
cd ..
```

On macOS or Linux, use `python3.13` for `py -3.13` and `.venv/bin/python` for `.venv/Scripts/python`.

### Run

```sh
.venv/Scripts/python build.py      # first run: detects landmarks on ~21k photos (a few minutes on all CPU threads)
.venv/Scripts/python restore.py    # sharpens the faces (seconds on a GPU)
```

Then open `pipeline/contact_sheet.png` to check the result. Its rows are male before, male after, female before and female after sharpening.

Later runs can skip detection, which is the slow part:

```sh
.venv/Scripts/python build.py --skip-detect   # reuses data/detections.npz, ~30 s
.venv/Scripts/python restore.py 0.5           # optional fidelity from 0 to 1, default 0.7
```

### What each step does

1. **Detect** (`build.py`): keeps photos of ages 20–39 and finds 478 face landmarks and the head angle on up to 1,500 photos per group. Results are cached in `data/detections.npz`.
2. **Average** (`build.py`): keeps the first 300 near-frontal photos per group (turned less than 10° in any direction), warps each one onto the group's average face shape, and averages the pixels into `pipeline/raw/`. It also writes `public/faces/landmarks.json`.
3. **Sharpen** (`restore.py`): runs CodeFormer on the face area of each composite and leaves hair and background alone. It then re-detects the landmarks and stops with an error if any feature moved more than 1.5 px, since the site's morphing depends on them. The fidelity setting trades invented detail (0) against staying close to the plain average (1).

Settings live at the top of each script: `PER_GROUP`, `CANDIDATES`, `MAX_YAW` and `MAX_PITCH` in `build.py`, and `FIDELITY` in `restore.py`.

## Edit the country data

Each line of `pipeline/countries/*.txt` is one country: ISO code, name, then its mix as 7 numbers that add up to 100.

```
MX|Mexico|15 1 83 1 0 0 0
```

The column order is white, black, latino_hispanic, east_asian, southeast_asian, indian, middle_eastern.

After editing, run `pipeline/.venv/Scripts/python pipeline/countries.py`. It checks that every mix adds up to 100, every code is a real ISO code that appears only once, and the total count is right. Then it writes `src/countries.json` with the flags added. If you add or remove a country, update `EXPECTED` in that script.

## Credits and licenses

- Face composites are derived from [FairFace](https://github.com/joojs/fairface) (Kärkkäinen & Joo, 2021), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The photos were aligned, warped and averaged.
- They were sharpened with [CodeFormer](https://github.com/sczhou/CodeFormer), under the S-Lab License 1.0, which is **non-commercial only**. For commercial use, swap in a permissively licensed model such as GFPGAN (Apache 2.0) in `restore.py` and rerun it.
- The flag font is [Twemoji](https://github.com/jdecked/twemoji) (CC BY 4.0), from `country-flag-emoji-polyfill`. It's needed because Windows has no flag emoji.
