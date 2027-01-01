"""Turns assets/1.png (banner) and assets/2.png (icon) into the PNG sizes Android wants.

Run: blender --background --factory-startup --python android/make_images.py
Blender is used only because it can read the WebP originals. The originals are not changed.
"""
import bpy, os
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def weights(src, dst):
    """Each output pixel averages exactly the source pixels it covers"""
    a = np.arange(dst)[:, None] * src / dst
    s = np.arange(src)[None]
    w = np.clip(np.minimum(a + src / dst, s + 1) - np.maximum(a, s), 0, None)
    return w / w.sum(1, keepdims=True)

def convert(name, outputs):
    img = bpy.data.images.load(os.path.join(ROOT, "assets", name))
    w, h = img.size
    px = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)[..., :3]
    for path, (tw, th) in outputs.items():
        assert abs(w / h - tw / th) < .01, f"{name} has the wrong proportions: {w}x{h}"
        small = np.einsum("ij,jkc,lk->ilc", weights(h, th), px, weights(w, tw), optimize=True)
        out = bpy.data.images.new("out", tw, th)
        out.pixels.foreach_set(np.concatenate([small, np.ones((th, tw, 1))], -1).astype(np.float32).ravel())
        out.filepath_raw = os.path.join(ROOT, "android", "res", path)
        os.makedirs(os.path.dirname(out.filepath_raw), exist_ok=True)
        out.file_format = "PNG"; out.save()
        print("WROTE", path, tw, th)

convert("1.png", {"drawable-xhdpi/banner.png": (320, 180), "drawable-xxxhdpi/banner.png": (640, 360)})
convert("2.png", {"mipmap-xhdpi/icon.png": (96, 96), "mipmap-xxxhdpi/icon.png": (192, 192)})
