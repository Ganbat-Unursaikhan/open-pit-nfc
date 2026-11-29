"""Build the design walk-through from the team's AutoCAD drawing (op ashig.dwg).

    python3 tools/build_design.py "path/to/op ashig.dwg"        (needs node + npm install, see README)
    python3 tools/build_design.py path/to/op_ashig.json         (a JSON made earlier by tools/dwg_to_json.mjs)

Writes
    design/sheets/<id>.svg   the six drawing sheets as web vector drawings (metres, y down)
    data/design.json         per sheet: titles, key figures, regions and the geometry the 3D chapters are built from

All geometry is in metres relative to the lower-left corner of its sheet (x right, y up). The drawing is in
millimetres at true size (1 unit = 1 mm), so plan and section coordinates are real distances.
"""
import io
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from dwg2svg import Renderer, arc_pts, bulge_pts, esc  # noqa: E402

# ---------------------------------------------------------------------------------------------- sheets
# Frame of each sheet in drawing units (mm), found from the frame rectangles of the drawing.
SHEETS = [
    {"id": "face", "bbox": [226524, 386461, 321564, 520875], "scale": "1:500", "stop": "dig-load",
     "title": "Digging and loading face",
     "titleMn": "CAT 6040 экскаватор CAT 785 автосамосвалын хослолоор ухаж ачих мөргөцгийн паспорт"},
    {"id": "dragline", "bbox": [-306550, 12, -9550, 420055], "scale": "1:1000", "stop": "dragline",
     "title": "Dragline stripping with re-handling", "titleMn": "Дахин шидэлтэй схем"},
    {"id": "lanes", "bbox": [230090, 250418, 314090, 369218], "scale": "1:200", "stop": "haulage",
     "title": "Haul road: lanes and width", "titleMn": "Хөдөлгөөний зурвасын тоо болон замын өргөн"},
    {"id": "sight", "bbox": [12, 12, 297012, 210012], "scale": "1:500", "stop": "haulage",
     "title": "Seeing danger over a crest", "titleMn": "Замын план дээрх аюулыг харах зай"},
    {"id": "dump", "bbox": [-981554, 17795, -387554, 437795], "scale": "1:1000", "stop": "dumping",
     "title": "Dumping on the internal dump", "titleMn": "Овоолго дээр асгалтын схем"},
    {"id": "grader", "bbox": [910, 222322, 210910, 519322], "scale": "1:500", "stop": "road-upkeep",
     "title": "Motor grader work pattern", "titleMn": "Автогрейдерийн ажлын схем"},
]
TINY = (296700, 437000, 297100, 437450)        # a stray miniature copy of the face sheet's title block

# ---------------------------------------------------------------------------------------------- helpers
def load(path):
    if path.lower().endswith('.json'):
        return json.load(open(path))
    tmp = os.path.join(tempfile.mkdtemp(), 'drawing.json')
    subprocess.run(['node', os.path.join(HERE, 'dwg_to_json.mjs'), path, tmp], check=True, cwd=ROOT)
    return json.load(open(tmp))


class Sheet:
    def __init__(self, db, spec):
        self.db, self.spec = db, spec
        self.X0, self.Y0, self.X1, self.Y1 = spec['bbox']
        self.by = {e['handle']: e for e in db['entities']}

    def r(self, x, y):
        """drawing units -> metres from the sheet's lower-left corner"""
        return [round((x - self.X0) / 1000, 3), round((y - self.Y0) / 1000, 3)]

    def pts(self, handle):
        """points of an entity (polyline, line, arc, solid or hatch boundary), in sheet metres"""
        e = self.by[handle]
        t = e['type']
        if t == 'LINE':
            p = [(e['startPoint']['x'], e['startPoint']['y']), (e['endPoint']['x'], e['endPoint']['y'])]
        elif t == 'LWPOLYLINE':
            v = e['vertices']
            closed = bool(e.get('flag', 0) & 512) or bool(e.get('flag', 0) & 1)
            p = [(v[0]['x'], v[0]['y'])]
            for i in range(len(v) - 1 + (1 if closed else 0)):
                a, b = v[i], v[(i + 1) % len(v)]
                p += bulge_pts((a['x'], a['y']), (b['x'], b['y']), a.get('bulge', 0) or 0)
        elif t == 'ARC':
            c = e['center']
            p = arc_pts(c['x'], c['y'], e['radius'], e['startAngle'], e['endAngle'])
        elif t == 'HATCH':
            v = e['boundaryPaths'][0]['vertices']
            p = [(q['x'], q['y']) for q in v]
        else:
            raise ValueError(t)
        return [self.r(x, y) for x, y in p]

    def point(self, handle, key):
        q = self.by[handle][key]
        return self.r(q['x'], q['y'])

    def arc(self, handle):
        e = self.by[handle]
        c = e['center']
        return {"c": self.r(c['x'], c['y']), "r": round(e['radius'] / 1000, 3),
                "a0": round(e['startAngle'], 4), "a1": round(e['endAngle'], 4)}


def chain(*parts):
    """join point lists, dropping a repeated joint"""
    out = []
    for p in parts:
        for q in p:
            if not out or abs(out[-1][0] - q[0]) > 1e-3 or abs(out[-1][1] - q[1]) > 1e-3:
                out.append(q)
    return out


def rev(p):
    return list(reversed(p))


# ---------------------------------------------------------------------------------------------- the face sheet's tables
def ole_tables(db, sheet):
    """The face sheet shows two Excel tables pasted into AutoCAD (OLE objects). Their workbooks are inside the
    drawing; read the shown range of each and return (frame in sheet metres, rows)."""
    try:
        import olefile
        import openpyxl
    except ImportError:
        print('  (olefile/openpyxl not installed: the two tables on the face sheet are left out)')
        return []
    out = []
    seen = set()
    for e in db['entities']:
        if e['type'] != 'OLE2FRAME':
            continue
        lu, rd = e['leftUpPoint'], e['rightDownPoint']
        if abs(rd['x'] - lu['x']) < 1000:          # tiny copies
            continue
        if not (sheet.X0 <= lu['x'] <= sheet.X1 and sheet.Y0 <= lu['y'] <= sheet.Y1):
            continue
        raw = bytes.fromhex(e['binaryData'])
        i = raw.find(bytes.fromhex('D0CF11E0A1B11AE1'))
        if i < 0:
            continue
        pkg = olefile.OleFileIO(io.BytesIO(raw[i:])).openstream('Package').read()      # the embedded .xlsx
        wb = openpyxl.load_workbook(io.BytesIO(pkg), data_only=True)
        book = zipfile.ZipFile(io.BytesIO(pkg)).read('xl/workbook.xml').decode('utf8')
        m = re.search(r'<oleSize ref="([A-Z]+\d+:[A-Z]+\d+)"', book)          # the cell range shown in the drawing
        act = re.search(r'activeTab="(\d+)"', book)
        ws = wb.worksheets[int(act.group(1)) if act else 0]
        rng = m.group(1) if m else None
        if not rng or rng in seen:
            continue
        seen.add(rng)
        rows = [[c.value for c in row] for row in ws[rng]]
        out.append({"frame": sheet.r(lu['x'], rd['y']) + sheet.r(rd['x'], lu['y']), "rows": rows, "range": rng})
    return out


def table_svg(t, sheet_h):
    """Draw one pasted Excel table into the sheet, laid out like the original (columns and wrapped rows)."""
    x0, y0, x1, y1 = t['frame']                 # sheet metres, y up
    rows = t['rows']
    ncol = len(rows[0])
    if ncol == 5:
        cw = [22, 240, 63, 64, 128]
    else:
        cw = [22, 220, 62, 91]
    sw = sum(cw)
    W, H = x1 - x0, y1 - y0
    X = [x0 + W * sum(cw[:i]) / sw for i in range(ncol + 1)]
    title = ncol == 4 and rows[0][1] is None
    fs = H / len(rows) * 0.5
    def lines(text, width):
        words, out, cur = str(text).split(), [], ''
        for w in words:
            nxt = (cur + ' ' + w).strip()
            if len(nxt) * fs * 0.56 > width * 0.94 and cur:
                out.append(cur)
                cur = w
            else:
                cur = nxt
        if cur:
            out.append(cur)
        return out or ['']
    # row heights: one line = 1, a wrapped row = its number of lines
    hts = []
    for i, row in enumerate(rows):
        if title and i == 0:
            hts.append(1.4)
            continue
        n = max(len(lines(v, X[j + 1] - X[j])) if v is not None else 1 for j, v in enumerate(row))
        hts.append(max(1, n))
    unit = H / sum(hts)
    svg = [f'<g font-size="{fs:.3f}" fill="#111" stroke="none" font-family="\'Noto Sans\',\'Helvetica Neue\',Arial,sans-serif">']
    lines_svg = []
    yt = sheet_h - y1                            # svg y of the table top
    for i, row in enumerate(rows):
        h = hts[i] * unit
        merged = (title and i == 0) or (row[0] is not None and all(v is None for v in row[2:]) and i > 1 and row[1] is not None and ncol == 5)
        if merged and title:
            svg.append(f'<text x="{(x0 + x1) / 2:.3f}" y="{yt + h * 0.62:.3f}" text-anchor="middle" font-weight="700">{esc(str(row[0]))}</text>')
        else:
            cells = [(j, j + 1) for j in range(ncol)]
            if merged:
                cells = [(0, 1), (1, ncol)]
            for (a, b) in cells:
                v = row[a]
                if v is None:
                    continue
                if isinstance(v, float):
                    v = f'{v:g}'
                wide = X[b] - X[a]
                ls = lines(v, wide)
                header = i == (1 if title else 0)
                anchor = 'start' if (a == 1 and not header and not merged) else 'middle'
                tx = X[a] + 0.4 if anchor == 'start' else (X[a] + X[b]) / 2
                for k, ln in enumerate(ls):
                    ty = yt + h / 2 + (k - (len(ls) - 1) / 2) * fs * 1.15 + fs * 0.35
                    svg.append(f'<text x="{tx:.3f}" y="{ty:.3f}" text-anchor="{anchor}"' + (' font-weight="700"' if header else '') + f'>{esc(ln)}</text>')
            for (a, b) in cells[1:]:
                lines_svg.append(f'M{X[a]:.3f},{yt:.3f}V{yt + h:.3f}')
        lines_svg.append(f'M{x0:.3f},{yt + h:.3f}H{x1:.3f}')
        yt += h
    lines_svg.append(f'M{x0:.3f},{sheet_h - y1:.3f}H{x1:.3f}V{sheet_h - y0:.3f}H{x0:.3f}Z')
    svg.append('</g>')
    return ''.join(svg) + f'<path d="{"".join(lines_svg)}" fill="none" stroke="#222" stroke-width="0.8" vector-effect="non-scaling-stroke"/>'


# ---------------------------------------------------------------------------------------------- geometry per sheet
def face(s):
    """CAT 6040 + CAT 785C digging and loading face passport (plan below, section A-A above)."""
    toe = chain([[56.0, 22.8], [56.0, 68.6]], s.pts('55BB'), [[40.7, 69.7], [40.7, 84.9]])
    crest = chain([[57.2, 22.8], [57.2, 69.8]], s.pts('55BA'), [[42.3, 71.7], [42.3, 84.9]])
    return {
        "plan": {"box": [3, 22.8, 62, 84.9], "frame": [7.9, 22.8, 57.2, 84.9]},
        "section": {"box": [4, 85, 62, 106.5], "floor": 92.82, "cut": 62.6},
        "bench": {"height": 10, "slopeDeg": 66, "lowerCrestX": 9.7, "bund": [11.2, 14.3], "bundTop": [12.2, 13.3], "bundHeight": 1.8,
                  "toe": toe, "crest": crest, "blasted": [[42.3, 71.0], [57.2, 69.8], [57.2, 84.9], [42.3, 84.9]]},
        "excavator": {"center": [46.21, 63.74], "swing": s.arc('55BC'), "digFace": s.arc('55BB')},
        "trucks": [                                  # positions 1-4 of the plan: centre and heading (degrees from +x, anticlockwise)
            {"n": 1, "c": [18.6, 37.25], "h": 90, "what": "waits"},
            {"n": 2, "c": [47.2, 40.05], "h": -56.5, "what": "turns"},
            {"n": 3, "c": [37.55, 62.25], "h": -90, "what": "is loaded"},
            {"n": 4, "c": [31.3, 32.4], "h": -97, "what": "leaves loaded"},
        ],
        "routes": {
            "turn": rev(s.pts('5648')),             # green arc, R = 16 m on the sheet: from position 1 round to position 2
            "reverse": chain(s.pts('5654'), s.pts('5652')),     # orange: backing into the loading place
            "out": chain(s.pts('564C'), s.pts('564E'), s.pts('5650')),   # green arrows: leaving loaded
        },
    }


def lanes(s):
    """Three-lane haul road: plan and cross-section A-A (1:200)."""
    return {
        "plan": {"box": [14, 16, 71, 83], "frame": [18.2, 18.6, 66.8, 80.7]},
        "section": {"box": [14, 86, 71, 110], "floor": 93.72, "cut": 43.4},
        "profile": chain(rev(s.pts('612E')), [[57.8, 94.6], [63.7, 107.3], [66.8, 107.3]]),
        "base": 88.8,
        "road": [26.3, 57.8],
        "lanes": [{"x": 32.6, "dir": 1}, {"x": 42.0, "dir": 1}, {"x": 51.5, "dir": -1}],
        "widths": {"lane": 6.1, "gap": 3.3, "total": 31.5},
    }


def grader(s):
    """Motor grader passes on a 40 m road (plan) and section A-A."""
    path = chain(rev(s.pts('52BD')), s.pts('52BC'), s.pts('52BE'), s.pts('52BF'), s.pts('52C0'), s.pts('52C1'), s.pts('52C2'), s.pts('52C3'))
    return {
        "plan": {"box": [50, 44, 168, 222], "frame": [53.6, 48.3, 164.8, 217.0]},
        "section": {"box": [50, 226, 168, 282], "floor": 246.8, "cut": 91.1},
        "profile": [[53.9, 265.5], [74.0, 265.4], [90.5, 245.5], [92.0, 246.8], [132.1, 246.8], [133.5, 245.5],
                    [135.5, 245.6], [141.3, 245.6], [152.2, 230.0], [164.4, 230.0]],
        "base": 226.0,
        "road": [92.0, 132.1],
        "path": path,
        "blade": 4.23,
    }


def sight(s):
    """Two road profiles over a crest: a short vertical curve hides a light vehicle, a long one lets the driver see it."""
    p1 = chain([[13.22, 143.02]], rev(s.pts('7091')), [[279.26, 143.02]])
    p2 = chain([[21.26, 85.06]], rev(s.pts('721D')), [[287.29, 85.06]])
    return {
        "profiles": [
            # eye: the truck driver's eye; target: the top of the light vehicle (the ends of the 140 m / 141 m dimension lines)
            {"pts": p1, "base": 143.02, "eye": [100.56, 157.01], "target": [241.84, 150.13], "sight": 140, "curve": 11.2, "radius": 54.6},
            {"pts": p2, "base": 85.06, "eye": [108.9, 99.03], "target": [250.45, 92.64], "sight": 141, "curve": 85, "radius": None},
        ],
        "section": {"box": [8, 80, 292, 170]},
        "gradeDeg": 6,
    }


def dump(s):
    """Dumping at the crest of the internal dump: plan with the safety bund, trucks, dozers and the turning paths."""
    crest_top = s.pts('A367')                         # inner edge of the bund along the top and the rounded corner
    return {
        "plan": {"box": [168, 70, 432, 304], "frame": [175.8, 83.7, 422.3, 298.4]},
        "section": {"box": [168, 300, 490, 360], "top": 350.3},
        "crest": chain([[175.8, 266.1], [231.8, 266.1]], crest_top, [[387.9, 166.8], [383.9, 161.6], [383.9, 83.7]]),
        "bund": {"inner": chain([[175.8, 261.3], [231.8, 261.3]], s.pts('A380'), [[383.1, 166.8], [379.1, 161.6], [379.1, 83.5]]),
                 "outer": chain([[175.8, 266.1], [231.8, 266.1]], crest_top, [[387.9, 166.8], [383.9, 161.6], [383.9, 83.7]])},
        "toe": chain(s.pts('A37A'), s.pts('A378'), [[418.3, 159.6], [418.3, 83.7]]),
        "height": 25.0,
        "slopeDeg": 36,
        "spots": [                                   # where trucks back up to the bund and tip (from the turning paths)
            {"turn": s.pts('A762'), "back": s.pts('A763'), "end": [239.5, 258.8], "dozer": [215.6, 238.6]},
            {"turn": s.pts('A76C'), "back": s.pts('A76D'), "end": [372.6, 159.5], "dozer": [343.5, 155.3]},
        ],
        "layers": [s.pts(h) for h in ('A8F2', 'A8F1', 'A8F0', 'A8EF', 'A8EE', 'A8ED')],
    }


def dragline(s):
    """CAT 8200 dragline on its pad: section A-A with the cut, the coal seam, the pad and the spoil (1:1000)."""
    return {
        "section": {"box": [30, 278, 272, 372], "floor": 283.1, "cut": 141},
        "plan": {"box": [30, 60, 290, 240]},
        "profile": [[30.0, 344.5], [90.5, 344.5], [105.4, 310.75], [108.3, 304.0], [125.2, 317.1], [149.7, 317.0],
                    [160.2, 308.9], [224.47, 355.59], [270.0, 355.59]],
        "coal": [[30.0, 283.1], [119.7, 283.1], [114.7, 294.5], [30.0, 294.5]],
        "nextCut": s.pts('7658'),
        "pad": s.pts('7638'),
        "dragline": {"center": [137.67, 317.02], "dig": [50.22, 344.53], "dump": [224.47, 355.59], "rDig": 87.45, "rDump": 86.81,
                     "padHeight": 33.92, "dumpHeight": 38.57, "spoilHeight": 72.5, "spoilDeg": 36, "wallDeg": 66, "cutWidth": 40},
    }


GEOMETRY = {"face": face, "lanes": lanes, "grader": grader, "sight": sight, "dump": dump, "dragline": dragline}


# ---------------------------------------------------------------------------------------------- main
def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    db = load(sys.argv[1])
    os.makedirs(os.path.join(ROOT, 'design', 'sheets'), exist_ok=True)
    out = {"schema": "open-pit-nfc/design@1",
           "note": "Generated by tools/build_design.py from op ashig.dwg. Metres from each sheet's lower-left corner, y up.",
           "source": os.path.basename(sys.argv[1]), "chapters": []}
    for spec in SHEETS:
        s = Sheet(db, spec)
        r = Renderer(db, spec['bbox'])
        r.k, r.dp = 0.001, 2
        # skip the stray miniature copy of the title block
        ents = [e for e in db['entities'] if not _in_tiny(e)]
        r.render(ents)
        svg = r.svg()
        W, H = (s.X1 - s.X0) / 1000, (s.Y1 - s.Y0) / 1000
        if spec['id'] == 'face':
            extra = ''.join(table_svg(t, H) for t in ole_tables(db, s))
            svg = svg.replace('</svg>', extra + '</svg>')
        path = os.path.join(ROOT, 'design', 'sheets', f"{spec['id']}.svg")
        open(path, 'w').write(svg)
        ch = {k: spec[k] for k in ('id', 'title', 'titleMn', 'scale', 'stop')}
        ch.update({"sheet": f"design/sheets/{spec['id']}.svg", "size": [round(W, 2), round(H, 2)]})
        ch.update(GEOMETRY[spec['id']](s))
        out['chapters'].append(ch)
        print(f"  {spec['id']:9s} {len(svg) / 1024:7.0f} KB  {path}")
    json.dump(out, open(os.path.join(ROOT, 'data', 'design.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print('  data/design.json', os.path.getsize(os.path.join(ROOT, 'data', 'design.json')) // 1024, 'KB')


def _in_tiny(e):
    for k in ('startPoint', 'center', 'insertionPoint', 'corner1', 'leftUpPoint'):
        q = e.get(k)
        if q:
            return TINY[0] <= q['x'] <= TINY[2] and TINY[1] <= q['y'] <= TINY[3]
    v = e.get('vertices')
    if v:
        return all(TINY[0] <= q['x'] <= TINY[2] and TINY[1] <= q['y'] <= TINY[3] for q in v)
    return False


if __name__ == '__main__':
    main()
