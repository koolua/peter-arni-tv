"""Swallowtail butterfly.

Run: blender --background --factory-startup --python blender/build_butterfly.py
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

# Wing outlines: (distance from the body, position along the body)
FORE = (np.array([(.02, .10), (.2, .27), (.45, .42), (.7, .50), (.88, .50), (.97, .44), (1.0, .36)]),
        np.array([(.02, -.05), (.2, -.10), (.45, -.10), (.68, -.06), (.84, .04), (.94, .17), (1.0, .34)]))
HIND = (np.array([(.02, .04), (.2, .08), (.4, .06), (.55, -.04), (.64, -.18), (.66, -.27)]),
        np.array([(.02, -.34), (.1, -.47), (.2, -.58), (.32, -.60), (.45, -.53), (.57, -.42), (.64, -.32), (.66, -.28)]))
ROOT_XY = (.02, .0)
YELLOW, BLACK = rgb(.86, .62, .11), rgb(.016, .012, .012)

def outline(wing):
    """Distance from wing root to wing edge, by direction"""
    lead, trail = wing
    y = np.linspace(.02, lead[-1, 0], 400)
    x = np.concatenate([pchip(lead[:, 0], lead[:, 1], y), pchip(trail[:, 0], trail[:, 1], y)[::-1]])
    y = np.concatenate([y, y[::-1]])
    phi, r = np.arctan2(y - ROOT_XY[1], x - ROOT_XY[0]), np.hypot(y - ROOT_XY[1], x - ROOT_XY[0])
    o = np.argsort(phi)
    return phi[o], r[o]

def wing(shape, sg, hind):
    lead, trail = shape
    edge_phi, edge_r = outline(shape)
    y0, y1 = lead[0, 0], lead[-1, 0]
    def f(u, v, detail):
        t = v if sg > 0 else 1 - v                     # mirrored so both wings face up
        y = y0 + (y1 - y0) * t
        a, b = pchip(trail[:, 0], trail[:, 1], y), pchip(lead[:, 0], lead[:, 1], y)
        if hind: a = a - .20 * np.exp(-((y - .285) / .020) ** 2)     # the "swallow tail"
        x = a + (b - a) * u
        z = (.016 if hind else .030) + .05 * y * (1 - y) + .012 * np.sin(u * PI)
        p = np.stack([x, y * sg, z], -1)
        if not detail: return p, None
        dx, dy = x - ROOT_XY[0], y - ROOT_XY[1]
        phi, r = np.arctan2(dy, dx), np.hypot(dx, dy)
        rho = r / np.interp(phi, edge_phi, edge_r)     # 0 at the root, 1 at the edge
        first, last, cells = (1.35, 2.95, 7) if hind else (.72, 1.95, 9)
        k = (phi - first) / (last - first) * cells
        fr = k - np.floor(k)
        vein = np.exp(-(np.minimum(fr, 1 - fr) * (last - first) / cells * r / .0065) ** 2)
        nz = noise3(p * 45)
        col = mix(YELLOW, rgb(.90, .74, .28), nz * .6)
        black = np.clip(vein * .95, 0, 1)
        spots = lambda at, wide: smooth(.25, .55, np.exp(-((rho - at) / wide) ** 2 - ((fr - .5) / .30) ** 2))
        if hind:
            black = np.maximum(black, smooth(.66, .70, rho + .03 * np.cos(2 * PI * fr)))
            black = np.maximum(black, smooth(.24, .16, rho))
            col = mix(col, BLACK, black)
            col = mix(col, rgb(.06, .19, .62), np.exp(-((rho - .78) / .045) ** 2) * smooth(.1, .35, fr) * smooth(.9, .65, fr) * .9)
            col = mix(col, YELLOW, spots(.925, .035) * (rho < 1))
            eye = np.hypot(x + .47, y - .125)
            col = mix(col, rgb(.02, .05, .2), smooth(.068, .060, eye))
            col = mix(col, rgb(.68, .085, .02), smooth(.050, .043, eye))
        else:
            black = np.maximum(black, smooth(.79, .82, rho + .015 * np.cos(2 * PI * fr)))
            black = np.maximum(black, smooth(.30, .22, rho + (nz - .5) * .1))
            for at, wide in ((.47, .045), (.66, .05)):   # bars along the front edge
                black = np.maximum(black, smooth(wide, wide - .015, np.abs(rho - at)) * smooth(1.14, 1.08, phi))
            col = mix(col, BLACK, black)
            col = mix(col, YELLOW, spots(.90, .032))
        dust = .88 + .24 * noise3(p * 190)
        return p + np.array([0, 0, 1.]) * (vein * .003)[..., None], col * dust[..., None]
    return f

PROFILE = np.array([(-.42, .002), (-.39, .020), (-.2, .038), (-.05, .035), (0, .046), (.08, .055), (.14, .043), (.165, .031),
                    (.19, .036), (.215, .024), (.225, .002)])

def body(x, th, detail):
    w = pchip(PROFILE[:, 0], PROFILE[:, 1], x)
    s, c = np.sin(th), np.cos(th)
    p = np.stack([x, w * s, .03 + w * c], -1)
    if not detail: return p, None
    fur = noise3(np.stack([x * 45, th * 14, x * 0], -1))
    a = np.abs(th)
    col = mix(rgb(.035, .026, .020), YELLOW * .75, smooth(.75, 1.0, a) * smooth(.15, .05, x))
    col = mix(col, rgb(.30, .22, .08), smooth(.5, .8, fur) * smooth(-.03, .03, x) * .7)
    rings = (.5 + .5 * np.cos(x * 130)) ** 4 * smooth(0, -.06, x)
    return p + np.stack([x * 0, s, c], -1) * (fur * .006 - rings * .003)[..., None], col * (.7 + .5 * fur)[..., None]

def feeler(P):
    def f(t, th, detail):
        p, n, c, r = tube(P, [.005, .0045, .0045, .005, .012, .003], t, th)
        return p, (np.broadcast_to(BLACK, p.shape) if detail else None)
    return f

m = Model("butterfly", (1024, 1024), .75, scale=.75)
m.bones["body"] = (0, 0, .03)
ys = lambda n: np.linspace(0, 1, n)
for i, (side, sg) in enumerate((("L", 1), ("R", -1))):
    # Separate bake groups: the front wings overlap the hind wings
    for kind, shape, bottom, hind in (("fore", FORE, .665, False), ("hind", HIND, .34, True)):
        m.bones[kind + side] = (0, .025 * sg, .03)
        m.part(kind, wing(shape, sg, hind), (ys(13), 72 if hind else 26), (ys(420), 640),
               (.005 + i * .5, bottom, .485, .32), rigid(kind + side), ring=(0, 1), extrude=.008)
    P = np.array([(.20, .014, .035), (.27, .045, .05), (.36, .10, .05), (.45, .165, .04)]) * [1, sg, 1]
    m.part("body", feeler(P), (ys(12), 5), (ys(40), 16), (.005 + i * .5, .08, .48, .05), rigid("body"))
m.part("body", body, (np.unique(np.concatenate([np.linspace(-.39, .2, 20), PROFILE[:, 0]])), 12), (np.linspace(-.42, .225, 500), 200),
       (.005, .17, .99, .15), rigid("body"))
m.build()
