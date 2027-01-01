"""Shared tools for the critter scripts: shapes, baking, rigging and export.

A critter is a list of parts. Each part is a function  surface(u, t, detail) -> (positions, colours).
It is evaluated twice: on a dense grid with detail (the high-poly sculpt) and on a coarse grid
without it (the model the TV draws). The sculpt is then baked into the coarse model's textures.

Axes: +X = forward, +Y = the animal's left, +Z = away from the wall.
"""
import bpy, os, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PI = np.pi


# ---------- maths ----------
def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def mix(a, b, t):
    return a * (1 - t[..., None]) + b * t[..., None]

def rgb(*c):
    return np.array(c, float)

def hash3(i, j, k):
    v = np.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453
    return v - np.floor(v)

def noise3(p):
    """Smooth value noise in 0..1"""
    i = np.floor(p); f = p - i; f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (np.where(dx, f[..., 0], 1 - f[..., 0]) * np.where(dy, f[..., 1], 1 - f[..., 1])
                     * np.where(dz, f[..., 2], 1 - f[..., 2]))
                out = out + w * hash3(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz)
    return out

def pchip(xk, yk, x):
    """Monotone cubic interpolation: smooth, without overshoot"""
    xk, yk = np.asarray(xk, float), np.asarray(yk, float)
    h = np.diff(xk); d = np.diff(yk) / h
    m = np.zeros_like(yk); m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(xk) - 1):
        if d[i - 1] * d[i] > 0:
            a, b = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (a + b) / (a / d[i - 1] + b / d[i])
    i = np.clip(np.searchsorted(xk, x) - 1, 0, len(h) - 1)
    t = np.clip((x - xk[i]) / h[i], 0, 1)
    return ((1 + 2*t) * (1-t)**2 * yk[i] + t * (1-t)**2 * h[i] * m[i]
            + t*t * (3 - 2*t) * yk[i+1] + t*t * (t-1) * h[i] * m[i+1])

def curve(pts, t):
    """Catmull-Rom through points, t in 0..1"""
    pts = np.asarray(pts, float)
    P = np.vstack([2 * pts[0] - pts[1], pts, 2 * pts[-1] - pts[-2]])
    u = np.clip(t, 0, 1) * (len(pts) - 1); i = np.minimum(u.astype(int), len(pts) - 2); f = (u - i)[..., None]
    a, b, c, d = P[i], P[i+1], P[i+2], P[i+3]
    return .5 * (2*b + (c-a)*f + (2*a-5*b+4*c-d)*f**2 + (3*b-a-3*c+d)*f**3)

def tube(pts, radii, t, th):
    """Returns surface points, outward normals, centre line and radius"""
    c = curve(pts, t)
    tan = curve(pts, np.minimum(t + .01, 1)) - curve(pts, np.maximum(t - .01, 0))
    tan /= np.linalg.norm(tan, axis=-1, keepdims=True)
    side = np.cross(np.array([0, 0, 1.]), tan); side /= np.linalg.norm(side, axis=-1, keepdims=True)
    up = np.cross(tan, side)
    r = pchip(np.linspace(0, 1, len(radii)), radii, t)
    n = side * np.sin(th)[..., None] + up * np.cos(th)[..., None]
    return c + n * r[..., None], n, c, r

def scale_cells(rows, th, around):
    """Brick pattern of scales: row, column, and a 0..1 bump per scale"""
    row = np.floor(rows)
    col = th / (2 * PI) * around + .5 * (row % 2)
    ci = np.floor(col)
    fx, fy = (rows - row) * 2 - 1, (col - ci) * 2 - 1
    return row, ci, (1 - fx ** 4) * (1 - fy ** 4)


# ---------- skin weights ----------
def rigid(bone):
    return lambda u: {bone: np.ones_like(u)}

def chain(names, at):
    """Blends linearly between bones placed at increasing positions along u"""
    def f(u):
        W = {}
        for i, n in enumerate(names):
            w = np.ones_like(u)
            if i > 0: w = np.minimum(w, np.clip((u - at[i-1]) / (at[i] - at[i-1]), 0, 1))
            if i < len(at) - 1: w = np.minimum(w, np.clip((at[i+1] - u) / (at[i+1] - at[i]), 0, 1))
            W[n] = w
        return W
    return f

def leg_weights(name):
    def f(t):
        knee, ank = smooth(.33 - .10, .33 + .10, t), smooth(.667 - .07, .667 + .07, t)
        return {f"{name}_upper": 1 - knee, f"{name}_lower": knee * (1 - ank), f"{name}_foot": ank}
    return f


# ---------- model ----------
def make_object(name, grids, uvs=None, colors=None):
    V, F, base = [], [], 0
    for g in grids:
        a, b = g.shape[:2]
        idx = base + np.arange(a * b).reshape(a, b)
        F.append(np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], -1).reshape(-1, 4))
        V.append(g.reshape(-1, 3)); base += a * b
    V, F = np.concatenate(V), np.concatenate(F)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(V)); me.vertices.foreach_set("co", V.astype(np.float32).ravel())
    me.loops.add(F.size); me.loops.foreach_set("vertex_index", F.astype(np.int32).ravel())
    me.polygons.add(len(F)); me.polygons.foreach_set("loop_start", np.arange(0, F.size, 4, dtype=np.int32))
    me.update(calc_edges=True)
    me.polygons.foreach_set("use_smooth", np.ones(len(F), bool))
    if uvs:
        U = np.concatenate([u.reshape(-1, 2) for u in uvs])
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", U[F.ravel()].astype(np.float32).ravel())
    if colors:
        C = np.concatenate([c.reshape(-1, 3) for c in colors])
        C = np.concatenate([np.clip(C, 0, 1), np.ones((len(C), 1))], 1)
        me.color_attributes.new("Col", 'FLOAT_COLOR', 'POINT').data.foreach_set("color", C.astype(np.float32).ravel())
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob

def set_weights(ob, W):
    for name, w in W.items():
        g = ob.vertex_groups.get(name) or ob.vertex_groups.new(name=name)
        for i in np.nonzero(w > .001)[0]: g.add([int(i)], float(w[i]), "REPLACE")

def select(active, *others):
    for o in bpy.context.scene.objects: o.select_set(False)
    for o in (active, *others): o.select_set(True)
    bpy.context.view_layer.objects.active = active


class Model:
    def __init__(self, name, texture_size, roughness, scale=1.0):
        if not bpy.app.background:
            raise RuntimeError("Run this with blender --background: it clears the open scene.")
        for o in list(bpy.data.objects): bpy.data.objects.remove(o)
        self.name, self.size, self.roughness, self.scale = name, texture_size, roughness, scale
        self.groups, self.plain, self.bones = {}, [], {}

    def part(self, group, surface, low, high, uv, weights, ring=(-PI, PI), extrude=.004):
        """low/high = (positions along the part, segments around). uv = (left, bottom, width, height)"""
        self.groups.setdefault(group, {"extrude": extrude, "parts": []})["parts"].append((surface, low, high, uv, weights, ring))

    def solid(self, grids, color, roughness, bone):
        """Parts with one plain colour, such as eyes"""
        self.plain.append((grids, color, roughness, bone))

    def ball(self, centre, radius, stretch=1.2):
        X, T = np.meshgrid(np.linspace(0, PI, 9), np.linspace(-PI, PI, 15), indexing="ij")
        return np.stack([-np.cos(X) * stretch, np.sin(X) * np.sin(T), np.sin(X) * np.cos(T)], -1) * radius + centre

    def leg_bones(self, name, pts):
        for p, part in zip(pts, ("upper", "lower", "foot")): self.bones[f"{name}_{part}"] = tuple(p)

    def build(self):
        S, scene = self.scale, bpy.context.scene
        lows, highs, pairs = [], [], []
        for gname, g in self.groups.items():
            lg, lu, hg, hc, W, k = [], [], [], [], {}, 0
            for surface, (lx, ln), (hx, hn), (u0, v0, du, dv), weights, (r0, r1) in g["parts"]:
                X, T = np.meshgrid(lx, np.linspace(r0, r1, ln + 1), indexing="ij")
                lg.append(surface(X, T, False)[0] * S)
                lu.append(np.stack([u0 + (X - lx[0]) / (lx[-1] - lx[0]) * du, v0 + (T - r0) / (r1 - r0) * dv], -1))
                for n, w in weights(X.ravel()).items(): W.setdefault(n, []).append((k, w))
                k += X.size
                X, T = np.meshgrid(hx, np.linspace(r0, r1, hn + 1), indexing="ij")
                p, c = surface(X, T, True)
                hg.append(p * S); hc.append(c)
            low, high = make_object(f"{gname}_low", lg, uvs=lu), make_object(f"{gname}_high", hg, colors=hc)
            for n, items in W.items():
                full = np.zeros(k)
                for start, w in items: full[start:start + len(w)] = w
                set_weights(low, {n: full})
            lows.append(low); highs.append(high); pairs.append((low, high, g["extrude"] * S))
        high_tris = 2 * sum(len(h.data.polygons) for h in highs)
        bsdf = self._bake(pairs)

        extras = []
        for i, (grids, color, rough, bone) in enumerate(self.plain):
            m = bpy.data.materials.new(f"{self.name}_plain{i}"); m.use_nodes = True
            b = m.node_tree.nodes["Principled BSDF"]
            b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough
            o = make_object(f"plain{i}", [g * S for g in grids]); o.data.materials.append(m)
            set_weights(o, {bone: np.ones(len(o.data.vertices))}); extras.append(o)

        # Flat, unparented bones: the app places each one itself
        arm = bpy.data.objects.new(f"{self.name}_rig", bpy.data.armatures.new(f"{self.name}_rig"))
        scene.collection.objects.link(arm)
        select(arm)
        bpy.ops.object.mode_set(mode="EDIT")
        for name, h in self.bones.items():
            h = np.array(h) * S
            b = arm.data.edit_bones.new(name); b.head = h; b.tail = (h[0] + .05, h[1], h[2])
        bpy.ops.object.mode_set(mode="OBJECT")
        body = lows[0]
        select(body, *lows[1:], *extras)
        bpy.ops.object.join()
        body.name = self.name; body.parent = arm
        body.modifiers.new("Armature", "ARMATURE").object = arm
        for h in highs: h.hide_render = True; h.hide_set(True)
        select(body, arm)
        assets = os.path.join(ROOT, "app", "assets"); os.makedirs(assets, exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=os.path.join(assets, f"{self.name}.glb"), export_format="GLB",
                                  use_selection=True, export_animations=False, export_yup=True)
        body.data.calc_loop_triangles()
        print(f"RESULT {self.name}: sculpt {high_tris:,} triangles, TV model {len(body.data.loop_triangles):,}")
        self._studio(body)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "blender", f"{self.name}.blend"), compress=True)

    def _bake(self, pairs):
        hm = bpy.data.materials.new("sculpt"); hm.use_nodes = True; nt = hm.node_tree
        at = nt.nodes.new("ShaderNodeVertexColor"); at.layer_name = "Col"
        nt.links.new(at.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])
        w, h = self.size
        img_c = bpy.data.images.new(f"{self.name}_color", w, h)
        img_n = bpy.data.images.new(f"{self.name}_normal", w, h); img_n.colorspace_settings.name = "Non-Color"
        skin = bpy.data.materials.new(f"{self.name}_skin"); skin.use_nodes = True; nt = skin.node_tree
        bsdf = nt.nodes["Principled BSDF"]; bsdf.inputs["Roughness"].default_value = self.roughness
        tc = nt.nodes.new("ShaderNodeTexImage"); tc.image = img_c
        tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = img_n
        scene = bpy.context.scene
        scene.render.engine = "CYCLES"; scene.cycles.samples = 4
        for i, (low, high, ext) in enumerate(pairs):
            low.data.materials.append(skin); high.data.materials.append(hm)
            select(low, high)
            for node, kind, kw in ((tc, "DIFFUSE", {"pass_filter": {"COLOR"}}), (tn, "NORMAL", {})):
                nt.nodes.active = node
                bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=ext,
                                    max_ray_distance=ext * 2.5, margin=5, use_clear=i == 0, **kw)
        for im in (img_c, img_n): im.pack()
        nt.links.new(tc.outputs["Color"], bsdf.inputs["Base Color"])
        nm = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    def _studio(self, body):
        """A lit top view; rendered only when a preview path is given after --"""
        scene = bpy.context.scene
        co = np.empty(len(body.data.vertices) * 3, np.float32); body.data.vertices.foreach_get("co", co)
        lo, hi = co.reshape(-1, 3).min(0), co.reshape(-1, 3).max(0)
        cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); scene.collection.objects.link(cam)
        cam.data.type = "ORTHO"; cam.data.ortho_scale = max(hi[0] - lo[0], (hi[1] - lo[1]) * 1.6) * 1.08
        cam.location = ((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, 5); scene.camera = cam
        sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); scene.collection.objects.link(sun)
        sun.data.energy = 3.5; sun.rotation_euler = (-.5, -.6, 0)
        world = bpy.data.worlds.new("sky"); world.use_nodes = True; scene.world = world
        world.node_tree.nodes["Background"].inputs[0].default_value = (.8, .85, .9, 1)
        world.node_tree.nodes["Background"].inputs[1].default_value = .5
        scene.view_settings.view_transform = "Standard"
        scene.render.resolution_x, scene.render.resolution_y = 1280, 800
        scene.cycles.samples = 16
        if "--" in sys.argv and sys.argv[-1].endswith(".png"):
            scene.render.filepath = sys.argv[-1]
            bpy.ops.render.render(write_still=True)
