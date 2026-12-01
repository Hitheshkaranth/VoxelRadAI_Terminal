# Keys real frames of skanda-demo.mp4 into the green screens of generated device photos (public/landing/home/*.webp).
# Usage: python3 composite-mockups.py base-green.png out.png frame.png[@keep_top_fraction] [frame2.png ...]
import sys, numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

def quads(img):
    a = np.asarray(img.convert('RGB')).astype(int)
    m = (a[:,:,1] > 150) & (a[:,:,1] > a[:,:,0] + 90) & (a[:,:,1] > a[:,:,2] + 90)
    m = ndimage.binary_opening(m, iterations=2)
    lab, n = ndimage.label(m)
    sizes = ndimage.sum(m, lab, range(1, n + 1))
    out = []
    for k in np.argsort(sizes)[::-1]:
        if sizes[k] < 0.02 * m.size: break
        ys, xs = np.nonzero(lab == k + 1)
        pts = [(xs[np.argmin(xs + ys)], ys[np.argmin(xs + ys)]), (xs[np.argmax(xs - ys)], ys[np.argmax(xs - ys)]),
               (xs[np.argmax(xs + ys)], ys[np.argmax(xs + ys)]), (xs[np.argmax(ys - xs)], ys[np.argmax(ys - xs)])]
        out.append((pts, lab == k + 1))
    return sorted(out, key=lambda q: q[0][0][0]), m

def coeffs(dst, src):
    A = []
    for (x, y), (u, v) in zip(dst, src):
        A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
    return np.linalg.solve(np.array(A, float), np.array(src, float).reshape(8))

def cover(shot, w, h):
    sw, sh = shot.size
    r = max(w / sw, h / sh)
    shot = shot.resize((round(sw * r), round(sh * r)), Image.LANCZOS)
    l, t = (shot.width - w) // 2, (shot.height - h) // 2
    return shot.crop((l, t, l + w, t + h))

base_path, out_path, *shots = sys.argv[1:]
base = Image.open(base_path).convert('RGB')
qs, allmask = quads(base)
assert len(qs) >= len(shots), (len(qs), len(shots))
res = base.copy()
for (pts, mask), shot_path in zip(qs, shots):
    shot, crop = shot_path.split('@') if '@' in shot_path else (shot_path, '1')
    s = Image.open(shot).convert('RGB')
    s = s.crop((0, 0, s.width, round(s.height * float(crop))))
    tl, tr, br, bl = pts
    w = round((np.hypot(tr[0]-tl[0], tr[1]-tl[1]) + np.hypot(br[0]-bl[0], br[1]-bl[1])) / 2)
    h = round((np.hypot(bl[0]-tl[0], bl[1]-tl[1]) + np.hypot(br[0]-tr[0], br[1]-tr[1])) / 2)
    s = cover(s, w, h)
    c = coeffs([tl, tr, br, bl], [(0, 0), (w, 0), (w, h), (0, h)])
    warped = s.transform(base.size, Image.PERSPECTIVE, c, Image.BICUBIC)
    grown = ndimage.binary_dilation(mask, iterations=3)
    alpha = Image.fromarray((grown * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(0.8))
    res.paste(warped, (0, 0), alpha)
# despill any leftover green fringe
a = np.asarray(res).astype(int)
g = (a[:,:,1] > a[:,:,0] + 40) & (a[:,:,1] > a[:,:,2] + 40)
a[g, 1] = np.maximum(a[g, 0], a[g, 2])
Image.fromarray(a.astype('uint8')).save(out_path)
print(out_path, [q[0] for q in qs])
