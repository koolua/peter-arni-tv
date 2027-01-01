"""Renders the whitewashed wall to app/assets/wall.jpg (3840x2160).

Run: blender --background --factory-startup --python blender/build_wall.py
The sun direction matches the light in app/main.js so the lizard's shadow fits the wall.
"""
import bpy, os
import numpy as np
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 11.5, 11.5 * 9 / 16           # same world size as the app's view
SUN_FROM = Vector((-.55, .62, .62))  # upper left

rng = np.random.default_rng(11)
NX, NY = 2600, 1470
x, y = np.meshgrid(np.linspace(-W*.52, W*.52, NX), np.linspace(-H*.52, H*.52, NY))

def noise(px, py, seed):
    g = np.random.default_rng(seed).random((257, 257))
    i, j = np.floor(px).astype(int), np.floor(py).astype(int)
    f, h = px - i, py - j
    f, h = f*f*f*(f*(f*6-15)+10), h*h*h*(h*(h*6-15)+10)
    i, j = i % 256, j % 256
    return ((g[j, i]*(1-f) + g[j, i+1]*f)*(1-h) + (g[j+1, i]*(1-f) + g[j+1, i+1]*f)*h) - .5

def fbm(px, py, seed, octaves=4):
    # Each octave is rotated, which hides the square noise grid
    out = 0
    for o in range(octaves):
        a = .6 + seed * .37 + o * 1.1
        u, v = px * np.cos(a) - py * np.sin(a), px * np.sin(a) + py * np.cos(a)
        out = out + noise(u * 2**o + 90.3 + o * 7.7, v * 2**o + 90.7 + o * 3.1, seed + o) / 2**o
    return out

def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1); return t*t*(3 - 2*t)

# Rough stones buried beneath many coats of whitewash
wx, wy = x + .30*fbm(x*.9, y*.9, 1, 3), y + .22*fbm(x*.9, y*.9, 5, 3)
d1 = np.full(x.shape, 9.); d2 = d1.copy()
cw, ch = 1.9, 1.05
for r in range(-5, 6):
    for c in range(-5, 6):
        sx = (c + .5*(r % 2) + rng.uniform(-.25, .25)) * cw
        sy = (r + rng.uniform(-.2, .2)) * ch
        d = np.hypot((wx - sx) / cw, (wy - sy) / ch)
        d2 = np.where(d < d1, d1, np.minimum(d2, d)); d1 = np.minimum(d1, d)
joint = smooth(0, .34, d2 - d1)
z = .045 * joint * (.75 + .9 * (fbm(x*.5, y*.5, 9, 2) + .3))
z += .050 * fbm(x*.8, y*.8, 20, 3)                       # broad waviness
z += .012 * fbm(x*2.2 + y*.8, y*9 - x*2, 30, 3)          # brush strokes
z += .007 * fbm(x*22, y*22, 40, 3)                       # grain
crack = np.abs(fbm(x*.45, y*.6, 60, 5)); where = smooth(.05, .25, fbm(x*.35, y*.35, 70, 2))
cr = smooth(.006, 0, crack) * where * .6; z -= .012 * cr

V = np.stack([x, y, z], -1).reshape(-1, 3).astype(np.float32)
idx = np.arange(NX*NY).reshape(NY, NX)
F = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4).astype(np.int32)
warm = (fbm(x*.6, y*.6, 80, 4) + .5)[..., None]
col = np.array([.74, .725, .69]) * (1 - warm*.35) + np.array([.72, .675, .59]) * warm*.35
col *= (1 - .35*cr)[..., None] * (.94 + .06*joint)[..., None]
C = np.concatenate([col, np.ones(x.shape + (1,))], -1).reshape(-1, 4).astype(np.float32)

for o in list(bpy.data.objects): bpy.data.objects.remove(o)
me = bpy.data.meshes.new("Wall")
me.vertices.add(len(V)); me.vertices.foreach_set("co", V.ravel())
me.loops.add(F.size); me.loops.foreach_set("vertex_index", F.ravel())
me.polygons.add(len(F)); me.polygons.foreach_set("loop_start", np.arange(0, F.size, 4, dtype=np.int32))
me.update(calc_edges=True); me.polygons.foreach_set("use_smooth", np.ones(len(F), bool))
me.color_attributes.new("Col", "FLOAT_COLOR", "POINT").data.foreach_set("color", C.ravel())
m = bpy.data.materials.new("Whitewash"); m.use_nodes = True; nt = m.node_tree
b = nt.nodes["Principled BSDF"]; b.inputs["Roughness"].default_value = .95
a = nt.nodes.new("ShaderNodeVertexColor"); a.layer_name = "Col"; nt.links.new(a.outputs["Color"], b.inputs["Base Color"])
me.materials.append(m)
s = bpy.context.scene
s.collection.objects.link(bpy.data.objects.new("Wall", me))

cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); s.collection.objects.link(cam)
cam.data.type = "ORTHO"; cam.data.ortho_scale = W; cam.location = (0, 0, 5); s.camera = cam
sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN")); s.collection.objects.link(sun)
sun.rotation_euler = SUN_FROM.to_track_quat("Z", "Y").to_euler()
sun.data.energy = 3.5; sun.data.angle = .03; sun.data.color = (1, .94, .84)
w = bpy.data.worlds.new("Sky"); w.use_nodes = True; s.world = w
w.node_tree.nodes["Background"].inputs[0].default_value = (.62, .76, 1, 1)
w.node_tree.nodes["Background"].inputs[1].default_value = .38

s.render.engine = "CYCLES"; s.cycles.samples = 64; s.cycles.use_denoising = True
try:
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "OPTIX"; p.get_devices()
    for d in p.devices: d.use = True
    s.cycles.device = "GPU"
except Exception as e:
    print("GPU unavailable, using CPU:", e)
s.view_settings.view_transform = "Standard"
s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = 3840, 2160, 100
s.render.image_settings.file_format = "JPEG"; s.render.image_settings.quality = 92
s.render.filepath = os.path.join(ROOT, "app", "assets", "wall.jpg")
bpy.ops.render.render(write_still=True)
