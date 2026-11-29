// Open Pit Project · NFC web app. Entry point: loads data + model, wires pins, deep links and the details sheet.
import { Vector3 } from 'three';
import { Viewer } from './viewer.js';
import { World } from './world.js';
import { nodeHTML, stopCardsHTML, ICON } from './ui.js';
import { esc } from './format.js';
import { buildIndex, readTag, resolve, urlFor } from './router.js';

const $ = (id) => document.getElementById(id);
const desktop = window.matchMedia('(min-width: 900px)');
const narrow = window.matchMedia('(max-width: 599px)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const state = { review: new URLSearchParams(window.location.search).get('review') === '1', data: null, nodes: [], byId: new Map(), index: null, current: null, viewer: null, world: null, night: false, userNight: false, sheet: 'peek', peekPx: 300 };

// ---------------------------------------------------------------- loading
function setProgress(f, msg) {
  $('loaderBar').style.width = `${Math.round(8 + f * 92)}%`;
  if (msg) $('loaderMsg').textContent = msg;
}

async function fetchData() {
  const r = await fetch('data/nodes.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error(`data/nodes.json: HTTP ${r.status}`);
  return r.json();
}

async function fetchScene() {
  const r = await fetch('data/scene.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error(`data/scene.json: HTTP ${r.status}`);
  return r.json();
}

async function boot() {
  let viewer = null;
  const dataP = fetchData();
  const sceneP = fetchScene().catch((e) => { console.warn('machines and lights unavailable', e); return null; });
  try {
    const zonesP = dataP.then((d) => Object.keys(d.model.zones));
    viewer = new Viewer($('scene'), { zones: await zonesP });
  } catch (e) {
    console.warn('3D view unavailable', e);
  }
  if (viewer) {
    const sceneData = await sceneP;
    try {
      if (!sceneData) throw new Error('no scene data');
      state.world = new World(viewer, sceneData, { reduced: reducedMotion.matches, mobile: viewer.mobile });
      viewer.attachWorld(state.world);
      window.__viewer = viewer;             // handy for checking the scene from the browser console
    } catch (e) {
      console.warn('machines and lights unavailable', e);
      viewer.addBasicLights();
    }
  }
  const data = await dataP;
  state.data = data;
  state.nodes = data.nodes;
  state.nodes.forEach((n) => state.byId.set(n.id, n));
  state.index = buildIndex(state.nodes);

  if (viewer) {
    state.viewer = viewer;
    try {
      await viewer.load(data.model.file, (f) => setProgress(f * 0.95));
    } catch (e) {
      console.error(e);
      $('loaderMsg').textContent = 'The 3D model could not be loaded. The calculations still work below.';
      $('loader').classList.add('error');
    }
    makePins();
    viewer.on('tap', onModelTap);
    viewer.on('interact', hideHint);
    viewer.on('frame', updateCompass);
    viewer.on('resize', () => { layoutSheet(true); });
  } else {
    document.body.classList.add('no3d');
    $('loaderMsg').textContent = 'This browser cannot show 3D (WebGL). The calculations still work.';
  }

  wireUI();
  const tag = readTag();
  const id = resolve(state.index, tag?.raw) || 'overview';
  const fromNfc = !!tag && id !== 'overview';
  select('overview', { push: false, instant: true, quiet: true });
  if (tag && !resolve(state.index, tag.raw)) toast(`Unknown tag "${esc(tag.raw)}" · showing the whole mine`);
  setProgress(1);
  setTimeout(() => $('loader').classList.add('done'), 150);
  if (fromNfc) {
    setTimeout(() => {
      select(id, { push: false });
      const n = state.byId.get(id);
      toast(`${ICON.nfc}<span>${n.kind === 'nfc' ? `NFC tag ${n.nfc}` : esc(n.badge)} · <b>${esc(n.title)}</b></span>`);
    }, 450);
  } else if (viewer) {
    setTimeout(showHint, 600);
  }
  if (!viewer) setTimeout(() => toast('3D is not available in this browser. Here is a picture of the model; every calculation still works.'), 500);
  history.replaceState({ id }, '', urlFor(id, { review: state.review }));
}

// ---------------------------------------------------------------- pins
const SHORT = { 'dig-load': 'Digging & loading', dragline: 'Dragline', haulage: 'Haulage', dumping: 'Internal dump', 'coal-seams': 'Coal seams',
  'central-ramp': 'Central ramp', 'road-upkeep': 'Road upkeep', lighting: 'Lighting' };

function makePins() {
  const box = $('pins');
  box.innerHTML = '';
  const pins = [];
  for (const n of state.nodes) {
    if (!n.pin) continue;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `pin${n.kind === 'nfc' ? ' nfc' : ''}`;
    el.dataset.id = n.id;
    el.setAttribute('aria-label', `${n.kind === 'nfc' ? `NFC tag ${n.nfc}` : n.badge}: ${n.title}`);
    el.innerHTML = `<span class="dot"><b>${esc(n.pin.label)}</b></span><span class="label">${esc(n.pin.short || SHORT[n.id] || n.title)}</span>`;
    el.addEventListener('click', (e) => { e.stopPropagation(); select(n.id); });
    box.appendChild(el);
    pins.push({ id: n.id, el, pos: new Vector3().fromArray(n.pin.position) });
  }
  state.pins = pins;
  state.viewer.setPins(pins);
  refreshPinLabels();
}

function refreshPinLabels() {
  for (const p of state.pins || []) {
    const active = state.current && p.id === state.current.id;
    p.el.classList.toggle('active', !!active);
    p.el.classList.toggle('hide-label', narrow.matches && !active);
    p.priority = active ? 0 : state.byId.get(p.id).kind === 'nfc' ? 1 : 2;
    p.labelW = null;
  }
  state.viewer?.requestRender();
}

const ZONE_TO_NODE = { east_benches: 'dig-load', coal_seams: 'coal-seams', dragline_cut: 'dragline', spoil_rows: 'dragline', internal_dump: 'dumping',
  haul_roads: 'haulage', central_ramp: 'central-ramp', light_poles_north: 'lighting', light_poles_south: 'lighting',
  nfc_pad_1: 'dig-load', nfc_pad_2: 'dragline', nfc_pad_3: 'haulage', nfc_pad_4: 'dumping' };

function onModelTap(zone) {
  const id = ZONE_TO_NODE[zone];
  if (id && (!state.current || state.current.id !== id)) select(id);
}

// ---------------------------------------------------------------- selection
function select(id, { push = true, instant = false, quiet = false } = {}) {
  const n = state.byId.get(id) || state.byId.get('overview');
  state.current = n;
  const order = state.nodes.filter((x) => x.kind !== 'overview');
  const i = order.findIndex((x) => x.id === n.id);
  const prev = order[(i - 1 + order.length) % order.length] || order[order.length - 1];
  const next = order[(i + 1) % order.length] || order[0];
  const scroll = $('sheetScroll');
  scroll.innerHTML = nodeHTML(n, { prev, next, nodes: state.nodes, review: state.review });
  scroll.scrollTop = 0;
  document.title = n.kind === 'overview' ? 'Open Pit Project · 3D coal mine model' : `${n.title} · Open Pit Project`;
  if (push) history.pushState({ id: n.id }, '', urlFor(n.id, { review: state.review }));
  state.sheet = 'peek';
  layoutSheet(instant);
  if (state.viewer) {
    state.viewer.setFocus(n.meshes);
    state.viewer.flyTo(n.camera, { instant });
  }
  refreshPinLabels();
  if (!quiet) hideHint();
  if (state.world) {                       // the lighting stop is shown at night; other stops keep the visitor's choice
    const want = n.id === 'lighting' ? true : state.userNight;
    if (want !== state.night) setNight(want, { auto: true });
  }
}

function setNight(on, { auto = false } = {}) {
  state.night = on;
  if (!auto) state.userNight = on;
  state.world?.setNight(on);
  state.viewer?.requestRender();
  const b = $('nightBtn');
  b.setAttribute('aria-pressed', String(on));
  b.title = on ? 'Back to daylight' : 'Night: switch on the lights';
  b.setAttribute('aria-label', b.title);
}

// ---------------------------------------------------------------- sheet
function layoutSheet(instant = false) {
  const sheet = $('sheet');
  const v = state.viewer;
  if (desktop.matches) {
    if (v) v.slow = false;
    sheet.style.transform = '';
    sheet.classList.remove('collapsed');
    v?.setInsets({ right: sheet.offsetWidth + 28, bottom: 0 }, instant);
    return;
  }
  const H = sheet.offsetHeight;
  const peekZone = sheet.querySelector('.peek-zone');
  const peek = Math.round(Math.min(window.innerHeight * 0.56, Math.max(170, (peekZone ? peekZone.offsetHeight : 240) + 26 + 18)));
  state.peekPx = peek;
  const visible = state.sheet === 'full' ? H : state.sheet === 'mini' ? 86 : peek;
  if (v) v.slow = state.sheet === 'full';
  sheet.style.transform = `translateY(${H - visible}px)`;
  v?.setInsets({ right: 0, bottom: state.sheet === 'mini' ? 86 : peek }, instant);
}

function setSheet(s) { state.sheet = s; layoutSheet(); }

function bindSheetDrag() {
  const sheet = $('sheet');
  let start = null;
  const onDown = (e) => {
    if (desktop.matches || e.target.closest('button')) return;
    start = { y: e.clientY, t: performance.now(), base: new DOMMatrix(getComputedStyle(sheet).transform).m42, moved: false };
    sheet.classList.add('dragging');
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    if (!start) return;
    const dy = e.clientY - start.y;
    if (Math.abs(dy) > 4) start.moved = true;
    const H = sheet.offsetHeight;
    const y = Math.max(0, Math.min(H - 70, start.base + dy));
    sheet.style.transform = `translateY(${y}px)`;
  };
  const onUp = (e) => {
    if (!start) return;
    sheet.classList.remove('dragging');
    const dy = e.clientY - start.y, dt = Math.max(1, performance.now() - start.t), vel = dy / dt;
    const wasTap = !start.moved;
    start = null;
    if (wasTap) { setSheet(state.sheet === 'full' ? 'peek' : state.sheet === 'mini' ? 'peek' : 'full'); return; }
    const H = sheet.offsetHeight;
    const y = new DOMMatrix(getComputedStyle(sheet).transform).m42;
    const visible = H - y;
    const snaps = [{ s: 'mini', v: 86 }, { s: 'peek', v: state.peekPx }, { s: 'full', v: H }];
    let best;
    if (vel < -0.5) best = snaps.find((x) => x.v > visible + 10) || snaps[2];          // flicked up
    else if (vel > 0.5) best = [...snaps].reverse().find((x) => x.v < visible - 10) || snaps[0];  // flicked down
    else best = snaps.reduce((a, b) => (Math.abs(b.v - visible) < Math.abs(a.v - visible) ? b : a));
    setSheet(best.s);
  };
  for (const el of [$('sheetGrip'), sheet]) {
    el.addEventListener('pointerdown', (e) => {
      if (el === sheet) {
        const head = e.target.closest('.card-head');
        if (!head || state.sheet === 'full') return;
      }
      onDown(e);
    });
  }
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

// ---------------------------------------------------------------- UI wiring
function wireUI() {
  $('brand').addEventListener('click', () => select('overview'));
  $('stopsBtn').addEventListener('click', openStops);
  $('nightBtn').addEventListener('click', () => setNight(!state.night));
  if (!state.world) $('nightBtn').hidden = true;
  $('stopsClose').addEventListener('click', closeStops);
  $('stopsMenu').addEventListener('click', (e) => { if (e.target === $('stopsMenu')) closeStops(); });
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) { closeStops(); select(go.dataset.go); return; }
    const act = e.target.closest('[data-act]');
    if (!act) return;
    if (act.dataset.act === 'copy') copyLink();
    if (act.dataset.act === 'expand') { setSheet('full'); }
  });
  window.addEventListener('popstate', () => {
    const id = resolve(state.index, readTag()?.raw) || 'overview';
    select(id, { push: false });
  });
  window.addEventListener('hashchange', () => {
    const id = resolve(state.index, readTag()?.raw);
    if (id && id !== state.current?.id) select(id, { push: false });
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea')) return;
    if (e.key === 'Escape') { if (!$('stopsMenu').hidden) closeStops(); else select('overview'); }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      if (!state.current || state.current.kind === 'overview') return;
      const btn = document.querySelector(`.nav-row button${e.key === 'ArrowRight' ? '.next' : ':not(.next)'}`);
      if (btn) select(btn.dataset.go);
    }
  });
  desktop.addEventListener?.('change', () => layoutSheet(true));
  narrow.addEventListener?.('change', refreshPinLabels);
  window.addEventListener('resize', () => layoutSheet(true));
  bindSheetDrag();
}

function openStops() {
  const nfc = state.nodes.filter((n) => n.kind === 'nfc');
  const other = state.nodes.filter((n) => n.kind === 'stop');
  $('stopsList').innerHTML = `<p class="stops-sub">NFC tags on the rail</p>${stopCardsHTML(nfc)}<p class="stops-sub">More stops</p>${stopCardsHTML(other)}
    <p class="stops-sub">Whole mine</p><div class="stop-cards"><button class="stop-card" type="button" data-go="overview"><span class="n">⌂</span><span><b>Overview</b><small>Mine plan, annual volumes and total cost</small></span><span class="go">›</span></button></div>`;
  $('stopsMenu').hidden = false;
  $('stopsClose').focus();
}
function closeStops() { $('stopsMenu').hidden = true; }

async function copyLink() {
  const url = urlFor(state.current?.id || 'overview');
  try { await navigator.clipboard.writeText(url); toast(`Link copied · <b>${esc(url.replace(/^https?:\/\//, ''))}</b>`); }
  catch { prompt('Copy this link:', url); }
}

let toastTimer = 0;
function toast(html) {
  const t = $('toast');
  t.innerHTML = html;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

let hintTimer = 0;
function showHint() { const h = $('hint'); h.classList.remove('gone'); clearTimeout(hintTimer); hintTimer = setTimeout(hideHint, 4500); }
function hideHint() { $('hint').classList.add('gone'); }

function updateCompass() {
  const v = state.viewer; if (!v) return;
  const th = v.azimuth();
  const deg = (Math.atan2(-Math.cos(th), Math.sin(th)) * 180) / Math.PI;
  $('compass').style.setProperty('--a', `${deg.toFixed(1)}deg`);
}

boot().catch((e) => {
  console.error(e);
  $('loaderMsg').textContent = `Something went wrong: ${e.message}`;
  $('loader').classList.add('error');
});
