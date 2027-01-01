"""American cockroach.

Run: blender --background --factory-startup --python blender/build_cockroach.py
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

PROFILE = np.array([(-.52, .002), (-.505, .045), (-.44, .098), (-.3, .142), (-.1, .165), (.1, .167), (.22, .158), (.29, .166),
                    (.36, .152), (.41, .118), (.44, .078), (.465, .062), (.485, .042), (.497, .02), (.5, .002)])

def body(x, th, detail):
    w = pchip(PROFILE[:, 0], PROFILE[:, 1], x)
    h = w * .48
    c, s = np.cos(th), np.sin(th)
    y = w * s
    p = np.stack([x, y, .04 + h * np.where(c > 0, c, c * .6)], -1)
    if not detail: return p, None
    top = smooth(1.75, 1.5, np.abs(th))
    shield = smooth(-.004, .004, x - (.205 + 1.9 * y * y))          # plate behind the head
    head = smooth(-.003, .004, x - (.432 - 1.5 * y * y))
    wing = (1 - shield) * top
    seam = .03 * smooth(.2, -.25, x) + .006 * np.sin(x * 9)         # left wing lies over the right
    over = smooth(-.0015, .0015, y - seam)
    f = np.where(y > seam, (y - seam) / (w - seam + .01), (seam - y) / (w + seam + .01))
    nz = noise3(p * 26)
    vein = (.5 + .5 * np.cos(2 * PI * (f * 6.5 + .5 * smooth(.2, -.5, x) + nz * .25))) ** 8
    cross = (.5 + .5 * np.cos(x * 330 + f * 26 + nz * 5)) ** 10
    disp = shield * (1 - head) * top * .012 + wing * (over * .006 + vein * .0022 + cross * .0008)
    segments = (.5 + .5 * np.cos(x * 90)) ** 6

    col = mix(rgb(.085, .020, .007), rgb(.20, .060, .017), smooth(.55, 1.0, f))
    col = mix(col, rgb(.040, .010, .004), np.clip(vein * .65 + cross * .2, 0, 1))
    col = mix(col, rgb(.07, .018, .007), np.exp(-((y - seam) / .005) ** 2) * .8)
    edge = np.hypot((x - .325) / .105, y / .135)                    # pale rim, dark blotches
    blotch = smooth(.86, .62, edge + .5 * np.exp(-(y / .02) ** 2) * smooth(.34, .26, x) + (nz - .5) * .25)
    col = mix(col, mix(rgb(.50, .29, .105), rgb(.095, .026, .010), blotch), shield)
    eyes = head * smooth(.030, .036, np.abs(y)) * smooth(.485, .478, x)
    col = mix(col, mix(rgb(.20, .075, .028), rgb(.01, .008, .007), eyes), head)
    belly = mix(rgb(.17, .060, .022), rgb(.06, .02, .009), segments)
    col = mix(belly, col, top)
    n = np.stack([x * 0, s, c], -1)
    return p + n * disp[..., None], col * (.85 + .3 * noise3(p * 60))[..., None]

def limb(pts, radii, base, tip):
    def f(t, th, detail):
        p, n, c, r = tube(pts, radii, t, th)
        if not detail: return p, None
        rings = (.5 + .5 * np.cos(t * 2 * PI * 30)) ** 4
        col = mix(base, tip, smooth(.2, .8, t)) * (.8 + .4 * noise3(p * 60))[..., None]
        return p + n * (rings * r * .08)[..., None], col
    return f

m = Model("cockroach", (1024, 1024), .3, scale=.85)
m.bones["spine00"] = (.05, 0, .05)
lx = np.unique(np.concatenate([np.linspace(-.44, .44, 34), PROFILE[:, 0]]))
m.part("body", body, (lx, 24), (np.linspace(-.52, .5, 1500), 700), (.005, .5, .99, .49), rigid("spine00"), extrude=.015)

BROWN, DARK = rgb(.14, .045, .015), rgb(.05, .016, .008)
LEGS = {"front": [(.33, .06, .012), (.46, .17, .040), (.40, .30, .045), (.45, .37, .008)],
        "mid": [(.20, .07, .010), (.26, .25, .045), (.13, .40, .045), (.13, .49, .008)],
        "hind": [(.06, .07, .010), (.05, .29, .050), (-.20, .42, .045), (-.30, .47, .008)]}
i = k = 0
for which, pts in LEGS.items():
    for side, flip in (("L", [1, 1, 1]), ("R", [1, -1, 1])):
        P = np.array(pts) * flip; name = which + side
        m.leg_bones(name, P)
        m.part("legs", limb(P, [.022, .027, .017, .0125, .010, .0065, .004], BROWN, DARK), (np.linspace(0, 1, 20), 8),
               (np.linspace(0, 1, 240), 64), (.005 + i * .166, .33, .150, .15), leg_weights(name))
        for j in range(4):                                          # spines on the shin
            t = .40 + j * .065
            a, b = curve(P, np.array([t, t + .03]))
            d = (b - a) / np.linalg.norm(b - a)
            out = np.cross(d, [0, 0, 1]) * (1 if j % 2 else -1)
            tip = a + d * .024 + out * .030
            m.part("legs", limb(np.array([a, (a + tip) / 2, tip]), [.0045, .003, .0004], DARK, DARK), (np.linspace(0, 1, 3), 4),
                   (np.linspace(0, 1, 8), 12), (.005 + k * .041, .27, .030, .035), rigid(f"{name}_lower"))
            k += 1
        i += 1

for i, (side, sg) in enumerate((("L", 1), ("R", -1))):
    P = np.array([(.455, .035, .055), (.64, .12, .09), (.87, .25, .07), (1.12, .36, .05)]) * [1, sg, 1]
    names = [f"ant{side}{j}" for j in range(5)]
    at = [0, .2, .4, .6, .8]
    for n, t in zip(names, at): m.bones[n] = tuple(curve(P, np.array([t]))[0])
    m.part("feelers", limb(P, [.0085, .006, .005, .0038], BROWN, DARK), (np.linspace(0, 1, 22), 5),
           (np.linspace(0, 1, 300), 24), (.005 + i * .5, .17, .48, .06), chain(names, at))
    C = np.array([(-.46, .045, .04), (-.53, .085, .045), (-.60, .11, .04)]) * [1, sg, 1]
    m.part("feelers", limb(C, [.013, .010, .002], BROWN, DARK), (np.linspace(0, 1, 6), 6),
           (np.linspace(0, 1, 80), 32), (.005 + i * .5, .08, .2, .06), rigid("spine00"))
m.build()
