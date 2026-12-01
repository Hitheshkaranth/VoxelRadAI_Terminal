# The hero's sagittal locator (public/landing/home/mr-locator.webp) and the sweep's slice range (mr-sweep.json),
# from the same Slicer MRHead volume and window as render-mr-sweep.py. Run from the app directory.
import importlib.util, json, sys
from pathlib import Path
import numpy as np
from PIL import Image

here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('sweep', here / 'render-mr-sweep.py')
sweep = importlib.util.module_from_spec(spec); sys.argv = ['x']; spec.loader.exec_module(sweep)
stack, lo, hi, spacing, axial, row = sweep.stack, sweep.lo, sweep.hi, sweep.spacing, sweep.axial, sweep.row
S, P, L = stack.shape
sag = stack[:, :, L // 2].astype(np.float32)[::-1]  # superior at the top, posterior to the right
sag = np.clip((sag - lo) / (hi - lo), 0, 1)
im = Image.fromarray(np.rint(sag * 255).astype(np.uint8))
h = 360; w = round(h * (P * spacing[row]) / (S * spacing[axial]))
im.resize((w, h), Image.Resampling.LANCZOS).save(here.parent / 'public/landing/home/mr-locator.webp', quality=88)
json.dump({'slices': int(S), 'start': 105.0, 'end': 218.0, 'frames': 240, 'fps': 24, 'source': 'Slicer MRHead'},
          open(here.parent / 'src/landing/home/mr-sweep.json', 'w'))
print(S, P, L, w, h)
