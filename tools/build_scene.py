#!/usr/bin/env python3
"""Build data/scene.json: where the moving machines, light poles, light towers and LED strips sit on the model.

The terrain itself is never changed (that is model/open-pit.glb, the printed shape). This script reads the same STL,
makes a ground-height grid from it (2.5 m cells, light poles left out) and places every truck route, excavator,
the dragline, dozers, light towers and the LED frame on that grid, so everything follows the printed blueprint.

Usage (from the site folder):
    python3 tools/build_scene.py            # STL at ../il uurhai/3d.export/OpenPit_3D_Model_1-12500_OnePiece.stl
    python3 tools/build_scene.py model.stl
Needs: numpy.
"""
import json, math, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from build_model import load_stl, find_poles, SCALE, GROUND, DECK_A, DECK_B  # noqa: E402

STL = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "..", "il uurhai", "3d.export", "OpenPit_3D_Model_1-12500_OnePiece.stl")
OUT = os.path.join(ROOT, "data", "scene.json")
RES = 0.2                                         # grid cell on the print, mm (2.5 m)

# Machine sizes: metres per unit of the machine models in src/world.js (same shapes as the team's presentation).
# Machines are drawn about twice their real size so they can be seen on a 2.5 km model. The dragline is drawn at its real size
# (19.5 m base, 29 m over the shoes) because it has to fit on the printed dragline pad, whose flat top is about 39 x 26 m.
K = {"truck": 22, "shovel": 26, "dozer": 26, "drill": 26, "dragline": 12, "tower": 28}
LANE_OB, LANE_COAL = 13.5, 9.5                   # half the distance between the two lanes of a road, m
TRUCK_HALF_W, POLE_R = 0.28 * K["truck"], 6.3     # wheel half-width of a truck; post radius of a printed light pole


def main():
    T = load_stl(STL)
    V = T.reshape(-1, 3)
    XC, YC = (V[:, 0].min() + V[:, 0].max()) / 2, (V[:, 1].min() + V[:, 1].max()) / 2
    to_world = lambda X, Y, Z: ((X - XC) * SCALE, (Z - GROUND) * SCALE, -(Y - YC) * SCALE)
    to_print = lambda x, z: (x / SCALE + XC, -z / SCALE + YC)
    poles = find_poles(T)

    # ---- ground grid: highest up-facing surface per cell, light poles left out
    nrm = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    C = T.mean(1)
    keep = nrm[:, 2] > 1e-9
    for px, py, top, gr in poles:
        keep &= ~((np.hypot(C[:, 0] - px, C[:, 1] - py) < 1.0) & (C[:, 2] > gr + 0.02))
    G = T[keep]
    nx, ny = int(math.ceil(V[:, 0].max() / RES)) + 1, int(math.ceil(V[:, 1].max() / RES)) + 1
    H = np.full(ny * nx, -np.inf)
    xs, ys = G[:, :, 0], G[:, :, 1]
    i0 = np.clip(np.ceil(xs.min(1) / RES - 1e-9), 0, nx - 1).astype(np.int64); i1 = np.clip(np.floor(xs.max(1) / RES + 1e-9), 0, nx - 1).astype(np.int64)
    j0 = np.clip(np.ceil(ys.min(1) / RES - 1e-9), 0, ny - 1).astype(np.int64); j1 = np.clip(np.floor(ys.max(1) / RES + 1e-9), 0, ny - 1).astype(np.int64)
    w = np.maximum(i1 - i0 + 1, 0); h = np.maximum(j1 - j0 + 1, 0); cnt = w * h
    tri = np.nonzero(cnt)[0]
    for part in np.array_split(tri, max(1, int(cnt[tri].sum() // 4_000_000) + 1)):
        c = cnt[part]; idx = np.repeat(part, c)
        loc = np.arange(c.sum()) - np.repeat(np.cumsum(c) - c, c)
        ii = i0[idx] + loc % w[idx]; jj = j0[idx] + loc // w[idx]
        gx, gy = ii * RES, jj * RES
        (x0, y0, z0), (x1, y1, z1), (x2, y2, z2) = [(G[idx, k, 0], G[idx, k, 1], G[idx, k, 2]) for k in range(3)]
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        ok = np.abs(den) > 1e-12; den = np.where(ok, den, 1)
        a = ((y1 - y2) * (gx - x2) + (x2 - x1) * (gy - y2)) / den
        b = ((y2 - y0) * (gx - x2) + (x0 - x2) * (gy - y2)) / den
        inside = ok & (a >= -1e-7) & (b >= -1e-7) & (a + b <= 1 + 1e-7)
        z = a * z0 + b * z1 + (1 - a - b) * z2
        np.maximum.at(H, (jj * nx + ii)[inside], z[inside])
    H = H.reshape(ny, nx)

    def ground(x, z):
        X, Y = to_print(x, z)
        fi, fj = np.clip(X / RES, 0, nx - 1.001), np.clip(Y / RES, 0, ny - 1.001)
        i, j = int(fi), int(fj); u, v = fi - i, fj - j
        q = H[j:j + 2, i:i + 2]
        if not np.isfinite(q).all():
            fin = q[np.isfinite(q)]
            q = np.where(np.isfinite(q), q, fin.max() if fin.size else GROUND)
        zz = (q[0, 0] * (1 - u) + q[0, 1] * u) * (1 - v) + (q[1, 0] * (1 - u) + q[1, 1] * u) * v
        return float((zz - GROUND) * SCALE)

    r1 = lambda v: round(float(v), 1)

    # cells under the light-pole posts have no up-facing surface once the poles are left out: fill them from neighbours
    for _ in range(8):
        bad = ~np.isfinite(H)
        Hp = np.pad(H, 1, constant_values=-np.inf)
        nb = np.stack([Hp[1 + dj:ny + 1 + dj, 1 + di:nx + 1 + di] for dj in (-1, 0, 1) for di in (-1, 0, 1) if dj or di])
        fin = np.isfinite(nb); cnt = fin.sum(0)
        fill = bad & (cnt >= 4)
        if not fill.any():
            break
        H[fill] = np.where(fin, nb, 0).sum(0)[fill] / cnt[fill]

    def smooth(a, win):
        if win <= 1:
            return np.asarray(a, float)
        a = np.asarray(a, float); k = win // 2
        ap = np.concatenate([np.repeat(a[:1], k, 0), a, np.repeat(a[-1:], k, 0)])
        ker = np.ones(win) / win
        return np.apply_along_axis(lambda c: np.convolve(c, ker, mode="valid"), 0, ap) if a.ndim > 1 else np.convolve(ap, ker, mode="valid")

    # ---- routes: centre lines through control points, every 6 m, heights from the ground grid
    def catmull(pts, step=6.0):
        P = np.array(pts, float)
        P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
        out = []
        for k in range(1, len(P) - 2):
            p0, p1, p2, p3 = P[k - 1], P[k], P[k + 1], P[k + 2]
            n = max(2, int(np.linalg.norm(p2 - p1) / 1.0))
            for t in np.linspace(0, 1, n, endpoint=False):
                t2, t3 = t * t, t * t * t
                out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
        out.append(P[-2]); out = np.array(out)
        return resample(out, step)

    def resample(xz, step=6.0):
        d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(xz, axis=0), axis=1))]
        s = np.arange(0, d[-1], step); s = np.r_[s, d[-1]] if d[-1] - s[-1] > step * 0.3 else s
        return np.c_[np.interp(s, d, xz[:, 0]), np.interp(s, d, xz[:, 1])]

    def frame(xz):
        t = np.gradient(xz, axis=0); t /= np.linalg.norm(t, axis=1)[:, None] + 1e-12
        return t, np.c_[-t[:, 1], t[:, 0]]                      # normal = left of the direction of travel

    def band(c, n, y, cap=45.0):
        """Free width on each side of point c along normal n before the ground leaves the road level y."""
        out = []
        for sgn in (1, -1):
            d = 0.0
            while d < cap and abs(ground(*(c + n * sgn * (d + 2.5))) - y) <= 1.5:
                d += 2.5
            out.append(d)
        return out

    pole_xz = np.array([[to_world(p[0], p[1], p[3])[0], to_world(p[0], p[1], p[3])[2]] for p in poles])
    NEED = TRUCK_HALF_W + POLE_R + 0.5                          # lane centre to pole centre

    def route(ctrl, lane, bulb, recentre=True):
        """Two-lane loop: out on the `lane` side (load at the start), turn at the far end (dump), back on the other side."""
        xz = catmull(ctrl)
        for _ in range(2 if recentre else 0):                                      # centre the line in the road where the road is bounded
            yr = [ground(x, z) for x, z in xz]; t, n = frame(xz)
            shift = np.zeros(len(xz))
            for k in range(len(xz)):
                wp, wm = band(xz[k], n[k], yr[k])
                if wp < 45 and wm < 45:
                    shift[k] = (wp - wm) / 2
            xz = resample(xz + n * smooth(shift, 9)[:, None])
        yraw = np.array([ground(x, z) for x, z in xz]); y = smooth(yraw, 5); t, n = frame(xz)
        N = len(xz); sg = 1 if lane > 0 else -1; L = abs(lane)
        lo, hi = np.zeros(N), np.zeros(N)
        for k in range(N):
            wp, wm = band(xz[k], n[k], yraw[k], cap=60)
            lo[k], hi[k] = -wm + TRUCK_HALF_W + 0.5, wp - TRUCK_HALF_W - 0.5
        S = np.r_[0, np.cumsum(np.linalg.norm(np.diff(xz, axis=0), axis=1))]
        near = []                                               # poles beside this route: (arc position, lateral offset)
        for q in pole_xz:
            k = int(np.argmin(np.hypot(*(xz - q).T)))
            e = float(np.dot(q - xz[k], n[k]))
            if abs(e) < L + NEED + 25:
                near.append((S[k], e))
        sep = 2 * TRUCK_HALF_W + 1.0
        WIN = 45.0
        # one decision per pole for its whole stretch of road, so the lanes do not jump from side to side
        modes = []
        for sp, e in near:
            ks = [k for k in range(N) if abs(S[k] - sp) < WIN]
            if not ks:
                continue
            lw = min((e - NEED) - lo[k] for k in ks); rw = min(hi[k] - (e + NEED) for k in ks)
            if max(lw, rw) >= sep:
                mode = "left" if lw >= rw else "right"
            elif lw >= 0 and rw >= 0:
                mode = "split"
            else:
                mode = "left" if lw >= rw else "right"          # squeeze into the wider side
            modes.append((sp, e, mode))
        o_out, o_back = np.zeros(N), np.zeros(N)
        for k in range(N):
            a0, b0 = lo[k], max(lo[k], hi[k])
            ia, ib = [a0, b0], [a0, b0]                         # allowed range for the out lane and the back lane
            for sp, e, mode in modes:
                if abs(S[k] - sp) >= WIN:
                    continue
                if mode == "left":
                    ia[1] = ib[1] = min(ia[1], e - NEED)
                elif mode == "right":
                    ia[0] = ib[0] = max(ia[0], e + NEED)
                else:
                    if sg > 0:
                        ia[0] = max(ia[0], e + NEED); ib[1] = min(ib[1], e - NEED)
                    else:
                        ia[1] = min(ia[1], e - NEED); ib[0] = max(ib[0], e + NEED)
            if ia == ib:
                a1, b1 = ia
                if b1 - a1 >= sep:
                    h = min(L, (b1 - a1) / 2); c = float(np.clip(0.0, a1 + h, b1 - h))
                    o_out[k], o_back[k] = c + sg * h, c - sg * h
                else:                                           # too narrow: both directions share one lane here
                    o_out[k] = o_back[k] = (a1 + b1) / 2
            else:
                o_out[k] = float(np.clip(sg * L, ia[0], max(ia[0], ia[1])))
                o_back[k] = float(np.clip(-sg * L, ib[0], max(ib[0], ib[1])))
        lanes = [smooth(o_out, 5), smooth(o_back, 5)]
        o_out, o_back = lanes
        P_out = xz + n * o_out[:, None]; P_back = xz + n * o_back[:, None]
        end = xz[-1] + t[-1] * bulb; start = xz[0] - t[0] * bulb
        loop_xz = np.vstack([P_out, end, P_back[::-1], start])
        ly = smooth([ground(x, z) for x, z in loop_xz], 5)
        loop = np.c_[loop_xz[:, 0], ly, loop_xz[:, 1]]
        # report: lane points off the road level and the closest pole to a truck's wheels
        off = sum(1 for k in range(N) for P in (P_out, P_back) if abs(ground(*P[k]) - yraw[k]) > 2.0)
        gap = min([np.min(np.hypot(*(P - q).T)) for q in pole_xz for P in (P_out, P_back)] or [99]) - TRUCK_HALF_W - POLE_R
        if os.environ.get("DEBUG"):
            for q in pole_xz:
                for nm, P in (("out", P_out), ("back", P_back)):
                    d = np.hypot(*(P - q).T); k = int(np.argmin(d))
                    if d[k] - TRUCK_HALF_W - POLE_R < 0:
                        print(f"    pole ({q[0]:.0f},{q[1]:.0f}) vs {nm} lane at ({P[k][0]:.0f},{P[k][1]:.0f}): gap {d[k] - TRUCK_HALF_W - POLE_R:.1f}")
            for k in range(N):
                for nm, P in (("out", P_out), ("back", P_back)):
                    if abs(ground(*P[k]) - yraw[k]) > 2.0:
                        print(f"    {nm} lane off the road at ({P[k][0]:.0f},{P[k][1]:.0f}): {ground(*P[k]) - yraw[k]:+.1f} m  band lo/hi {lo[k]:.1f}/{hi[k]:.1f} o {(o_out if nm == 'out' else o_back)[k]:.1f}")
        return {"loop": loop, "iDump": N, "len": float(S[-1]), "off": off, "gap": float(gap)}

    def pole_chain(side):
        sel = poles[(poles[:, 0] < XC) if side < 0 else (poles[:, 0] > XC)]
        wall = sel[sel[:, 1] > 40.0]; wall = wall[np.argsort(-wall[:, 1])]
        road = sel[sel[:, 1] <= 40.0]; road = road[np.argsort(road[:, 0])] if side < 0 else road[np.argsort(-road[:, 0])]
        return np.vstack([wall, road])

    def ob_route(side):
        m = lambda pts: [(side * -x, z) for x, z in pts]          # control points are written for the west (left) side
        # middle of the printed road (measured on the print): -50 m bench, ramp to -40, -40 m road, ramp to -30,
        # -30 m road, ramp to -20, -20 m road along the end wall and the front, then onto the top of the dump
        ctrl = m([(-860, -440), (-930, -432), (-985, -415), (-1018, -392),
                  (-1025, -372), (-1025, -330), (-1027, -292),
                  (-1042, -262), (-1068, -232), (-1090, -200), (-1098, -172),
                  (-1099, -150), (-1101, -125), (-1104, -98),
                  (-1113, -72), (-1124, -40), (-1134, 0), (-1146, 38), (-1154, 62),
                  (-1155, 85), (-1156, 115), (-1160, 146),
                  (-1178, 176), (-1189, 220), (-1192, 300), (-1190, 380), (-1181, 425), (-1160, 452), (-1120, 471),
                  (-1050, 476), (-900, 476), (-750, 476), (-600, 476), (-450, 476), (-380, 474),
                  (-330, 468), (-300, 445), (-290, 390), (-290, 200), (-293, 100), (-318, 42), (-380, 24), (-460, 22), (-540, 22)])
        return route(ctrl, LANE_OB if side < 0 else -LANE_OB, bulb=22, recentre=False)

    ob_w, ob_e = ob_route(-1), ob_route(1)
    coal = route([(0, -318), (0, -296), (0, -275), (0, -200), (0, 0), (0, 200), (0, 400), (0, 515), (0, 540), (0, 562)], -LANE_COAL, bulb=18)
    print("routes (lanes: points off the road level / closest pole to a truck's wheels):")
    for name, r in (("ob-west", ob_w), ("ob-east", ob_e), ("coal", coal)):
        print(f"  {name:8s} {r['len']:6.0f} m one way, {len(r['loop'])} loop points, off-road lane points {r['off']}, pole gap {r['gap']:.1f} m")

    P = lambda x, z, dy=0.0: [r1(x), r1(ground(x, z) + dy), r1(z)]
    yaw_to = lambda a, b: math.atan2(-(b[2] - a[2]), b[0] - a[0])      # three.js rotation.y that points local +x from a to b
    FACE_N = math.pi / 2                                              # facing the back (-z), where the working faces are

    scene = {
        "schema": "open-pit-nfc/scene@1",
        "note": "Generated by tools/build_scene.py from the print STL. World metres, Y up, ground level y = 0.",
        "k": K,
        "routes": [
            {"id": "ob-west", "load": "ob", "speed": 70, "trucks": 4, "tLoad": 6.4, "tDump": 4.2, "iDump": ob_w["iDump"],
             "loop": [[r1(a), r1(b), r1(c)] for a, b, c in ob_w["loop"]]},
            {"id": "ob-east", "load": "ob", "speed": 70, "trucks": 4, "tLoad": 6.4, "tDump": 4.2, "iDump": ob_e["iDump"],
             "loop": [[r1(a), r1(b), r1(c)] for a, b, c in ob_e["loop"]]},
            {"id": "coal", "load": "coal", "speed": 52, "trucks": 3, "tLoad": 7.2, "tDump": 4.2, "iDump": coal["iDump"],
             "loop": [[r1(a), r1(b), r1(c)] for a, b, c in coal["loop"]]},
        ],
        "shovels": [
            {"id": "west-face", "color": "orange", "pos": P(-832, -468), "dig": FACE_N, "route": "ob-west", "spill": "ob", "period": 6.4},
            {"id": "east-face", "color": "orange", "pos": P(832, -468), "dig": FACE_N, "route": "ob-east", "spill": "ob", "period": 6.4},
            {"id": "coal-floor", "color": "yellow", "pos": P(30, -338), "dig": FACE_N, "route": "coal", "spill": "coal", "period": 7.2},
            {"id": "bench-30", "color": "yellow", "pos": P(-250, -660), "dig": FACE_N, "truck": P(-275, -642), "truckYaw": 0, "spill": "coal", "period": 6.8},
            {"id": "bench-10", "color": "orange", "pos": P(380, -862), "dig": FACE_N, "truck": P(405, -845), "truckYaw": math.pi, "spill": "ob", "period": 6.6},
        ],
        # on the printed dragline pad at the south end of the strip (flat top at -78 m, 34 m above the coal floor, as in the
        # schematic): digs the -50 m bench on the working-bench side, swings about 90 degrees and casts onto the spoil rows on
        # the rail side. The walking shoes are turned along the strip so they fit on the 26 m wide top. Boom 98 m at 30 degrees.
        "dragline": {"base": P(-327, -300), "baseYaw": round(math.pi / 2, 4), "dig0": P(-390, -362, 1), "dig1": P(-369, -342, 1),
                     "dump": P(-388, -239, 22), "boomDeg": 30, "boomLen": 98, "high": [86, -40], "carry": [62, -48]},
        "dozers": [{"a": P(-640, 58), "b": P(-640, 14)}, {"a": P(640, 58), "b": P(640, 14)}],
        "drill": {"pos": P(-520, -856), "yaw": 0, "holes": [P(x, z) for x in (-588, -572, -556, -540) for z in (-874, -862, -850, -838)]},
        "stockpile": {"pos": P(48, 570), "r": 30, "h": 26},
        "towers": [
            {"pos": P(-770, -440), "aim": P(-845, -470)}, {"pos": P(770, -440), "aim": P(845, -470)},
            {"pos": P(-430, -405), "aim": P(-345, -310)}, {"pos": P(-60, -322), "aim": P(20, -330)},
            {"pos": P(-720, 72), "aim": P(-590, 26)}, {"pos": P(720, 72), "aim": P(590, 26)},
        ],
        "poles": {"lampRadius": 10.6, "chains": []},
        "frame": {},
    }
    for side in (-1, 1):
        chain = []
        for px, py, top, gr in pole_chain(side):
            x, yg, z = to_world(px, py, gr)
            chain.append([r1(x), r1((top - 0.85 - GROUND) * SCALE), r1(z), r1(yg)])   # lamp centre height, ground height
        scene["poles"]["chains"].append(chain)
    for s in scene["shovels"]:
        if "truck" in s:
            s["truckYaw"] = round(s["truckYaw"], 4)
        s["dig"] = round(s["dig"], 4)

    # LED frame: the model's outline at the top edge (ground level, dropping down the tilted rail at the front) and at the bottom
    hx, hz = (V[:, 0].max() - V[:, 0].min()) / 2 * SCALE, (V[:, 1].max() - V[:, 1].min()) / 2 * SCALE
    cr = 60.0
    def rrect(y_of_z, n=10):
        pts = []
        corners = [(hx - cr, -hz + cr, -math.pi / 2), (hx - cr, hz - cr, 0.0), (-hx + cr, hz - cr, math.pi / 2), (-hx + cr, -hz + cr, math.pi)]
        for cx, cz, a0 in corners:
            for k in range(n + 1):
                a = a0 + k / n * math.pi / 2
                x, z = cx + math.cos(a) * cr, cz + math.sin(a) * cr
                pts.append([r1(x), r1(y_of_z(z)), r1(z)])
        return pts
    z_rail = -(26.2 - YC) * SCALE                                     # where the tilted NFC rail starts
    def top_y(z):
        if z <= z_rail:
            return 0.6
        Y = -z / SCALE + YC
        return (DECK_A * Y + DECK_B - GROUND) * SCALE + 0.6
    scene["frame"] = {"top": rrect(top_y), "bottom": rrect(lambda z: (V[:, 2].min() - GROUND) * SCALE + 0.6)}

    def checks():
        for s in scene["shovels"]:
            print(f"  shovel {s['id']:10s} at {s['pos']}")
        print(f"  dragline base {scene['dragline']['base']}, dump {scene['dragline']['dump']}")
    checks()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(scene, f, separators=(",", ":"))
    print(f"wrote {OUT}: {os.path.getsize(OUT):,} bytes")


if __name__ == "__main__":
    main()
