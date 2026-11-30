"""Render a region of a LibreDWG JSON dump (libredwg-web DwgDatabase) to SVG.

Handles LINE, LWPOLYLINE (bulges), POLYLINE2D, ARC, CIRCLE, ELLIPSE, SPLINE, SOLID, HATCH,
TEXT, MTEXT, INSERT (nested blocks) and DIMENSION (its anonymous block). Y is flipped so the
SVG reads like the paper drawing. Colours are AutoCAD ACI colours adjusted for a light background.
"""
import colorsys
import json
import math
import re
import sys

# ------------------------------------------------------------------ colours
def aci_rgb(i):
    base = {1: (255, 0, 0), 2: (255, 255, 0), 3: (0, 255, 0), 4: (0, 255, 255), 5: (0, 0, 255), 6: (255, 0, 255),
            7: (0, 0, 0), 8: (128, 128, 128), 9: (192, 192, 192)}
    if i in base:
        return base[i]
    if 250 <= i <= 255:
        g = [51, 91, 132, 173, 214, 255][i - 250]
        return (g, g, g)
    if 10 <= i <= 249:
        hue = ((i // 10) - 1) * 15 / 360
        v = [1.0, 1.0, 0.65, 0.65, 0.5, 0.5, 0.3, 0.3, 0.15, 0.15][i % 10]
        s = 1.0 if i % 2 == 0 else 0.5
        r, g, b = colorsys.hsv_to_rgb(hue, s, v)
        return (round(r * 255), round(g * 255), round(b * 255))
    return (0, 0, 0)


def ink(i):
    """ACI colour as ink on white paper: very light colours are darkened so they stay readable."""
    r, g, b = aci_rgb(i)
    lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    if lum > 0.72:
        k = 0.72 / lum
        r, g, b = r * k * 0.82, g * k * 0.82, b * k * 0.82
    return '#%02x%02x%02x' % (round(r), round(g), round(b))


# ------------------------------------------------------------------ geometry helpers
class M:
    """2D affine transform: x' = a x + c y + e, y' = b x + d y + f"""
    def __init__(self, a=1, b=0, c=0, d=1, e=0, f=0):
        self.a, self.b, self.c, self.d, self.e, self.f = a, b, c, d, e, f

    def __mul__(self, o):
        return M(self.a * o.a + self.c * o.b, self.b * o.a + self.d * o.b,
                 self.a * o.c + self.c * o.d, self.b * o.c + self.d * o.d,
                 self.a * o.e + self.c * o.f + self.e, self.b * o.e + self.d * o.f + self.f)

    def p(self, x, y):
        return (self.a * x + self.c * y + self.e, self.b * x + self.d * y + self.f)

    def det(self):
        return self.a * self.d - self.b * self.c

    def scale(self):
        return math.sqrt(abs(self.det()))

    def angle(self):
        return math.atan2(self.b, self.a)


def T(x, y):
    return M(1, 0, 0, 1, x, y)


def R(t):
    c, s = math.cos(t), math.sin(t)
    return M(c, s, -s, c, 0, 0)


def S(sx, sy):
    return M(sx, 0, 0, sy, 0, 0)


def arc_pts(cx, cy, r, a0, a1, ccw=True, seg=None):
    if ccw:
        while a1 <= a0:
            a1 += 2 * math.pi
    else:
        while a1 >= a0:
            a1 -= 2 * math.pi
    sweep = abs(a1 - a0)
    n = seg or max(6, int(sweep / (math.pi / 36)) + 1)
    return [(cx + r * math.cos(a0 + (a1 - a0) * k / n), cy + r * math.sin(a0 + (a1 - a0) * k / n)) for k in range(n + 1)]


def bulge_pts(p0, p1, b):
    """Points of a polyline segment with bulge b (tan of a quarter of the included angle; b > 0 turns left)."""
    if abs(b) < 1e-9:
        return [p1]
    (x0, y0), (x1, y1) = p0, p1
    chord = math.hypot(x1 - x0, y1 - y0)
    if chord < 1e-12:
        return [p1]
    nx, ny = -(y1 - y0) / chord, (x1 - x0) / chord     # left normal of the chord
    k = (chord / 2) * (1 - b * b) / (2 * b)
    cx, cy = (x0 + x1) / 2 + nx * k, (y0 + y1) / 2 + ny * k
    r = math.hypot(x0 - cx, y0 - cy)
    a0, a1 = math.atan2(y0 - cy, x0 - cx), math.atan2(y1 - cy, x1 - cx)
    return arc_pts(cx, cy, r, a0, a1, ccw=b > 0)[1:]


def bspline(ctrl, knots, deg, weights=None, n=None):
    if len(ctrl) < 2:
        return ctrl
    if not knots or len(knots) != len(ctrl) + deg + 1:
        return ctrl
    w = weights if weights and len(weights) == len(ctrl) else [1.0] * len(ctrl)
    lo, hi = knots[deg], knots[len(ctrl)]
    n = n or min(400, max(16, len(ctrl) * 8))
    out = []
    for k in range(n + 1):
        t = lo + (hi - lo) * k / n
        if t >= hi:
            t = hi - 1e-12
        s = deg
        while s < len(ctrl) - 1 and knots[s + 1] <= t:
            s += 1
        d = [(ctrl[j][0] * w[j], ctrl[j][1] * w[j], w[j]) for j in range(s - deg, s + 1)]
        for r in range(1, deg + 1):
            for j in range(deg, r - 1, -1):
                i = j + s - deg
                den = knots[i + deg - r + 1] - knots[i]
                a = 0 if den == 0 else (t - knots[i]) / den
                d[j] = tuple((1 - a) * d[j - 1][q] + a * d[j][q] for q in range(3))
        x, y, ww = d[deg]
        out.append((x / ww, y / ww))
    return out


def catmull(pts, n=8):
    if len(pts) < 3:
        return pts
    out = [pts[0]]
    P = [pts[0]] + pts + [pts[-1]]
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for k in range(1, n + 1):
            t = k / n
            t2, t3 = t * t, t * t * t
            out.append(tuple(0.5 * ((2 * p1[q]) + (-p0[q] + p2[q]) * t + (2 * p0[q] - 5 * p1[q] + 4 * p2[q] - p3[q]) * t2
                                    + (-p0[q] + 3 * p1[q] - 3 * p2[q] + p3[q]) * t3) for q in range(2)))
    return out


# ------------------------------------------------------------------ text
def mtext_lines(t):
    t = re.sub(r'\\U\+([0-9A-Fa-f]{4})', lambda m: chr(int(m.group(1), 16)), t)
    t = re.sub(r'\\p[^;\\]*;', '', t)                       # paragraph settings, e.g. \pxqc; (not the \P line break)
    t = re.sub(r'\\S([^;^#/]*)[\^#/]([^;]*);', lambda m: m.group(1) + '/' + m.group(2), t)
    t = re.sub(r'\\[fFhHwWcCqQaAtT][^;]*;', '', t)
    t = re.sub(r'\\[LlOoKk]', '', t)
    t = t.replace('\\~', '\u00a0').replace('{', '').replace('}', '').replace('\\\\', '\\')
    t = t.replace('%%c', 'Ø').replace('%%d', '°').replace('%%p', '±').replace('%%C', 'Ø').replace('%%D', '°').replace('%%P', '±')
    return [x.strip() for x in re.split(r'\\[Pp]|\n', t)]


def plain(t):
    return mtext_lines(t)[0] if t else ''


def esc(s):
    return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


# ------------------------------------------------------------------ renderer
class Renderer:
    def __init__(self, db, bbox, *, skip_layers=('Defpoints',), dash_unit=None):
        self.db = db
        self.blocks = {b['name']: b for b in db['tables']['BLOCK_RECORD']['entries']}
        self.layers = {l['name']: l for l in db['tables']['LAYER']['entries']}
        self.x0, self.y0, self.x1, self.y1 = bbox
        self.skip = set(skip_layers)
        self.out = []          # (layer, svg)
        self.dash = dash_unit or (self.x1 - self.x0) / 220
        self.texts = []        # plain text found, for indexing
        self.k = 1.0           # output units per drawing unit (0.001: metres)
        self.dp = 1            # decimals in the output

    def P(self, m, x, y):
        X, Y = m.p(x, y)
        return ((X - self.x0) * self.k, (self.y1 - Y) * self.k)

    def visible_layer(self, name):
        if name in self.skip:
            return False
        L = self.layers.get(name)
        if not L:
            return True
        if L.get('off') or L.get('frozen') or (L.get('colorIndex') or 7) < 0:
            return False
        return True

    def color(self, e, block_color):
        ci = e.get('colorIndex', 256)
        if ci == 256:
            L = self.layers.get(e.get('layer'))
            ci = abs(L.get('colorIndex') or 7) if L else 7
            if ci == 256:
                ci = block_color or 7
        elif ci == 0:
            ci = block_color or 7
        return ink(ci), ci

    def dashes(self, e):
        lt = (e.get('lineType') or '').upper()
        if not lt or lt in ('BYLAYER', ''):
            L = self.layers.get(e.get('layer'))
            lt = (L.get('lineType') or '').upper() if L else ''
        if 'DASH' in lt or 'HIDDEN' in lt or 'ISO02' in lt or 'ISO03' in lt:
            return '7 4'                      # screen pixels (the strokes do not scale with zoom)
        if 'CENTER' in lt or 'ISO04' in lt or 'DOT' in lt:
            return '12 3 2 3'
        return None

    def path(self, pts, closed=False):
        if len(pts) < 2:
            return ''
        f = self.dp
        q = []
        for x, y in pts:
            t = (round(x, f), round(y, f))
            if not q or t != q[-1]:
                q.append(t)
        if len(q) < 2:
            return ''
        fmt = lambda v: (f'{v:.{f}f}'.rstrip('0').rstrip('.') if f else str(int(v))) or '0'
        s = 'M' + fmt(q[0][0]) + ',' + fmt(q[0][1]) + 'L' + ' '.join(fmt(x) + ',' + fmt(y) for x, y in q[1:])
        return s + ('Z' if closed else '')

    def emit(self, e, kind, body, col, block_color_used=False):
        self.out.append((e.get('layer', '0'), kind, col, body))

    def stroke(self, e, m, pts, col, closed=False):
        P = [self.P(m, x, y) for x, y in pts]
        d = self.path(P, closed)
        if not d:
            return
        da = self.dashes(e)
        self.out.append((e.get('layer', '0'), 'stroke', (col, da), d))

    def fill(self, e, m, loops, col, opacity=1.0):
        d = ''.join(self.path([self.P(m, x, y) for x, y in lp], True) for lp in loops if len(lp) >= 3)
        if d:
            self.out.append((e.get('layer', '0'), 'fill', (col, opacity), d))

    def text(self, e, m, x, y, h, rot, s, col, anchor='start', base='alphabetic', wfac=1.0):
        if not s.strip() or h <= 0:
            return
        X, Y = self.P(m, x, y)
        H = h * m.scale() / 0.72 * self.k
        ang = -(rot + m.angle()) * 180 / math.pi
        tr = f'translate({X:.2f},{Y:.2f})' + (f' rotate({ang:.2f})' if abs(ang) > 0.01 else '') + (f' scale({wfac:.3f},1)' if abs(wfac - 1) > 0.01 else '')
        self.out.append((e.get('layer', '0'), 'text', col, f'<text transform="{tr}" font-size="{H:.3g}" text-anchor="{anchor}" dominant-baseline="{base}" fill="{col}">{esc(s)}</text>'))
        self.texts.append(s)

    # ---------------------------------------------------------- entities
    def render(self, ents, m=M(), block_color=None, depth=0, clip=True):
        for e in ents:
            try:
                self.one(e, m, block_color, depth, clip)
            except Exception as ex:  # keep going: one odd entity must not lose the sheet
                print('skip', e.get('type'), e.get('handle'), ex, file=sys.stderr)

    def inside(self, m, x, y, pad=0):
        X, Y = m.p(x, y)
        return self.x0 - pad <= X <= self.x1 + pad and self.y0 - pad <= Y <= self.y1 + pad

    def one(self, e, m, block_color, depth, clip):
        t = e['type']
        if not e.get('isVisible', True):
            return
        lay = e.get('layer', '0')
        if not self.visible_layer(lay):
            return
        col, ci = self.color(e, block_color)
        mirror = (e.get('extrusionDirection') or {}).get('z', 1) < 0
        mm = m * S(-1, 1) if mirror else m
        if t == 'LINE':
            a, b = e['startPoint'], e['endPoint']
            if clip and depth == 0 and not (self.inside(m, a['x'], a['y']) or self.inside(m, b['x'], b['y'])):
                return
            self.stroke(e, m, [(a['x'], a['y']), (b['x'], b['y'])], col)
        elif t == 'LWPOLYLINE':
            v = e['vertices']
            if not v:
                return
            if clip and depth == 0 and not any(self.inside(m, p['x'], p['y']) for p in v):
                return
            closed = bool(e.get('flag', 0) & 512) or bool(e.get('flag', 0) & 1)
            pts = [(v[0]['x'], v[0]['y'])]
            n = len(v)
            for i in range(n - 1 + (1 if closed else 0)):
                p0, p1 = v[i], v[(i + 1) % n]
                pts += bulge_pts((p0['x'], p0['y']), (p1['x'], p1['y']), p0.get('bulge', 0) or 0)
            w = e.get('constantWidth') or 0
            if w > 0 and w * mm.scale() > (self.x1 - self.x0) / 400:
                self.out.append((lay, 'wide', (col, w * mm.scale() * self.k), self.path([self.P(mm, x, y) for x, y in pts], closed)))
            else:
                self.stroke(e, mm, pts, col, closed)
        elif t == 'POLYLINE2D':
            v = [p for p in e['vertices'] if not (p.get('flag', 0) & 16)]
            if len(v) < 2:
                return
            closed = bool(e.get('flag', 0) & 1)
            pts = [(v[0]['x'], v[0]['y'])]
            for i in range(len(v) - 1 + (1 if closed else 0)):
                p0, p1 = v[i], v[(i + 1) % len(v)]
                pts += bulge_pts((p0['x'], p0['y']), (p1['x'], p1['y']), p0.get('bulge', 0) or 0)
            self.stroke(e, mm, pts, col, closed)
        elif t in ('ARC', 'CIRCLE'):
            c = e['center']
            if clip and depth == 0 and not self.inside(mm, c['x'], c['y'], e['radius']):
                return
            if t == 'CIRCLE':
                pts = arc_pts(c['x'], c['y'], e['radius'], 0, 2 * math.pi - 1e-9)
                self.stroke(e, mm, pts, col, True)
            else:
                pts = arc_pts(c['x'], c['y'], e['radius'], e['startAngle'], e['endAngle'])
                self.stroke(e, mm, pts, col)
        elif t == 'ELLIPSE':
            c, ma, ratio = e['center'], e['majorAxisEndPoint'], e['axisRatio']
            a = math.hypot(ma['x'], ma['y'])
            if clip and depth == 0 and not self.inside(mm, c['x'], c['y'], a):
                return
            rot = math.atan2(ma['y'], ma['x'])
            t0, t1 = e['startAngle'], e['endAngle']
            while t1 <= t0:
                t1 += 2 * math.pi
            n = max(12, int((t1 - t0) / (math.pi / 36)))
            pts = []
            for k in range(n + 1):
                tt = t0 + (t1 - t0) * k / n
                x, y = a * math.cos(tt), a * ratio * math.sin(tt)
                pts.append((c['x'] + x * math.cos(rot) - y * math.sin(rot), c['y'] + x * math.sin(rot) + y * math.cos(rot)))
            self.stroke(e, mm, pts, col, abs((t1 - t0) - 2 * math.pi) < 1e-6)
        elif t == 'SPLINE':
            cp = [(p['x'], p['y']) for p in e.get('controlPoints') or []]
            fp = [(p['x'], p['y']) for p in e.get('fitPoints') or []]
            ref = cp or fp
            if not ref:
                return
            if clip and depth == 0 and not any(self.inside(m, x, y) for x, y in ref):
                return
            if cp:
                ws = [p.get('weight', 1) for p in e.get('controlPoints')] if 'weight' in (e['controlPoints'][0] or {}) else e.get('weights')
                pts = bspline(cp, e.get('knots') or [], e.get('degree', 3), ws)
            else:
                pts = catmull(fp)
            self.stroke(e, m, pts, col, bool(e.get('flag', 0) & 1))
        elif t == 'SOLID':
            cs = [e['corner1'], e['corner2'], e['corner4'], e['corner3']] if e.get('corner4') else [e['corner1'], e['corner2'], e['corner3']]
            pts = [(p['x'], p['y']) for p in cs]
            if clip and depth == 0 and not any(self.inside(m, x, y) for x, y in pts):
                return
            self.fill(e, mm, [pts], col)
        elif t == 'HATCH':
            loops = []
            for bp in e.get('boundaryPaths') or []:
                lp = []
                if 'vertices' in bp:
                    v = bp['vertices']
                    if not v:
                        continue
                    lp = [(v[0]['x'], v[0]['y'])]
                    for i in range(len(v)):
                        p0, p1 = v[i], v[(i + 1) % len(v)]
                        lp += bulge_pts((p0['x'], p0['y']), (p1['x'], p1['y']), p0.get('bulge', 0) or 0)
                else:
                    for ed in bp.get('edges') or []:
                        et = ed.get('type')
                        if et == 1:
                            lp += [(ed['start']['x'], ed['start']['y']), (ed['end']['x'], ed['end']['y'])]
                        elif et == 2:
                            c = ed['center']
                            lp += arc_pts(c['x'], c['y'], ed['radius'], ed['startAngle'], ed['endAngle'], ccw=bool(ed.get('isCCW', 1)))
                        elif et == 3:
                            c, ma, ratio = ed['center'], ed['end'], ed.get('lengthOfMinorAxis', 1)
                            a = math.hypot(ma['x'], ma['y'])
                            rot = math.atan2(ma['y'], ma['x'])
                            ts = arc_pts(0, 0, 1, ed['startAngle'], ed['endAngle'], ccw=bool(ed.get('isCCW', 1)))
                            for (cx_, sy_) in ts:
                                x, y = a * cx_, a * ratio * sy_
                                lp.append((c['x'] + x * math.cos(rot) - y * math.sin(rot), c['y'] + x * math.sin(rot) + y * math.cos(rot)))
                        elif et == 4:
                            cp = [(p['x'], p['y']) for p in ed.get('controlPoints') or []]
                            lp += bspline(cp, ed.get('knots') or [], ed.get('degree', 3)) if cp else [(p['x'], p['y']) for p in ed.get('fitDatum') or []]
                if len(lp) >= 3:
                    loops.append(lp)
            if not loops:
                return
            if clip and depth == 0 and not any(self.inside(m, x, y) for lp in loops for x, y in lp[:50]):
                return
            solid = e.get('solidFill') == 1 or (e.get('patternName') or '').upper().startswith('SOLID')
            self.fill(e, mm, loops, col, 1.0 if solid else 0.16)
        elif t == 'TEXT':
            al = (e.get('halign') or 0, e.get('valign') or 0)
            p = e['endPoint'] if al != (0, 0) and e.get('endPoint') else e['startPoint']
            if clip and depth == 0 and not self.inside(m, p['x'], p['y']):
                return
            anchor = {0: 'start', 1: 'middle', 2: 'end', 3: 'middle', 4: 'middle', 5: 'middle'}.get(al[0], 'start')
            base = {0: 'alphabetic', 1: 'alphabetic', 2: 'central', 3: 'hanging'}.get(al[1], 'alphabetic')
            if al[0] == 4:
                base = 'central'
            self.text(e, mm, p['x'], p['y'], e.get('textHeight', 0), e.get('rotation', 0) or 0, plain(e.get('text', '')), col, anchor, base, e.get('xScale', 1) or 1)
        elif t == 'MTEXT':
            p = e['insertionPoint']
            if clip and depth == 0 and not self.inside(m, p['x'], p['y']):
                return
            lines = mtext_lines(e.get('text', ''))
            h = e.get('textHeight', 0)
            hm = re.search(r'\\H([0-9.]+)(x?);', e.get('text', ''))
            if hm:
                h = h * float(hm.group(1)) if hm.group(2) == 'x' else float(hm.group(1))
            ap = e.get('attachmentPoint', 1) or 1
            anchor = ['start', 'middle', 'end'][(ap - 1) % 3]
            row = (ap - 1) // 3
            gap = h * 1.65 * (e.get('lineSpacing') or 1)
            n = len(lines)
            d = e.get('direction') or {}
            rot = math.atan2(d.get('y', 0), d.get('x', 1)) if d else (e.get('rotation') or 0)
            for i, ln in enumerate(lines):
                if row == 0:
                    off = -h - i * gap
                elif row == 1:
                    off = -h / 2 + ((n - 1) / 2 - i) * gap
                else:
                    off = (n - 1 - i) * gap
                ox, oy = -math.sin(rot) * off, math.cos(rot) * off
                self.text(e, mm, p['x'] - ox * 0 + ox, p['y'] + oy, h, rot, ln, col, anchor, 'alphabetic')
        elif t == 'INSERT':
            blk = self.blocks.get(e['name'])
            if not blk or depth > 8:
                return
            ip = e['insertionPoint']
            if clip and depth == 0 and not self.inside(m, ip['x'], ip['y'], max(self.x1 - self.x0, self.y1 - self.y0) * 0.3):
                return
            bp = blk.get('basePoint') or {'x': 0, 'y': 0}
            sx, sy = e.get('xScale', 1) or 1, e.get('yScale', 1) or 1
            cols, rows = max(1, e.get('columnCount') or 1), max(1, e.get('rowCount') or 1)
            for ci_ in range(cols):
                for ri in range(rows):
                    off = T(ci_ * (e.get('columnSpacing') or 0), ri * (e.get('rowSpacing') or 0))
                    bm = mm * T(ip['x'], ip['y']) * R(e.get('rotation', 0) or 0) * off * S(sx, sy) * T(-bp['x'], -bp['y'])
                    self.render(blk.get('entities') or [], bm, ci if e.get('colorIndex', 256) != 0 else block_color, depth + 1, False)
        elif t == 'DIMENSION':
            blk = self.blocks.get(e.get('name') or '')
            tp = e.get('textPoint') or e.get('definitionPoint')
            if clip and depth == 0 and tp and not self.inside(m, tp['x'], tp['y']):
                return
            if blk:
                self.render(blk.get('entities') or [], mm, ci, depth + 1, False)
            elif tp:
                self.text(e, mm, tp['x'], tp['y'], (self.y1 - self.y0) / 120, 0, f"{e.get('measurement', 0):.2f}", col, 'middle')

    # ---------------------------------------------------------- output
    def svg(self, *, width_px=None, background='#ffffff', font="'Noto Sans','Helvetica Neue',Arial,sans-serif"):
        W, H = (self.x1 - self.x0) * self.k, (self.y1 - self.y0) * self.k
        strokes, fills, texts, wides = {}, [], [], []
        for lay, kind, style, body in self.out:
            if kind == 'stroke':
                strokes.setdefault(style, []).append(body)
            elif kind == 'fill':
                fills.append((style, body))
            elif kind == 'wide':
                wides.append((style, body))
            else:
                texts.append(body)
        parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:.2f} {H:.2f}"' + (f' width="{width_px}" height="{round(width_px * H / W)}"' if width_px else '') + '>',
                 f'<rect width="{W:.2f}" height="{H:.2f}" fill="{background}"/>']
        for (col, op), body in fills:
            parts.append(f'<path d="{body}" fill="{col}" fill-rule="evenodd"' + (f' fill-opacity="{op}"' if op < 1 else '') + '/>')
        parts.append('<g fill="none" stroke-linecap="round" stroke-linejoin="round">')
        for (col, w), body in wides:
            parts.append(f'<path d="{body}" stroke="{col}" stroke-width="{w:.3g}"/>')
        for (col, da), bodies in strokes.items():
            parts.append(f'<path d="{"".join(bodies)}" stroke="{col}" stroke-width="1.1" vector-effect="non-scaling-stroke"' + (f' stroke-dasharray="{da}"' if da else '') + '/>')
        parts.append('</g>')
        parts.append(f'<g font-family="{font}">' + ''.join(texts) + '</g>')
        parts.append('</svg>')
        return '\n'.join(parts)


if __name__ == '__main__':
    src, x0, y0, x1, y1, outp = sys.argv[1], *map(float, sys.argv[2:6]), sys.argv[6]
    db = json.load(open(src))
    r = Renderer(db, (x0, y0, x1, y1))
    r.render(db['entities'])
    open(outp, 'w').write(r.svg())
    print(outp, len(r.out), 'items')
