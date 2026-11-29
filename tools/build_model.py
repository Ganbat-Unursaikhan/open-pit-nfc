#!/usr/bin/env python3
"""Build model/open-pit.glb (the web model) from the one-piece print STL.

Steps: read the STL (mm, 1:12,500, Z up, ground at Z 14.0) -> give every triangle the colour of the material just
under it (same rules as the printed model specs v11) -> group triangles into named zones (one mesh per zone, used
by the app to highlight a stop) -> write a GLB in real metres (Y up, ground = 0) -> compress it with gltfpack.

Usage (from the nfc.web folder):
    python3 tools/build_model.py            # STL at ../il uurhai/3d.export/OpenPit_3D_Model_1-12500_OnePiece.stl
    python3 tools/build_model.py model.stl
Needs: numpy; Node.js for the final compression step (npx gltfpack).
"""
import json, os, struct, subprocess, sys
from collections import deque
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
STL = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "..", "il uurhai", "3d.export", "OpenPit_3D_Model_1-12500_OnePiece.stl")
RAW = os.path.join(ROOT, "model", "open-pit.raw.glb"); OUT = os.path.join(ROOT, "model", "open-pit.glb")

SCALE, GROUND = 12.5, 14.0                       # 1 mm on the print = 12.5 m; ground level on the print
DECK_A, DECK_B = 0.30933625, 5.95725752          # NFC rail deck plane z = A*y + B (0.3 rad tilt)
PADS, PAD_CY = [65.1, 103.4, 141.6, 179.9], 15.5  # NFC pad centres (specs v11)
RAMP_A, RAMP_B = -0.13421, 18.4453              # central ramp plane z = A*y + B (13.4 % grade)
DUMP_Z = 12.4128                                # truck-built dump plateau, -19.8 m
LEVELS = [14.0, 13.2, 12.4, 11.6, 10.8, 10.0, 6.0]  # in-situ bench levels (0, -10 ... -100 m)

# display colours (sRGB) from the model's colour legend
SRGB = {"base": (91, 58, 34), "rail_deck": (27, 35, 43), "pad_ring": (88, 200, 240), "pad_number": (240, 168, 56),
        "pad_waves": (88, 200, 240), "pad_label": (230, 230, 224), "project_name": (240, 168, 56), "pole_post": (43, 47, 51),
        "pole_lamp": (255, 240, 200), "haul_road": (143, 133, 116), "central_ramp": (143, 133, 116), "internal_dump": (156, 139, 112),
        "spoil_rows": (123, 113, 102), "topsoil": (107, 86, 56), "overburden": (192, 164, 122), "coal_1": (28, 29, 33),
        "interburden_1": (169, 141, 104), "coal_2": (28, 29, 33), "interburden_2": (139, 120, 95), "coal_3": (28, 29, 33)}
CLS = list(SRGB); cid = {k: i for i, k in enumerate(CLS)}
ZONES = ["base", "nfc_rail", "nfc_pad_1", "nfc_pad_2", "nfc_pad_3", "nfc_pad_4", "project_name", "light_poles_north", "light_poles_south",
         "haul_roads", "central_ramp", "internal_dump", "spoil_rows", "coal_seams", "east_benches", "dragline_cut", "pit_rim_walls"]
zid = {k: i for i, k in enumerate(ZONES)}


def load_stl(path):
    raw = open(path, "rb").read()
    n = struct.unpack("<I", raw[80:84])[0]
    rec = np.frombuffer(raw, dtype=np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")]), count=n, offset=84)
    return rec["v"].astype(np.float64)


def find_poles(T):
    """Light poles: clusters of vertices above ground level inside the pit. Returns x, y, top z, ground z."""
    V = T.reshape(-1, 3)
    m = (V[:, 2] > 14.25) & (V[:, 1] > 28)
    pts = V[m]
    key = np.round(pts[:, :2] / 2.5).astype(int)
    poles = []
    for k in np.unique(key, axis=0):
        sel = pts[np.all(key == k, axis=1)]
        if len(sel) < 4:
            continue
        poles.append(sel)
    merged = []                                   # merge clusters split by the 2.5 mm grid
    for sel in poles:
        c = sel[:, :2].mean(0)
        for g in merged:
            if np.hypot(*(g["c"] - c)) < 2.0:
                g["pts"] = np.vstack([g["pts"], sel]); g["c"] = g["pts"][:, :2].mean(0); break
        else:
            merged.append({"c": c, "pts": sel})
    out = []
    for g in merged:
        cx, cy = g["c"]
        near = (np.hypot(V[:, 0] - cx, V[:, 1] - cy) < 0.75)
        out.append((cx, cy, V[near, 2].max(), V[near, 2].min()))
    return np.array(out)


def main():
    T = load_stl(STL); n = len(T)
    C = T.mean(1); X, Y, Z = C[:, 0], C[:, 1], C[:, 2]
    N = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); N /= (np.linalg.norm(N, axis=1)[:, None] + 1e-15); nz = N[:, 2]
    key = np.round(T.reshape(-1, 3) * 1e4).astype(np.int64)
    uniq, inv = np.unique(key, axis=0, return_inverse=True)
    F = inv.reshape(-1, 3); P = uniq / 1e4
    cls = np.full(n, -1, int)

    cls[nz < -0.7] = cid["base"]                                     # bottom faces
    deck = DECK_A * Y + DECK_B; d = Z - deck                         # NFC rail
    rail = (Y < 26.2) & (cls < 0); raised = rail & (d > 0.08)
    pad_of = np.full(n, -1)
    for i, cx in enumerate(PADS):
        near = raised & (np.abs(X - cx) < 13); r = np.hypot(X - cx, Y - PAD_CY)
        lab = near & (Y < 4.6); ring = near & ~lab & (r >= 8.5) & (r <= 11.15); inner = near & ~lab & (r < 8.5)
        cls[lab] = cid["pad_label"]; cls[ring] = cid["pad_ring"]
        cls[inner & (X - cx < 1.5)] = cid["pad_number"]; cls[inner & (X - cx >= 1.5)] = cid["pad_waves"]
        pad_of[near] = i
    cls[raised & (cls < 0)] = cid["project_name"]
    cls[rail & (cls < 0) & (np.abs(d) <= 0.08) & (nz > 0.9)] = cid["rail_deck"]
    cls[rail & (cls < 0)] = cid["base"]

    poles = find_poles(T)                                            # light poles
    for px, py, top, gr in poles:
        m = (cls < 0) & (np.hypot(X - px, Y - py) < 1.0) & (Z > gr + 0.02)
        cls[m & (Z > top - 1.72)] = cid["pole_lamp"]; cls[m & (Z <= top - 1.72)] = cid["pole_post"]
    cls[(cls < 0) & (np.abs(nz) < 0.25)] = cid["base"]               # outer sides

    # edge adjacency (for smoothing and the flood fill)
    E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); E.sort(1)
    fid = np.concatenate([np.arange(n)] * 3); ek = E[:, 0].astype(np.int64) * len(P) + E[:, 1]
    o = np.argsort(ek); eks = ek[o]; fs = fid[o]; same = eks[1:] == eks[:-1]
    pairs = np.c_[fs[:-1][same], fs[1:][same]]

    def route(side):                                                 # haul road along the pole line
        sel = poles[(poles[:, 0] < 101.6) if side == "L" else (poles[:, 0] > 101.6)]
        wall = sel[sel[:, 1] > 40.0]; road = sel[sel[:, 1] <= 40.0]
        wall = wall[np.argsort(-wall[:, 1])]
        road = road[np.argsort(road[:, 0])] if side == "L" else road[np.argsort(-road[:, 0])]
        pts = [(wall[0, 0] + (0.3 if side == "L" else -0.3), wall[0, 1] + 4.0, 10.0)]
        pts += [(p[0], p[1], p[3]) for p in wall] + [(p[0], p[1], p[3]) for p in road]
        pts.append((99.6 if side == "L" else 103.6, 36.87, 12.40))
        return np.array(pts)

    def project(R):
        best_d = np.full(n, np.inf); best_z = np.zeros(n)
        for a, b in zip(R[:-1], R[1:]):
            vx, vy = b[0] - a[0], b[1] - a[1]; L2 = vx * vx + vy * vy
            t = np.clip(((X - a[0]) * vx + (Y - a[1]) * vy) / L2, 0, 1)
            dd = np.hypot(X - (a[0] + t * vx), Y - (a[1] + t * vy)); upd = dd < best_d
            best_d[upd] = dd[upd]; best_z[upd] = (a[2] + t * (b[2] - a[2]))[upd]
        return best_d, best_z

    road = np.zeros(n, bool); eligible = np.zeros(n, bool)
    for s in "LR":
        dist, zr = project(route(s))
        tol = np.where(np.abs(zr - 12.40) < 0.01, 0.006, 0.30)
        ok = (nz > 0.97) & (np.abs(Z - zr) < tol) & (Y > 33.0)
        road |= (cls < 0) & (dist < 3.3) & ok
        eligible |= (dist < 4.3) & ok
    cls[road] = cid["haul_road"]
    for _ in range(2):                                               # smooth the saw-tooth road edge
        isr = (cls == cid["haul_road"]).astype(int); cnt = np.zeros(n, int)
        np.add.at(cnt, pairs[:, 0], isr[pairs[:, 1]]); np.add.at(cnt, pairs[:, 1], isr[pairs[:, 0]])
        cls[(cls < 0) & eligible & (cnt >= 2)] = cid["haul_road"]
        cls[(cls == cid["haul_road"]) & (cnt == 0)] = -1

    ramp = (cls < 0) & (X > 99.9) & (X < 103.3) & (Y > 32.8) & (Y < 97.2) & (nz > 0.97) & (np.abs(Z - (RAMP_A * Y + RAMP_B)) < 0.07)
    cls[ramp] = cid["central_ramp"]

    vz = T[:, :, 2]                                                  # placed material: flood fill over non in-situ faces
    exact = np.zeros(n, bool)
    for L in LEVELS:
        exact |= np.all(np.abs(vz - L) < 0.002, axis=1)
    exact |= np.all(np.abs(vz - 5.04) < 0.03, axis=1)
    domain = (cls < 0) & ~exact & ~((nz > 0.2) & (nz < 0.62))
    adj = [[] for _ in range(n)]
    for a, b in pairs:
        adj[a].append(b); adj[b].append(a)
    seed = domain & (np.abs(Z - DUMP_Z) < 0.002) & (Y > 40) & (Y < 79)
    seed |= domain & (Y > 82) & (Y < 88) & (((X > 25) & (X < 95)) | ((X > 108) & (X < 178))) & (Z > 10.0) & (Z < 10.6)
    placed = seed.copy(); q = deque(np.nonzero(seed)[0])
    while q:
        f = q.popleft()
        for g in adj[f]:
            if not placed[g] and domain[g]:
                placed[g] = True; q.append(g)
    cls[placed & (Y < 79.6)] = cid["internal_dump"]; cls[placed & (Y >= 79.6)] = cid["spoil_rows"]

    zz = Z - 0.0005                                                  # in-situ: colour of the material just under the face
    band = np.select([zz > 13.2, zz > 12.4, zz > 11.6, zz > 10.8, zz > 10.0, zz > 6.0],
                     ["topsoil", "overburden", "coal_1", "interburden_1", "coal_2", "interburden_2"], "coal_3")
    rest = cls < 0
    cls[rest] = [cid[b] for b in band[rest]]

    name = np.array(CLS)[cls]; zone = np.full(n, -1, int)            # zones = meshes in the GLB
    zone[name == "base"] = zid["base"]; zone[name == "rail_deck"] = zid["nfc_rail"]
    padc = np.isin(name, ["pad_ring", "pad_number", "pad_waves", "pad_label"])
    for i in range(4):
        zone[padc & (pad_of == i)] = zid[f"nfc_pad_{i+1}"]
    zone[name == "project_name"] = zid["project_name"]
    polec = np.isin(name, ["pole_post", "pole_lamp"])
    zone[polec & (X < 101.6)] = zid["light_poles_north"]; zone[polec & (X >= 101.6)] = zid["light_poles_south"]
    zone[name == "haul_road"] = zid["haul_roads"]; zone[name == "central_ramp"] = zid["central_ramp"]
    zone[name == "internal_dump"] = zid["internal_dump"]; zone[name == "spoil_rows"] = zid["spoil_rows"]
    insitu = np.isin(name, ["topsoil", "overburden", "coal_1", "interburden_1", "coal_2", "interburden_2", "coal_3"])
    coal = np.isin(name, ["coal_1", "coal_2", "coal_3"])
    zone[insitu & coal] = zid["coal_seams"]; nc = insitu & ~coal
    zone[nc & (Y > 95) & (Y < 114.6) & (X > 17) & (X < 186.2) & (Z <= 10.05)] = zid["dragline_cut"]
    zone[nc & (zone < 0) & (Y > 114.3) & (Z < 13.99)] = zid["east_benches"]
    zone[nc & (zone < 0)] = zid["pit_rim_walls"]
    assert (zone >= 0).all()

    lin = lambda c: np.where(np.asarray(c) / 255 <= 0.04045, np.asarray(c) / 255 / 12.92, ((np.asarray(c) / 255 + 0.055) / 1.055) ** 2.4)
    COL = np.array([lin(SRGB[k]) for k in CLS], np.float32)
    XC, YC = (P[:, 0].min() + P[:, 0].max()) / 2, (P[:, 1].min() + P[:, 1].max()) / 2
    W = np.c_[(P[:, 0] - XC) * SCALE, (P[:, 2] - GROUND) * SCALE, -(P[:, 1] - YC) * SCALE]
    bins, views, accs, meshes, nodes, off = [], [], [], [], [], 0

    def view(b, target):
        nonlocal off
        pad = (-len(b)) % 4
        views.append({"buffer": 0, "byteOffset": off, "byteLength": len(b), "target": target}); bins.append(b + b"\0" * pad); off += len(b) + pad
        return len(views) - 1
    for zi, zname in enumerate(ZONES):
        fz = np.nonzero(zone == zi)[0]
        if not len(fz):
            continue
        kv = F[fz].astype(np.int64) * 64 + cls[fz][:, None]      # split vertices where the colour changes (flat colours)
        u, iv = np.unique(kv.ravel(), return_inverse=True)
        pos = W[u // 64].astype(np.float32); col = COL[u % 64]; idx = iv.reshape(-1, 3).astype(np.uint32)
        a = view(pos.tobytes(), 34962); b = view(col.tobytes(), 34962); c = view(idx.tobytes(), 34963)
        accs += [{"bufferView": a, "componentType": 5126, "count": len(pos), "type": "VEC3", "min": pos.min(0).tolist(), "max": pos.max(0).tolist()},
                 {"bufferView": b, "componentType": 5126, "count": len(col), "type": "VEC3"},
                 {"bufferView": c, "componentType": 5125, "count": int(idx.size), "type": "SCALAR"}]
        k = len(accs)
        meshes.append({"name": zname, "primitives": [{"attributes": {"POSITION": k - 3, "COLOR_0": k - 2}, "indices": k - 1, "material": 0}]})
        nodes.append({"name": zname, "mesh": len(meshes) - 1})
        print(f"  {zname:18s} {len(fz):7d} triangles")
    binbuf = b"".join(bins)
    gltf = {"asset": {"version": "2.0", "generator": "open-pit-nfc tools/build_model.py"}, "scene": 0,
            "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes,
            "materials": [{"name": "print_colours", "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.92}}],
            "buffers": [{"byteLength": len(binbuf)}], "bufferViews": views, "accessors": accs}
    js = json.dumps(gltf, separators=(",", ":")).encode(); js += b" " * ((-len(js)) % 4)
    with open(RAW, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(js) + 8 + len(binbuf)))
        f.write(struct.pack("<I4s", len(js), b"JSON")); f.write(js); f.write(struct.pack("<I4s", len(binbuf), b"BIN\0")); f.write(binbuf)
    print(f"raw GLB {os.path.getsize(RAW):,} bytes, {len(poles)} light poles found")
    subprocess.run(["npx", "--yes", "gltfpack@1.3.0", "-i", RAW, "-o", OUT, "-cc", "-kn", "-km", "-vp", "14", "-vc", "8"], check=True)
    os.remove(RAW)
    print(f"wrote {OUT}: {os.path.getsize(OUT):,} bytes")


if __name__ == "__main__":
    main()
