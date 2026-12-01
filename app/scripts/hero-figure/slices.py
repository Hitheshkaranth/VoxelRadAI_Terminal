"""Slices for the landing hero figure: SOOP sub-47 DWI (OpenNeuro ds004889, CC0), every other axial slice of 26,
displayed brighter than the app (0-750, gamma 0.85) so the small plates read and oriented as the app shows it. Also measures Skanda V1's recorded box on
axial 16 from soop-47-16-skanda.webp (the frame of the recorded read). Run: python3 app/scripts/hero-figure/slices.py"""
import importlib.util, json
from pathlib import Path
import numpy as np
from PIL import Image
HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("b", HERE.parent / "build-landing-imagery.py"); b = importlib.util.module_from_spec(spec); spec.loader.exec_module(b)
OUT = HERE.parents[1] / "public" / "landing" / "home" / "slices"
dwi = b.read_nifti(b.soop_files()[0])
KS = list(range(1, 26, 2))  # 13 slices, includes k = 15 ("16 / 26")
for k in KS:
    view = dwi[::-1, ::-1, k].T[:, ::-1]
    grey = ((np.clip(view / 750, 0, 1) ** 0.85) * 255).astype(np.uint8)
    Image.fromarray(grey).resize((384, 384), Image.LANCZOS).save(OUT / f"dwi-{k + 1:02d}.webp", quality=86)
rec = np.asarray(Image.open(b.OUT / "soop-47-16-skanda.webp").convert("RGB")).astype(int)
amber = (rec.max(2) - rec.min(2)) > 60  # the box's tan outline and tint are the only coloured pixels
rows, cols = np.nonzero(amber)
h, w = amber.shape
box = [round(cols.min() / w, 4), round(rows.min() / h, 4), round(cols.max() / w, 4), round(rows.max() / h, 4)]
json.dump({"slices": [k + 1 for k in KS], "box": box, "boxSlice": 16}, open(HERE / "slices.json", "w"))
print(box, amber.sum())
