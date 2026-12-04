// Languages: English (default) and Mongolian. ?lang=mn or ?lang=en picks one and the choice is remembered.
// t('English text', { n: 3 }) returns the Mongolian from mn-ui.json when Mongolian is on; {n} is filled in.
// translateDom(root) translates the fixed text of a page (HTML snippets, text and labels) the same way.
// The stops' texts and calculations come from data/nodes.mn.json (tools/build_mn.py).
import MN from './mn-ui.json';

const KEY = 'opp-lang';

function detect() {
  try {
    const q = new URLSearchParams(location.search).get('lang');
    if (q === 'mn' || q === 'en') { localStorage.setItem(KEY, q); return q; }
    const s = localStorage.getItem(KEY);
    if (s === 'mn' || s === 'en') return s;
  } catch { /* storage blocked: English unless the address says otherwise */ }
  return 'en';
}

export const LANG = detect();
export const MNL = LANG === 'mn';
if (typeof document !== 'undefined') document.documentElement.lang = LANG;

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : s);

export function t(s, vars) {
  return fill(MNL && MN[s] != null ? MN[s] : s, vars);
}

// the data file for this language
export const dataUrl = (u) => (MNL && u === 'data/nodes.json' ? 'data/nodes.mn.json' : u);

// units shown next to numbers that the code writes itself
const UNITS = { 'm': 'м', 'm³': 'м³', 'm²': 'м²', 'km': 'км', 'km/h': 'км/цаг', 's': 'сек', 'min': 'мин', 'h': 'цаг',
  't': 'т', 'm³/h': 'м³/цаг', '₮/m³': '₮/м³', 'ha': 'га', '%': '%', '°': '°' };
export const unit = (u) => (MNL ? UNITS[u] ?? u : u);

const norm = (s) => s.replace(/\s+/g, ' ').trim();
// "10 m", "1,330 kW", "60–70°": a number with a unit and nothing else
const NUM_UNIT = /^([≈~]?[\d.,–×\s]+)\s?(m|m²|m³|km|km\/h|s|min|h|t|kW|m³\/h|ha)$/;
const UNIT_MN = { kW: 'кВт' };
const numUnit = (k) => { const m = k.match(NUM_UNIT); return m ? `${m[1].trim()} ${UNIT_MN[m[2]] || unit(m[2])}` : null; };
const ATTRS = ['aria-label', 'title', 'alt', 'placeholder', 'data-title'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'svg', 'CANVAS', 'TEXTAREA', 'CODE']);

// Replace whole elements whose HTML is in the dictionary, otherwise single text nodes and labels.
export function translateDom(root = document.body) {
  if (!MNL || !root) return;
  const visit = (el) => {
    for (const a of ATTRS) {
      const v = el.getAttribute?.(a);
      if (v && MN[norm(v)] != null) el.setAttribute(a, MN[norm(v)]);
    }
    if (SKIP.has(el.nodeName)) return;
    if (el !== root && el.children.length && el.innerHTML.length < 2000) {
      const h = MN[norm(el.innerHTML)];
      if (h != null) { el.innerHTML = h; return; }
    }
    for (const c of [...el.childNodes]) {
      if (c.nodeType === 3) {
        const k = norm(c.nodeValue);
        const v = k ? MN[k] ?? numUnit(k) : null;
        if (v != null) {
          const [, lead, , tail] = c.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/);
          c.nodeValue = lead + v + tail;
        }
      } else if (c.nodeType === 1) visit(c);
    }
  };
  visit(root);
}

export function translateHead() {
  if (!MNL) return;
  if (MN[document.title] != null) document.title = MN[document.title];
  document.querySelectorAll('meta[name="description"], meta[property^="og:"]').forEach((m) => {
    const v = m.getAttribute('content');
    if (v && MN[v] != null) m.setAttribute('content', MN[v]);
  });
}

// A small EN / МН switch; it reloads the page in the other language and keeps the place on the page.
export function langSwitch(beforeEl) {
  if (!beforeEl?.parentNode) return null;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'icon-btn lang-btn';
  b.textContent = MNL ? 'EN' : 'МН';
  b.lang = MNL ? 'en' : 'mn';
  b.title = MNL ? 'Read in English' : 'Монгол хэлээр унших';
  b.setAttribute('aria-label', b.title);
  b.addEventListener('click', () => {
    const next = MNL ? 'en' : 'mn';
    try { localStorage.setItem(KEY, next); } catch { /* the address carries it */ }
    const u = new URL(location.href);
    u.searchParams.set('lang', next);
    location.replace(u.toString());
  });
  beforeEl.parentNode.insertBefore(b, beforeEl);
  return b;
}
