"""Builds the boat for the opening. Every plank, rib and rope strand is geometry.

Run from the repo root: blender -b --factory-startup -P tools/make_boat.py
Writes public/boat.bin (mesh), public/wood.webp (grain) and src/data/boat.json (layout).

Boat axes: +z bow, +y up, +x port, origin on the waterline amidships, metres.
Per vertex: position, normal, grain coordinates in metres, and (ambient light, edge wear, plank id, material).
"""
import json
import math
import random
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(bpy.path.abspath("//")) if bpy.data.filepath else Path.cwd()
rnd = random.Random(7)
OUT, STRIPE, INSIDE, BARE, ROPE, METAL, BLACK, BOX, LIGHT = range(9)

V, F, UV, VM, VID, VW = [], [], [], [], [], []


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


# ---------------------------------------------------------------- hull shape
Z0, L0, L1 = -3.3, 6.35, 7.2


def half_beam(t):
    fwd = max(0.0, 1 - max(0.0, (t - 0.42) / 0.58) ** 2.3) ** 0.92
    aft = 1 - 0.30 * max(0.0, (0.42 - t) / 0.42) ** 2
    return 1.06 * (fwd if t > 0.42 else aft)


def sheer(t):
    return 0.60 + 0.60 * max(0.0, (t - 0.32) / 0.68) ** 2.1 + 0.13 * max(0.0, (0.32 - t) / 0.32) ** 2


def keel(t):
    return -0.40 + 0.16 * max(0.0, (0.25 - t) / 0.25) ** 2 + 0.34 * max(0.0, (t - 0.72) / 0.28) ** 2.4


def hull(t, s, off=0.0):
    """Point on the hull: t from stern to bow, s from keel to gunwale, off outwards."""
    def p(tt, ss):
        v = clamp((tt - 0.55) / 0.45) ** 1.5
        x_round = math.sin(ss * math.pi / 2) ** 0.80
        y_round = (1 - math.cos(ss * math.pi / 2)) ** 1.12
        x_vee = 0.10 * ss + 0.90 * ss ** 1.45
        fx = x_round * (1 - v) + (0.62 * ss ** 0.9 + 0.38 * x_vee) * v
        fy = y_round * (1 - v) + ss * v
        yk, ys = keel(tt), sheer(tt)
        return Vector((half_beam(tt) * fx, yk + (ys - yk) * fy, Z0 + tt * (L0 + (L1 - L0) * ss ** 0.75)))
    a = p(t, s)
    if off == 0.0:
        return a
    e = 1e-3
    dt = p(min(1.0, t + e), s) - p(max(0.0, t - e), s)
    ds = p(t, min(1.0, s + e)) - p(t, max(0.0, s - e))
    n = ds.cross(dt)
    if n.length < 1e-9:
        n = Vector((1, 0, 0))
    n.normalize()
    if n.x < 0:
        n = -n
    return a + n * off


# ---------------------------------------------------------------- building blocks
def sweep(sections, mat, ident=None, caps=True, wear=None, u0=None):
    """Skins a list of cross-sections (each a closed ring of points)."""
    ident = rnd.random() if ident is None else ident
    u0 = rnd.uniform(0, 20) if u0 is None else u0
    v0 = rnd.uniform(0, 20)
    n = len(sections[0])
    base = len(V)
    u = u0
    mid_prev = None
    for sec in sections:
        mid = sum(sec, Vector()) / n
        if mid_prev is not None:
            u += (mid - mid_prev).length
        mid_prev = mid
        v = v0
        for k in range(n + 1):
            q = sec[k % n]
            if k:
                v += (sec[k % n] - sec[k - 1]).length
            V.append(q)
            UV.append((u, v))
            VM.append(mat)
            VID.append(ident)
            VW.append(0.0 if wear is None else wear[k % n])
    m = n + 1
    for i in range(len(sections) - 1):
        for k in range(n):
            a = base + i * m + k
            F.append((a, a + 1, a + m + 1, a + m))
    if caps:
        for end, sec in ((0, sections[0]), (1, sections[-1])):
            c = len(V)
            mid = sum(sec, Vector()) / n
            for q in sec:
                d = q - mid
                V.append(q)
                UV.append((u0 + 0.02 * d.x, v0 + d.y + d.z))
                VM.append(mat)
                VID.append(ident)
                VW.append(0.6)
            ring = list(range(c, c + n))
            F.append(tuple(reversed(ring)) if end == 0 else tuple(ring))


def bar(points, side, up, w, h, mat, c=0.006, **kw):
    """A plank of width w and height h along a path, with worn (chamfered) edges."""
    secs = []
    for i, p in enumerate(points):
        s = side(i) if callable(side) else side
        q = up(i) if callable(up) else up
        ww = (w(i) if callable(w) else w) / 2
        hh = (h(i) if callable(h) else h) / 2
        cc = min(c, ww * 0.6, hh * 0.6)
        ring = [(-ww + cc, -hh), (ww - cc, -hh), (ww, -hh + cc), (ww, hh - cc), (ww - cc, hh), (-ww + cc, hh), (-ww, hh - cc), (-ww, -hh + cc)]
        secs.append([Vector(p) + s * a + q * b for a, b in ring])
    sweep(secs, mat, wear=[0.5, 0.5, 0.8, 1, 1, 1, 1, 0.8], **kw)


def box(c, size, mat, ch=0.01, **kw):
    x, y, z = size
    bar([Vector(c) + Vector((0, 0, -z / 2)), Vector(c) + Vector((0, 0, z / 2))], Vector((1, 0, 0)), Vector((0, 1, 0)), x, y, mat, c=ch, **kw)


def tube(points, r, mat, sides=10, closed_ends=True, **kw):
    secs = []
    ref = Vector((0.13, 1, 0.07)).normalized()
    for i, p in enumerate(points):
        d = (Vector(points[min(i + 1, len(points) - 1)]) - Vector(points[max(i - 1, 0)])).normalized()
        a = d.cross(ref)
        if a.length < 0.05:
            a = d.cross(Vector((1, 0, 0)))
        a.normalize()
        b = d.cross(a)
        ref = -b if False else ref
        rr = r(i) if callable(r) else r
        secs.append([Vector(p) + (a * math.cos(2 * math.pi * k / sides) + b * math.sin(2 * math.pi * k / sides)) * rr for k in range(sides)])
    sweep(secs, mat, caps=closed_ends, **kw)


def rope(path, r=0.011, twist=11.0):
    """Three strands laid around each other."""
    pts = [Vector(p) for p in path]
    d = [0.0]
    for a, b in zip(pts, pts[1:]):
        d.append(d[-1] + (b - a).length)
    n = max(8, int(d[-1] / 0.017))
    fine, j = [], 0
    for i in range(n + 1):
        s = d[-1] * i / n
        while j < len(d) - 2 and d[j + 1] < s:
            j += 1
        fine.append(pts[j].lerp(pts[j + 1], clamp((s - d[j]) / max(d[j + 1] - d[j], 1e-9))))
    ident = rnd.random()
    for strand in range(3):
        line = []
        for i, p in enumerate(fine):
            t = (fine[min(i + 1, n)] - fine[max(i - 1, 0)]).normalized()
            a = t.cross(Vector((0.02, 1, 0.01)))
            a = a.normalized() if a.length > 0.05 else Vector((1, 0, 0))
            b = t.cross(a)
            ph = twist * 2 * math.pi * d[-1] * i / n + strand * 2 * math.pi / 3
            line.append(p + (a * math.cos(ph) + b * math.sin(ph)) * r * 0.62)
        tube(line, r * 0.62, ROPE, sides=5, ident=ident)


# ---------------------------------------------------------------- the boat
NST, STRAKES, THK = 58, 9, 0.017
edges = [0.02 + 0.98 * (i / STRAKES) ** 0.92 for i in range(STRAKES + 1)]
ts = [1 - (1 - i / NST) ** 1.12 for i in range(NST + 1)]
for sgn in (1, -1):
    for k in range(STRAKES):
        s0, s1 = edges[k] - (0.012 if k else 0), edges[k + 1]
        mat = STRIPE if k == STRAKES - 1 else OUT
        secs = []
        for t in ts:
            tt = min(t, 0.9985)
            ring = []
            for s, o in ((s0, 0.012), (s0 + 0.004, THK + 0.010), ((s0 + s1) / 2, THK + 0.003), (s1, THK - 0.002), (s1, 0.0), ((s0 + s1) / 2, 0.001)):
                p = hull(tt, s, o)
                ring.append(Vector((sgn * max(p.x, 0.012), p.y, p.z)))
            secs.append(ring if sgn > 0 else ring[::-1])
        sweep(secs, mat, wear=[0.8, 1.0, 0.0, 0.4, 0.2, 0.0] if sgn > 0 else [0.0, 0.2, 0.4, 0.0, 1.0, 0.8])

# Ribs, steamed to the inside of the planking.
for z in np.arange(-2.95, 3.0, 0.36):
    for sgn in (1, -1):
        pts, sides, ups = [], [], []
        for i in range(15):
            s = 0.05 + 0.93 * i / 14
            t = clamp((z - Z0) / (L0 + (L1 - L0) * s ** 0.75))
            p, q = hull(t, s, -0.013), hull(t, s, -0.05)
            pts.append(Vector((sgn * max(p.x, 0.02), p.y, p.z)))
            nrm = (q - p).normalized()
            ups.append(Vector((sgn * nrm.x, nrm.y, nrm.z)))
        bar(pts, Vector((0, 0, 1)), lambda i, u=ups: u[i], 0.042, 0.026, INSIDE, c=0.005)

# Gunwale: an outer rubbing strip and a cap you could sit on.
for sgn in (1, -1):
    cap, rub, inner = [], [], []
    for t in [i / 44 * 0.992 for i in range(45)]:
        p = hull(t, 1.0)
        cap.append(Vector((sgn * max(0.02, p.x - 0.006), p.y + 0.012, p.z)))
        q = hull(t, 0.985, THK + 0.016)
        rub.append(Vector((sgn * max(0.03, q.x), q.y - 0.012, q.z)))
        r = hull(t, 0.93, -0.05)
        inner.append(Vector((sgn * max(0.01, r.x), r.y, r.z)))

    def side_of(line):
        def f(i):
            d = (line[min(i + 1, len(line) - 1)] - line[max(i - 1, 0)]).normalized()
            return Vector((0, 1, 0)).cross(d).normalized()
        return f
    bar(cap, side_of(cap), Vector((0, 1, 0)), 0.088, 0.026, BARE, c=0.008)
    bar(rub, side_of(rub), Vector((0, 1, 0)), 0.032, 0.042, BARE, c=0.010)
    bar(inner[:40], side_of(inner), Vector((0, 1, 0)), 0.024, 0.05, INSIDE)

# Stem, keel, transom.
stem = [hull(0.9985, s) for s in [i / 16 for i in range(17)]]
stem = [Vector((0, p.y, p.z + 0.012)) for p in stem] + [Vector((0, sheer(1) + 0.13, Z0 + L1 + 0.055))]
bar(stem, Vector((1, 0, 0)), lambda i: Vector((0, -0.35, 1)).normalized(), 0.07, 0.10, BARE, c=0.012)
bar([Vector((0, keel(t) - 0.03, Z0 + t * L0)) for t in [i / 24 for i in range(25)]], Vector((1, 0, 0)), Vector((0, 1, 0)), 0.06, 0.12, OUT)
top, bot = sheer(0) + 0.03, keel(0)
rows = 5
for k in range(rows):
    ya, yb = bot + (top - bot) * k / rows, bot + (top - bot) * (k + 1) / rows - 0.004

    def width(y):
        lo, hi = 0.0, 1.0
        for _ in range(30):
            m = (lo + hi) / 2
            lo, hi = (m, hi) if hull(0, m).y < y else (lo, m)
        return hull(0, lo).x + 0.004
    ring = []
    for z in (Z0 - 0.026, Z0 + 0.012):
        ring.append([Vector((-width(ya), ya, z)), Vector((width(ya), ya, z)), Vector((width((ya + yb) / 2), (ya + yb) / 2, z)), Vector((width(yb), yb, z)), Vector((-width(yb), yb, z)), Vector((-width((ya + yb) / 2), (ya + yb) / 2, z))])
    sweep(ring, STRIPE if k == rows - 1 else OUT, wear=[0.5] * 6)
box((0, 0.42, Z0 + 0.05), (1.3, 0.09, 0.05), BARE)

# Floorboards.
for i in range(-3, 4):
    x = i * 0.137
    bar([Vector((x * (1 - 0.35 * clamp((z - 1.0) / 1.6)), -0.165 + 0.05 * clamp((z - 1.2) / 1.4) ** 2 + 0.002 * (i % 2), z)) for z in np.linspace(-2.95, 2.55, 24)],
        Vector((1, 0, 0)), Vector((0, 1, 0)), lambda j: 0.126 * (1 - 0.3 * clamp((np.linspace(-2.95, 2.55, 24)[j] - 1.0) / 1.6)), 0.02, BARE)


def inner_half(z, y):
    lo, hi = 0.0, 1.0
    for _ in range(30):
        m = (lo + hi) / 2
        t = clamp((z - Z0) / (L0 + (L1 - L0) * m ** 0.75))
        lo, hi = (m, hi) if hull(t, m).y < y else (lo, m)
    return hull(clamp((z - Z0) / (L0 + (L1 - L0) * lo ** 0.75)), lo, -0.012).x


# Benches: two planks each, resting on a riser.
SEAT_Y = 0.335
for zc in (-2.45, 0.62):
    for dz in (-0.132, 0.132):
        w = inner_half(zc + dz, SEAT_Y) - 0.02
        bar([Vector((x, SEAT_Y + 0.0015 * math.cos(x * 9), zc + dz)) for x in np.linspace(-w, w, 9)], Vector((0, 0, -1)), Vector((0, 1, 0)), 0.255, 0.034, BARE, c=0.009)
    for sgn in (1, -1):
        w = inner_half(zc, SEAT_Y - 0.06) - 0.035
        box((sgn * w, SEAT_Y - 0.05, zc), (0.03, 0.06, 0.75), INSIDE)
    box((0, (SEAT_Y - 0.16) / 2 - 0.005, zc), (0.05, SEAT_Y + 0.13, 0.05), INSIDE)

# Foredeck.
deck0, deck1 = 2.28, 3.62
for i in range(-6, 7):
    xc = i * 0.118
    zs = [z for z in np.linspace(deck0, deck1, 14) if abs(xc) < inner_half(z, sheer((z - Z0) / L1) - 0.07) + 0.03]
    if len(zs) >= 2:
        bar([Vector((xc, sheer((z - Z0) / L1) - 0.065 + 0.03 * (1 - (xc / 0.8) ** 2), z)) for z in zs], Vector((1, 0, 0)), Vector((0, 1, 0)), 0.112, 0.022, INSIDE)
w = inner_half(deck0, sheer((deck0 - Z0) / L1) - 0.1)
bar([Vector((x, sheer((deck0 - Z0) / L1) - 0.055 + 0.03 * (1 - (x / 0.8) ** 2), deck0 - 0.018)) for x in np.linspace(-w, w, 11)], Vector((0, 0, -1)), Vector((0, 1, 0)), 0.034, 0.125, BARE)
# Mooring post with a crossbar, and a line made fast to it.
py = sheer((2.75 - Z0) / L1)
box((0, py + 0.09, 2.75), (0.085, 0.36, 0.085), BARE, ch=0.014)
tube([Vector((-0.17, py + 0.17, 2.75)), Vector((0.17, py + 0.17, 2.75))], 0.016, METAL)
turns = []
for i in range(150):
    a = i / 149
    ang = a * 2 * math.pi * 5.2
    turns.append((0.062 * math.cos(ang) * (1 + 0.25 * abs(math.cos(2 * ang)) ** 3), py + 0.035 + 0.022 * a * 5.2, 2.75 + 0.062 * math.sin(ang) * (1 + 0.25 * abs(math.sin(2 * ang)) ** 3)))
rope(turns)
rope([(0.06, py + 0.04, 2.76), (0.14, py - 0.02, 2.72), (0.26, py - 0.028, 2.60), (0.31, py - 0.032, 2.42), (0.30, py - 0.05, 2.27), (0.30, py - 0.20, 2.235), (0.28, py - 0.45, 2.22), (0.24, 0.05, 2.15), (0.19, -0.10, 1.95), (0.16, -0.135, 1.78)])
# The rest of that line, coiled down on the boards.
coil = []
for i in range(420):
    a = i / 419
    ang = a * 2 * math.pi * 9.5
    lay = math.floor(a * 3)
    r = 0.115 + 0.022 * ((a * 9.5) % 3.17) + 0.006 * math.sin(ang * 3.1)
    coil.append((0.05 + r * math.cos(ang) * 1.12, -0.138 + 0.021 * a * 3 + 0.004 * math.sin(ang * 2.3) + 0.0 * lay, 1.66 + r * math.sin(ang)))
rope(coil)

# Engine box with a lid, slats, exhaust and fuel tap.
ez0, ez1, ew, eh = -1.30, -0.52, 0.52, 0.30
for i in range(4):
    y = -0.15 + 0.105 * (i + 0.5)
    for sgn in (1, -1):
        box((sgn * ew / 2, y, (ez0 + ez1) / 2), (0.022, 0.099, ez1 - ez0), BOX, ch=0.004)
    for z in (ez0, ez1):
        bar([Vector((-ew / 2, y, z)), Vector((ew / 2, y, z))], Vector((0, 0, -1)), Vector((0, 1, 0)), 0.022, 0.099, BOX, c=0.004)
for i in range(4):
    x = -ew / 2 - 0.02 + (ew + 0.04) * (i + 0.5) / 4
    box((x, eh - 0.018, (ez0 + ez1) / 2), ((ew + 0.04) / 4 - 0.004, 0.026, ez1 - ez0 + 0.07), BOX, ch=0.005)
for z in (ez0 + 0.12, ez1 - 0.12):
    bar([Vector((-ew / 2 + 0.03, eh + 0.004, z)), Vector((ew / 2 - 0.03, eh + 0.004, z))], Vector((0, 0, -1)), Vector((0, 1, 0)), 0.04, 0.018, BOX, c=0.004)
tube([(0.19, eh, -1.18), (0.19, eh + 0.12, -1.18), (0.20, eh + 0.17, -1.20), (0.24, eh + 0.19, -1.26), (0.30, eh + 0.19, -1.36)], 0.024, METAL, sides=12)
tube([Vector((-0.09, eh + 0.012, -0.90)), Vector((-0.09, eh + 0.035, -0.90)), Vector((-0.09, eh + 0.05, -0.87)), Vector((-0.09, eh + 0.05, -0.79)), Vector((-0.09, eh + 0.035, -0.76)), Vector((-0.09, eh + 0.012, -0.76))], 0.007, METAL, sides=8)
# Fuel hose from the can to the engine.
tube([(-0.117, 0.80, 0.62), (-0.112, 0.835, 0.62), (-0.085, 0.850, 0.615), (-0.045, 0.80, 0.60), (-0.022, 0.66, 0.585), (-0.018, 0.48, 0.55), (-0.012, 0.385, 0.48), (0.0, 0.33, 0.33), (0.01, 0.14, 0.28), (0.02, -0.06, 0.18), (0.03, -0.142, -0.02), (0.05, -0.142, -0.25), (0.06, -0.12, -0.42), (0.06, -0.02, -0.52)], 0.0065, BLACK, sides=8)

# Oars along the port side, a bailer, a float.
for dx, dz, dy in ((0.0, 0.0, 0.0), (0.075, 0.16, 0.012)):
    a, b = Vector((0.60 - dx, 0.385 + dy, -2.05 + dz)), Vector((0.48 - dx, 0.40 + dy, 1.05 + dz))
    line = [a.lerp(b, i / 24) for i in range(25)]
    tube(line, lambda i: 0.019 + 0.004 * math.sin(i / 24 * math.pi), BARE, sides=10)
    blade = [b.lerp(b + (b - a).normalized() * 0.62, i / 10) for i in range(11)]
    bar(blade, Vector((0.94, 0.34, 0)), Vector((-0.34, 0.94, 0)), lambda i: 0.04 + 0.10 * math.sin(min(1, i / 6) * math.pi / 2), lambda i: 0.034 - 0.0022 * i, OUT, c=0.006)
rings = []
for h, r in ((0.0, 0.088), (0.006, 0.094), (0.16, 0.116), (0.168, 0.121), (0.168, 0.113), (0.16, 0.110), (0.012, 0.086)):
    rings.append([Vector((-0.50 + r * math.cos(2 * math.pi * k / 28), -0.150 + h, -0.02 + r * math.sin(2 * math.pi * k / 28))) for k in range(28)])
sweep(rings, METAL, caps=True)

# Tiller, rudder and the stern light on its short pole.
box((0, 0.22, Z0 - 0.10), (0.036, 1.05, 0.16), OUT)
tube([Vector((0, 0.80, Z0 - 0.10)), Vector((0, 0.83, Z0 + 0.3)), Vector((0.02, 0.80, Z0 + 0.95))], lambda i: 0.021 - 0.002 * i, BARE)
tube([Vector((-0.62, 0.55, Z0 + 0.06)), Vector((-0.62, 1.55, Z0 + 0.06))], 0.014, METAL)
box((-0.62, 1.60, Z0 + 0.06), (0.05, 0.075, 0.05), LIGHT, ch=0.012)
box((-0.62, 1.65, Z0 + 0.06), (0.07, 0.02, 0.07), BLACK, ch=0.006)


# ---------------------------------------------------------------- to a mesh, with ambient light per vertex
def finish(verts, faces, smooth_deg=38):
    me = bpy.data.meshes.new("m")
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate(clean_customdata=False)
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    # Shade smooth across gentle edges only: average face normals of neighbours within the angle.
    near = {}
    for f in bm.faces:
        for v in f.verts:
            near.setdefault(tuple(round(c, 4) for c in v.co), []).append(f)
    lim = math.cos(math.radians(smooth_deg))
    tri_v, tri_n, tri_i = [], [], []
    for f in bm.faces:
        fn = f.normal
        loops = []
        for v in f.verts:
            n = Vector()
            for g in near[tuple(round(c, 4) for c in v.co)]:
                if g.normal.dot(fn) > lim:
                    n += g.normal * g.calc_area()
            loops.append((v.index, (n if n.length > 1e-12 else fn).normalized()))
        for k in range(1, len(loops) - 1):
            for q in (loops[0], loops[k], loops[k + 1]):
                tri_i.append(q[0])
                tri_n.append(q[1])
    bm.free()
    return tri_i, tri_n


tri_i, tri_n = finish(V, F)
key, order, remap = {}, [], []
for i, n in zip(tri_i, tri_n):
    k = (i, round(n.x * 40), round(n.y * 40), round(n.z * 40))
    if k not in key:
        key[k] = len(order)
        order.append((i, n))
    remap.append(key[k])
print("vertices", len(order), "triangles", len(remap) // 3)

tree = BVHTree.FromPolygons([tuple(v) for v in V], F)
dirs = []
for i in range(56):
    z = 1 - (i + 0.5) / 56
    a = i * 2.399963
    dirs.append(Vector((math.sqrt(1 - z * z) * math.cos(a), math.sqrt(1 - z * z) * math.sin(a), z)))
ao = []
for i, n in order:
    q = n.to_track_quat("Z", "Y")
    o = V[i] + n * 0.004
    hit = 0.0
    tot = 0.0
    for d in dirs:
        w = d.z
        tot += w
        h = tree.ray_cast(o, q @ d, 2.2)
        if h[0] is not None:
            hit += w * (1 - 0.35 * h[3] / 2.2)
    ao.append(1 - hit / tot)

pos = np.array([tuple(V[i]) for i, _ in order], np.float32)
nor = np.array([tuple(n) for _, n in order], np.float32)
uv = np.array([UV[i] for i, _ in order], np.float32)
dat = np.array([(a, VW[i], VID[i], VM[i] / 16) for (i, _), a in zip(order, ao)], np.float32)
idx = np.array(remap, np.uint32)


# ---------------------------------------------------------------- the clear can and the diesel in it
def rounded(hx, hz, r, n=6):
    out = []
    for cx, cz, a0 in ((hx - r, hz - r, 0), (-hx + r, hz - r, 90), (-hx + r, -hz + r, 180), (hx - r, -hz + r, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            out.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    return out


def lathe(profile, cx, cz, y0):
    global V, F, UV, VM, VID, VW
    V, F, UV, VM, VID, VW = [], [], [], [], [], []
    for grow, y in profile:
        pass


CAN = {"x": -0.235, "z": 0.62, "y": SEAT_Y + 0.018, "hx": 0.165, "hz": 0.088, "h": 0.40}


def can_mesh(shrink, top_y, full):
    global V, F, UV, VM, VID, VW
    V, F, UV, VM, VID, VW = [], [], [], [], [], []
    hx, hz, h = CAN["hx"] - shrink, CAN["hz"] - shrink, CAN["h"]
    prof = [(0.030, 0.0), (0.012, 0.004), (0.003, 0.014), (0, 0.030), (0, 0.12), (0.004, 0.128), (0.004, 0.136), (0, 0.144), (0, 0.23), (0.004, 0.238), (0.004, 0.246), (0, 0.254),
            (0, h - 0.075), (0.004, h - 0.050), (0.016, h - 0.030), (0.036, h - 0.016)]
    secs = []
    for g, y in prof:
        yy = min(max(y, shrink), top_y)
        secs.append([Vector((CAN["x"] + a, CAN["y"] + yy, CAN["z"] + b)) for a, b in rounded(hx - g, hz - g, 0.034)][::-1])
    sweep(secs, 0, ident=0.5, u0=0)
    if full:
        # Handle along the top, neck and cap.
        x, z, y = CAN["x"], CAN["z"], CAN["y"] + h - 0.02
        tube([(x - 0.115, y, z), (x - 0.112, y + 0.035, z), (x - 0.09, y + 0.055, z), (x, y + 0.060, z), (x + 0.04, y + 0.055, z), (x + 0.058, y + 0.035, z), (x + 0.060, y, z)], 0.0125, 0, sides=12, ident=0.5)
        tube([(x + 0.118, y - 0.006, z), (x + 0.118, y + 0.036, z)], 0.026, 0, sides=20, ident=0.5)
        tube([(x + 0.118, y + 0.030, z), (x + 0.118, y + 0.058, z)], 0.031, 1, sides=22, ident=0.5)
        tube([(x, y + 0.006, z - 0.05), (x, y + 0.045, z - 0.05)], 0.010, 1, sides=10, ident=0.5)
    ti, tn = finish(V, F, 50)
    kk, od, rm = {}, [], []
    for i, n in zip(ti, tn):
        k = (i, round(n.x * 40), round(n.y * 40), round(n.z * 40))
        if k not in kk:
            kk[k] = len(od)
            od.append((i, n))
        rm.append(kk[k])
    return (np.array([tuple(V[i]) for i, _ in od], np.float32), np.array([tuple(n) for _, n in od], np.float32),
            np.array([VM[i] for i, _ in od], np.float32), np.array(rm, np.uint32))


can = can_mesh(0.0, CAN["h"], True)
fuel = can_mesh(0.0045, CAN["h"] - 0.035, False)

# Where the hull skin is at each height, so the sea can be cut away inside the boat.
ZN, YN, YLO, YHI = 96, 40, -0.45, 1.15
table = np.zeros((YN, ZN), np.uint8)
for j in range(YN):
    y = YLO + (YHI - YLO) * j / (YN - 1)
    for i in range(ZN):
        z = Z0 + L1 * i / (ZN - 1)
        best = 0.0
        for k in range(61):
            s = k / 60
            t = (z - Z0) / (L0 + (L1 - L0) * s ** 0.75)
            if 0 <= t <= 1:
                p = hull(t, s, 0.006)
                if p.y <= y:
                    best = max(best, p.x) if abs(p.y - y) < 0.10 or p.y <= y else best
        t_top = clamp((z - Z0) / L1)
        table[j, i] = 0 if y < keel(t_top) else int(clamp(best / 1.2) * 255)

blob, layout, at = b"", {}, 0


def put(name, arr):
    global blob
    while len(blob) % 4:
        blob += b"\0"
    layout[name] = {"at": len(blob), "n": int(arr.size), "type": arr.dtype.name}
    blob += arr.tobytes()


put("pos", np.clip(np.round(pos / 4.0 * 32767), -32767, 32767).astype(np.int16))
put("nor", np.round(nor * 127).astype(np.int8))
put("uv", (uv % 64).astype(np.float32))
put("dat", np.round(np.clip(dat, 0, 1) * 255).astype(np.uint8))
put("idx", idx if len(pos) > 65535 else idx.astype(np.uint16))
for nm, m in (("can", can), ("fuel", fuel)):
    put(nm + "Pos", m[0])
    put(nm + "Nor", m[1])
    put(nm + "Mat", m[2])
    put(nm + "Idx", m[3].astype(np.uint16))
put("hull", table)
(ROOT / "public/boat.bin").write_bytes(blob)
meta = {"scale": 4.0, "can": CAN, "hull": {"zn": ZN, "yn": YN, "z0": Z0, "length": L1, "ylo": YLO, "yhi": YHI, "max": 1.2}, "light": [-0.62, 1.60, Z0 + 0.06], "parts": layout}
(ROOT / "src/data/boat.json").write_text(json.dumps(meta) + "\n")
print("boat.bin", len(blob), "bytes")


# ---------------------------------------------------------------- wood grain, tiling, made from noise
def noise(shape, stretch, beta, seed):
    r = np.random.default_rng(seed)
    f = np.fft.fft2(r.standard_normal(shape))
    ky, kx = np.meshgrid(np.fft.fftfreq(shape[0]) * shape[0], np.fft.fftfreq(shape[1]) * shape[1], indexing="ij")
    k = np.sqrt((kx * stretch) ** 2 + ky ** 2) + 1.0
    n = np.real(np.fft.ifft2(f * k ** -beta))
    n -= n.mean()
    return n / n.std()


S = (1024, 1024)
rings_ = noise(S, 26, 1.0, 1)
warp = noise(S, 7, 2.0, 2)
yy = np.arange(S[0])[:, None] / S[0]
grain = 0.5 + 0.5 * np.sin(2 * math.pi * (yy * 26 + 1.3 * warp))
fibre = noise(S, 60, 0.55, 3)
albedo = np.clip(0.5 + 0.13 * rings_ + 0.16 * (grain ** 3 - 0.3) + 0.09 * fibre, 0, 1)
crack = np.clip((noise(S, 40, 0.9, 4) - 1.55) * 1.3, 0, 1)
height = np.clip(0.62 + 0.10 * rings_ + 0.07 * fibre - 0.55 * crack + 0.08 * (grain - 0.5), 0, 1)
wear = np.clip(0.5 + 0.20 * noise(S, 3.2, 1.5, 5) + 0.10 * noise(S, 14, 0.9, 6) + 0.05 * noise(S, 1, 0.4, 7), 0, 1)
img = bpy.data.images.new("wood", S[1], S[0], alpha=False)
img.colorspace_settings.name = "Non-Color"
px = np.ones((S[0], S[1], 4), np.float32)
px[..., 0], px[..., 1], px[..., 2] = albedo, height, wear
img.pixels.foreach_set(px.ravel())
sc = bpy.context.scene
sc.render.image_settings.file_format = "WEBP"
sc.render.image_settings.quality = 82
sc.render.image_settings.color_mode = "RGB"
sc.view_settings.view_transform = "Raw"
img.save_render(str(ROOT / "public/wood.webp"), scene=sc)
print("wood.webp", (ROOT / "public/wood.webp").stat().st_size, "bytes")
