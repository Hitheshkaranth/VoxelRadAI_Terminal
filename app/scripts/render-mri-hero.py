# Renders the home hero's MRI assets from 3D Slicer's MRBrainTumor1 (sample-xrays/volume-staging/round2/MR-brain-tumor-1.nrrd):
# an axial sweep (slices 24-100, 180 evenly spaced frames) for public/landing/home/mri-tumour-sweep.mp4, sagittal and coronal
# planes through the tumour, the poster (slice 76) and src/landing/home/mri-hero.json. Run from the repository root, then:
#   ffmpeg -framerate 24 -i out/fr/%03d.png -c:v libx264 -g 4 -keyint_min 4 -sc_threshold 0 -crf 21 -pix_fmt yuv420p \
#          -movflags +faststart app/public/landing/home/mri-tumour-sweep.mp4
# mri-skanda-76.webp is a crop of the live Skanda V1 read of slice 76 recorded on radgenis.com (December 2, 2026), not a render.
import gzip, json, re
from pathlib import Path
import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
from PIL import Image

SRC = Path('sample-xrays/volume-staging/round2/MR-brain-tumor-1.nrrd')
OUT, HOME = Path('out'), Path('app/public/landing/home')
(OUT / 'fr').mkdir(parents=True, exist_ok=True)
blob = SRC.read_bytes(); m = re.search(rb'\r?\n\r?\n', blob)
v = np.frombuffer(gzip.decompress(blob[m.end():]), dtype='<i2').reshape((256, 256, 112), order='F').astype(np.float32)  # x=L, y=P, z=S
lo, hi = np.percentile(v[v > 0], [1, 99.6]); win = lambda a: np.clip((a - lo) / (hi - lo), 0, 1)
FIRST, LAST, N, SIZE = 24, 100, 180, 960
mask = v[:, :, FIRST - 1:LAST].max(axis=2) > 40
ys, xs = np.nonzero(mask.T)
side = max(ys.max() - ys.min(), xs.max() - xs.min()) + 12
y0, x0 = max(0, (ys.min() + ys.max()) // 2 - side // 2), max(0, (xs.min() + xs.max()) // 2 - side // 2)
for i in range(N):
    pos = FIRST - 1 + (LAST - FIRST) * i / (N - 1); k = int(pos); f = pos - k
    a = v[:, :, k] * (1 - f) + v[:, :, min(k + 1, 111)] * f
    Image.fromarray((win(a.T)[y0:y0 + side, x0:x0 + side] * 255).astype(np.uint8)).resize((SIZE, SIZE), Image.LANCZOS).save(OUT / 'fr' / f'{i:03d}.png')
Image.open(OUT / 'fr' / f'{round((76 - FIRST) / (LAST - FIRST) * (N - 1)):03d}.png').convert('RGB').save(HOME / 'mri-tumour-poster.webp', quality=88)
# Tumour centre: brightest 9x9 neighbourhood inside the brain near the anterior midline on slice 76.
box = v[100:160, 60:130, 75]
s = sliding_window_view(box, (9, 9)).mean(axis=(2, 3)); i, j = np.unravel_index(s.argmax(), s.shape); tx, ty = 100 + i + 4, 60 + j + 4
zs = 1.4 / 0.9375
def plane(arr, name, h=420):
    im = Image.fromarray((win(arr) * 255).astype(np.uint8)); im = im.resize((im.width, round(im.height * zs)), Image.LANCZOS)
    im.resize((round(im.width * h / im.height), h), Image.LANCZOS).save(HOME / name, quality=88)
plane(v[tx, :, :].T[::-1], 'mri-sagittal.webp'); plane(v[:, ty, :].T[::-1], 'mri-coronal.webp')
json.dump({'first': FIRST, 'last': LAST, 'slices': 112, 'frames': N, 'fps': 24, 'tumour': [71, 87], 'source': '3D Slicer MRBrainTumor1'},
          open('app/src/landing/home/mri-hero.json', 'w'))
