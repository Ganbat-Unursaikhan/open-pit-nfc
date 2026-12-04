#!/usr/bin/env python3
"""Write data/nodes.mn.json, the Mongolian copy of data/nodes.json.

    python3 tools/build_mn.py            # after tools/build_data.py

The translations live in tools/mn/*.json as {"English text": "Монгол текст"}. Terms follow the team's workbook
(dahij zasav alf.xlsx), the schematic sheets (op ashig.dwg) and Mongolia's open-pit safety rules (догол, овоолго,
хамгаалалтын далан ...). An entry keyed "field|English" wins for that field only (e.g. "title|Dragline stripping").
Units are converted by UNITS below. The review notes (shown only with &review=1) stay in English.
Any shown text without a translation is listed at the end and stays in English on the site.
"""
import glob
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# fields that are codes, numbers or formulas, never words to translate
SKIP = {'id', 'kind', 'sheet', 'cell', 'src', 'meshes', 'aliases', 'generated', 'schema',
        'padText', 'position', 'camera', 'label_id'}
# whole subtrees left as they are
KEEP = {'review', 'project', 'model', 'stats', 'settings'}
# fields whose text is numbers with units
UNIT_FIELDS = {'unit', 'steps', 'display', 'value'}

UNITS = [  # longest first; applied only right after a number, a bracket or at the start of a unit field
    ('kWh per hour', 'кВт·цаг/цаг'), ('per hour', 'цагт'),
    ('m³/shift', 'м³/ээлж'), ('m²/shift', 'м²/ээлж'), ('m/shift', 'м/ээлж'), ('₮/shift', '₮/ээлж'),
    ('m³/day', 'м³/хоног'), ('m³/yr', 'м³/жил'), ('t/yr', 'т/жил'), ('₮/yr', '₮/жил'),
    ('m³/h', 'м³/цаг'), ('m²/h', 'м²/цаг'), ('₮/h', '₮/цаг'), ('t/h', 'т/цаг'), ('km/h', 'км/цаг'), ('L/h', 'л/цаг'),
    ('₮/kWh', '₮/кВт·цаг'), ('₮/L', '₮/л'), ('₮/m³', '₮/м³'), ('₮/m²', '₮/м²'), ('₮/t', '₮/т'),
    ('m³/t', 'м³/т'), ('t/m³', 'т/м³'), ('/m³', '/м³'),
    ('Mm³', 'сая м³'), ('Mt', 'сая т'), ('MPa', 'МПа'), ('trucks', 'автосамосвал'), ('days', 'хоног'),
    ('bn', 'тэрбум'), ('min', 'мин'), ('rad', 'рад'), ('ha', 'га'), ('yr', 'жил'),
    ('m³', 'м³'), ('m²', 'м²'), ('km', 'км'), ('mm', 'мм'), ('m', 'м'), ('s', 'сек'), ('h', 'цаг'), ('t', 'т'),
]
_alt = '|'.join(re.escape(a) for a, _ in UNITS)
UNIT_RE = re.compile(r'(?:(?<=[\d)%] )|(?<=\d)|^)(' + _alt + r')(?![A-Za-z_³²])')
UNIT_MAP = dict(UNITS)


def units(s):
    return UNIT_RE.sub(lambda m: UNIT_MAP[m.group(1)], s)


def main():
    src = os.path.join(ROOT, 'data', 'nodes.json')
    out = os.path.join(ROOT, 'data', 'nodes.mn.json')
    tr = {}
    for f in sorted(glob.glob(os.path.join(HERE, 'mn', '*.json'))):
        tr.update(json.load(open(f, encoding='utf-8')))
    data = json.load(open(src, encoding='utf-8'))
    missing = {}

    def text(s, key):
        if f'{key}|{s}' in tr:
            return tr[f'{key}|{s}']
        if s in tr:
            return tr[s]
        if key in UNIT_FIELDS or key in ('rows', 'sub'):
            u = units(s)
            if not re.search(r'[A-Za-z]{3,}', re.sub(r'CAT \w+|US\$|σ\w*|sin|cos|tan|cot|[A-Za-z]+_\w+|\b[A-Z]\b', '', u)):
                return u
        if re.search(r'[A-Za-z]{2}', s):
            missing.setdefault(s, key)
        return s

    def walk(o, key=None, conv=True):
        if isinstance(o, dict):
            return {k: (v if k in SKIP or k in KEEP else walk(v, k, conv and k != 'whatIf')) for k, v in o.items()}
        if isinstance(o, list):
            return [walk(v, key, conv) for v in o]
        if isinstance(o, str):
            if key in UNIT_FIELDS and not conv:
                return o
            if key in ('formula', 'sym'):                     # symbols stay, except the few written as words
                return tr.get(f'{key}|{o}', o)
            if key in ('steps', 'unit'):
                return units(o)
            r = text(o, key)
            if key in ('display', 'value', 'rows'):
                r = re.sub(r'₮(\d[\d,.]*(?: тэрбум)?)', r'\1 ₮', r)   # Mongolian puts ₮ after the number
            return r
        return o

    mn = {k: (walk(v, k) if k == 'nodes' else v) for k, v in data.items()}
    mn['lang'] = 'mn'
    # the app finds key figures by their English label (machine cards), so each keeps it as "key"
    for en, m in zip(data['nodes'], mn['nodes']):
        for a, b in zip(en.get('keyFigures', []), m.get('keyFigures', [])):
            b['key'] = a['label']
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(mn, f, ensure_ascii=False, indent=1)
    print(f'wrote {out}: {len(tr)} translations, {len(missing)} shown texts still in English')
    for s, k in sorted(missing.items(), key=lambda x: x[1]):
        print(f'  [{k}] {s}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
