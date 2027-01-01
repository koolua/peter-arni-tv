"""Lizard (Mediterranean wall lizard) and gecko (Moorish gecko). Both share one skeleton layout.

Run: blender --background --factory-startup --python blender/build_reptiles.py -- lizard
     blender --background --factory-startup --python blender/build_reptiles.py -- gecko
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

GECKO = "gecko" in sys.argv[sys.argv.index("--"):]

if GECKO:
    BODY = [(-1.0, .002), (-.96, .012), (-.8, .028), (-.55, .050), (-.3, .073), (-.12, .070), (0, .085), (.15, .125),
            (.30, .150), (.45, .142), (.58, .112), (.66, .094), (.72, .110), (.79, .136), (.85, .129), (.91, .100),
            (.96, .068), (.985, .042), (.996, .019), (1.0, .002)]
    FLATNESS, AROUND, TAIL_STEP = .64, 56, .09
    EYE = dict(x=.872, y=.094, z=.118, r=.025, color=(.03, .015, .006))
    LEGS = {"front": ([(.60, .075, .055), (.56, .225, .08), (.67, .310, .030), (.715, .345, .016)], [.044, .032, .023, .021]),
            "hind": ([(.03, .055, .055), (.13, .225, .085), (-.02, .305, .032), (.02, .355, .016)], [.055, .040, .025, .021])}
    TOES = {"front": [(-75, .078), (-34, .090), (4, .095), (42, .090), (84, .075)],
            "hind": [(-70, .080), (-30, .095), (6, .102), (42, .096), (80, .078)]}
    TOE_RADII = [.0095, .0095, .0125, .0175, .014, .001]        # wide sticky pads at the end
else:
    BODY = [(-1.60, .0015), (-1.5, .006), (-1.1, .018), (-.7, .034), (-.3, .054), (-.1, .069), (0, .080),
            (.15, .106), (.30, .122), (.45, .118), (.60, .099), (.70, .079), (.76, .084), (.82, .093),
            (.88, .080), (.94, .056), (.975, .037), (.992, .020), (1.0, .002)]
    FLATNESS, AROUND, TAIL_STEP = .80, 44, .15
    EYE = dict(x=.887, y=.066, z=.104, r=.0195, color=(.012, .008, .005))
    LEGS = {"front": ([(.60, .060, .062), (.555, .195, .090), (.68, .268, .030), (.722, .290, .016)], [.040, .027, .017, .017]),
            "hind": ([(.03, .045, .060), (.15, .195, .095), (-.01, .285, .032), (.045, .330, .016)], [.052, .038, .019, .018])}
    TOES = {"front": [(-28, .055), (2, .080), (27, .092), (50, .085), (82, .060)],   # angle, length
            "hind": [(-42, .060), (-14, .092), (8, .125), (28, .155), (68, .085)]}
    TOE_RADII = [.0095, .0078, .0062, .0006]

BODY = np.array(BODY)
TAIL_TIP = BODY[0, 0]
HEAD_PLATES = np.array([(.985, 0), (.955, .016), (.93, 0), (.915, .034), (.885, .012), (.888, .052),
                        (.85, 0), (.845, .034), (.84, .07), (.815, .014), (.812, .05)])

# Rows spaced so scales stay square on the body and elongated on the tail
xd = np.linspace(TAIL_TIP, 1, 8000)
wd = np.maximum(pchip(BODY[:, 0], BODY[:, 1], xd), .008)
stretch = 1 + 1.3 * smooth(.05, -.25, xd)
rd = np.concatenate([[0], np.cumsum(np.diff(xd) / (2*PI*wd[1:] / AROUND * stretch[1:]))])

def lizard_colour(x, a, n1, n2, head):
    col = mix(rgb(.235, .185, .060), rgb(.150, .215, .045), smooth(-.1, .6, x) * smooth(1.2, .5, a))
    col = mix(col, rgb(.20, .145, .075), smooth(0, -.5, x))
    dark = rgb(.022, .016, .009)
    tail = .35 + .65 * smooth(-1.0, 0, x)
    spine, net = smooth(.34, .12, a) * smooth(.42, .58, n1), smooth(.95, .6, a) * smooth(.56, .68, n2)
    col = mix(col, dark, np.clip(spine * .9 + net * .7, 0, 1) * (1 - .55 * head) * tail)
    flank = smooth(1.02, 1.2, a) * smooth(2.1, 1.85, a)
    col = mix(col, dark * 1.8, flank * (.45 + .55 * smooth(.35, .5, n1)) * tail * (1 - head * .6))
    stripe = np.exp(-((a - .98) / .11) ** 2) * smooth(.9, .74, x) * smooth(-.9, 0, x)
    col = mix(col, rgb(.56, .52, .27), stripe * .85)
    return mix(col, rgb(.62, .55, .38), smooth(1.95, 2.3, a))

def gecko_colour(x, a, n1, n2, head):
    col = mix(rgb(.27, .190, .120), rgb(.185, .125, .078), smooth(.35, .65, n2))
    wave = np.sin((x + (n1 - .5) * .10 - .03 * np.cos(a * 2)) * 2 * PI / .205)
    bands = smooth(.15, .62, wave) * smooth(.84, .74, x)
    col = mix(col, rgb(.045, .029, .019), bands * .88)
    col = mix(col, rgb(.50, .39, .27), smooth(-.45, -.8, wave) * .45 * smooth(.84, .74, x))
    streak = np.exp(-((a - 1.28) / .16) ** 2) * smooth(.62, .70, x) * smooth(.99, .95, x)     # stripe through the eye
    col = mix(col, rgb(.05, .032, .02), np.clip(streak + .6 * smooth(.60, .72, n1) * smooth(.74, .84, x), 0, 1) * .85)
    return mix(col, rgb(.62, .53, .40), smooth(1.9, 2.25, a))

def body(x, th, detail):
    w = pchip(BODY[:, 0], BODY[:, 1], x)
    h = w * (FLATNESS - .12 * smooth(.8, .95, x))
    zc = h * .72 + .008 + .022 * smooth(.6, .85, x)
    c, s = np.cos(th), np.sin(th)
    brow = .012 * np.exp(-((x - EYE["x"]) / .032) ** 2 - ((np.abs(th) - .95) / .38) ** 2)
    jaw = .006 * np.exp(-((x - .81) / .04) ** 2 - ((np.abs(th) - 1.7) / .5) ** 2)
    r = 1 + (brow + jaw) / np.maximum(w, .01)
    p = np.stack([x, w * s * r, zc + h * np.where(c > 0, c, c * .72) * r], -1)
    if not detail: return p, None

    row, ci, bump = scale_cells(np.interp(x, xd, rd), th, AROUND)
    cell = 2 * PI * w / AROUND
    head = smooth(.79, .83, x) * smooth(1.9, 1.5, np.abs(th))
    plates = 0 * head if GECKO else head           # geckos have no large head plates
    d = np.sort(np.stack([np.hypot(x - a, np.abs(p[..., 1]) - b) for a, b in HEAD_PLATES]), 0)
    plate = smooth(0, .006, d[1] - d[0])
    lift = np.full_like(x, .24)
    knob = np.zeros_like(x)
    if GECKO:                                      # rows of larger, paler knobs
        knob = ((ci % 4 == 0) & (row % 4 == 0) & (np.abs(th) < 1.7) & (x < .8)) * 1.
        lift = .20 + .75 * knob
    disp = (1 - plates) * bump * cell * lift + plates * plate * .0035
    groove = (1 - plates) * (.55 + .45 * smooth(0, .5, bump)) + plates * (.5 + .5 * plate)
    # Colour is sampled at each scale's centre, so markings follow whole scales
    thc = (ci + .5 - .5 * (row % 2)) / AROUND * 2 * PI * (1 - plates) + th * plates
    q = np.stack([x, np.sin(thc) * w, np.cos(thc) * w], -1)
    col = (gecko_colour if GECKO else lizard_colour)(x, np.abs(thc), noise3(q * 30 + 7), noise3(q * 62 + 31), head)
    col = mix(col, rgb(.52, .41, .29), knob * .55)
    ear = np.exp(-((x - (.745 if GECKO else .785)) / .012) ** 2 - ((np.abs(th) - 1.55) / .16) ** 2)
    col = mix(col, rgb(.022, .016, .009), ear)
    rnd = hash3(row, ci, row * 0 + 3) * (1 - plates) + .5 * plates
    n = np.stack([x * 0, s, c], -1)
    return p + n * (disp - ear * .01)[..., None], col * (groove * (.8 + .4 * rnd))[..., None]

def limb(pts, radii, toe, seed):
    def f(t, th, detail):
        p, n, c, r = tube(pts, radii, t, th)
        if not detail: return p, None
        row, ci, bump = scale_cells(t * (16 if toe else 30), th, 6 if toe else 18)
        col = np.broadcast_to(rgb(.23, .16, .10) if GECKO else rgb(.20, .150, .058), p.shape)
        if toe:
            col = mix(col, rgb(.36, .28, .20), smooth(.45, .7, t)) if GECKO else mix(col, rgb(.035, .025, .016), smooth(.80, .9, t))
        elif GECKO:
            col = mix(col, rgb(.05, .032, .021), smooth(.2, .7, np.sin(t * 21 + noise3(c * 30 + seed) * 2.5)) * .8)
        else:
            ns = noise3(c * 42 + n * 1.1 + seed)
            col = mix(col, rgb(.03, .021, .011), smooth(.52, .64, ns) * .85)
            col = mix(col, rgb(.48, .43, .22), smooth(.33, .24, ns) * .7)
        col = mix(col, rgb(.55, .48, .32), smooth(1.9, 2.4, np.abs(th)))
        shade = (.55 + .45 * smooth(0, .5, bump)) * (.8 + .4 * hash3(row, ci, row * 0 + seed))
        return p + n * (bump * r * .09)[..., None], col * shade[..., None]
    return f


m = Model("gecko" if GECKO else "lizard", (2048, 1024), .55 if GECKO else .5)
spine = [.80, .68, .58, .44, .30, .16, .03] + [-.12 - TAIL_STEP * i for i in range(10)]
names = [f"spine{i:02d}" for i in range(len(spine))]
for n, x in zip(names, spine): m.bones[n] = (x, 0, .06)

hx = np.interp(np.arange(0, rd[-1], 1 / 7), rd, xd); hx[-1] = 1.0
lx = np.unique(np.concatenate([np.linspace(TAIL_TIP, .6, 58), np.linspace(.6, .96, 22), [.975, .985, .992, .997, 1.0]]))
m.part("body", body, (lx, 26), (hx, AROUND * 7), (.005, .43, .99, .56), chain(names[::-1], spine[::-1]), extrude=.012)

li = ti = 0
for which, (pts, radii) in LEGS.items():
    pts = np.array(pts)
    for side, flip in (("L", np.array([1, 1, 1])), ("R", np.array([1, -1, 1]))):
        name = which + side
        m.leg_bones(name, pts * flip)
        m.part("legs", limb(pts * flip, radii, False, li * 7 + 1), (np.linspace(0, 1, 30), 14), (np.linspace(0, 1, 260), 144),
               (.005 + li * .25, .225, .235, .19), leg_weights(name))
        ank, palm = pts[2], pts[3]
        base = np.degrees(np.arctan2(*(palm - ank)[[1, 0]]))
        for ang, L in TOES[which]:
            a = np.radians(base + ang - 12); d = np.array([np.cos(a), np.sin(a), 0])
            s0 = palm * [1, 1, 0] + [0, 0, .013] - d * .014
            curl = np.array([-d[1], d[0], 0]) * L * .07
            P = np.array([s0, s0 + d*L*.36 + curl + [0, 0, .006], s0 + d*L*.72 + curl, s0 + d*L*1.1 - [0, 0, .007]])
            m.part("legs", limb(P * flip, TOE_RADII, True, li * 7 + 1), (np.array([0, .2, .4, .6, .78, .9, 1.0]), 6),
                   (np.linspace(0, 1, 110), 48), (.005 + (ti % 10) * .1, .01 + (ti // 10) * .105, .088, .088), rigid(f"{name}_foot"))
            ti += 1
        li += 1

m.solid([m.ball(np.array([EYE["x"], s * EYE["y"], EYE["z"]]), EYE["r"]) for s in (1, -1)], EYE["color"], .08, "spine00")
m.build()
