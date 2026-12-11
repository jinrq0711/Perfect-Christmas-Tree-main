# -*- coding: utf-8 -*-
"""Compare the WebGL port against the desktop ground-truth frame."""
import sys, os
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TRUTH = os.path.join(HERE, "shots", "truth_medium_1280x800.png")
SHOT = sys.argv[1] if len(sys.argv) > 1 else None
OUT = os.path.join(HERE, "shots")

a = np.asarray(Image.open(TRUTH).convert("RGB"), dtype=np.float32) / 255.0
b = np.asarray(Image.open(SHOT).convert("RGB"), dtype=np.float32) / 255.0

def stats(img, name):
    lum = img.max(axis=2)
    # tree column band, ignore greeting
    band = lum[:, 360:960]
    thr = 0.30
    rows = np.where((band > thr).sum(axis=1) > 8)[0]
    print(f"{name}: bright rows {rows.min()}..{rows.max()}")
    for y in (300, 400, 500, 560, 620, 660):
        xs = np.where(lum[y] > thr)[0]
        if len(xs):
            print(f"   y={y}: width {xs.min()}..{xs.max()}  ({xs.max()-xs.min()}px)")
        else:
            print(f"   y={y}: none")
    print(f"   mean luminance {lum.mean():.4f}, >0.5 fraction {(lum>0.5).mean():.4f}")

stats(a, "truth")
stats(b, "port ")

h = min(a.shape[0], b.shape[0]); w = min(a.shape[1], b.shape[1])
d = np.abs(a[:h, :w] - b[:h, :w]).mean()
print("mean abs diff", round(float(d), 4))

# side by side + difference
gap = 12
sheet = Image.new("RGB", (w * 2 + gap, h), (10, 12, 16))
sheet.paste(Image.open(TRUTH).convert("RGB").crop((0, 0, w, h)), (0, 0))
sheet.paste(Image.open(SHOT).convert("RGB").crop((0, 0, w, h)), (w + gap, 0))
sheet.resize((int(sheet.width * 0.62), int(sheet.height * 0.62)), Image.LANCZOS).save(
    os.path.join(OUT, "compare_sbs.png"))

diff = (np.abs(a[:h, :w] - b[:h, :w]).max(axis=2) * 255).astype(np.uint8)
Image.fromarray(diff).save(os.path.join(OUT, "compare_diff.png"))
print("saved compare_sbs.png / compare_diff.png")
