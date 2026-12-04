// Open Pit Project · NFC web app. Entry point: loads data + model, wires pins, deep links and the details sheet.
import { Vector3 } from 'three';
import { Viewer } from './viewer.js';
import { World } from './world.js';
import { nodeHTML, stopCardsHTML, ICON } from './ui.js';
import { esc } from './format.js';
import { buildIndex, readTag, resolve, urlFor } from './router.js';
import { t, MNL, dataUrl, translateDom, translateHead, langSwitch } from './i18n.js';

const $ = (id) => document.getElementById(id);
const desktop = window.matchMedia('(min-width: 900px)');
const narrow = window.matchMedia('(max-width: 599px)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const state = { review: new URLSearchParams(window.location.search).get('review') === '1', data: null, nodes: [], byId: new Map(), index: null, current: null,
  viewer: null, world: null, sheet: 'peek', peekPx: 300, sheetBack: 'peek',
  machine: null, following: false, playBack: false, userHour: 10.5, stopNight: false, framed: false };

// ---------------------------------------------------------------- loading
function setProgress(f, msg) {
  $('loaderBar').style.width = `${Math.round(8 + f * 92)}%`;
  if (msg) $('loaderMsg').textContent = msg;
}

async function fetchData() {
  const u = dataUrl('data/nodes.json');
  const r = await fetch(u, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
  return r.json();
}

async function fetchScene() {
  const r = await fetch('data/scene.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error(`data/scene.json: HTTP ${r.status}`);
  return r.json();
}

async function boot() {
  translateHead();
  translateDom(document.body);
  langSwitch(document.querySelector('.top-actions .compass'));
  let viewer = null;
  const dataP = fetchData();
  const sceneP = fetchScene().catch((e) => { console.warn('machines and lights unavailable', e); return null; });
  try {
    const zonesP = dataP.then((d) => Object.keys(d.model.zones));
    viewer = new Viewer($('scene'), { zones: await zonesP });
  } catch (e) {
    console.warn('3D view unavailable', e);
  }
  const data = await dataP;
  if (viewer) {
    const sceneData = await sceneP;
    try {
      if (!sceneData) throw new Error('no scene data');
      const haul = data.nodes.find((n) => n.id === 'haulage')?.whatIf || null;   // truck timing comes from the workbook
      state.world = new World(viewer, sceneData, { reduced: reducedMotion.matches, mobile: viewer.mobile, haul });
      viewer.attachWorld(state.world);
      window.__viewer = viewer;             // handy for checking the scene from the browser console
    } catch (e) {
      console.warn('machines and lights unavailable', e);
      viewer.addBasicLights();
    }
  }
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
      $('loaderMsg').textContent = t('The 3D model could not be loaded. The calculations still work below.');
      $('loader').classList.add('error');
    }
    makePins();
    viewer.on('tap', onModelTap);
    viewer.on('machine', openMachine);
    viewer.on('interact', () => { hideHint(); state.framed = false; });
    viewer.on('frame', onFrame);
    viewer.on('resize', () => { layoutSheet(true); });
  } else {
    document.body.classList.add('no3d');
    $('loaderMsg').textContent = t('This browser cannot show 3D (WebGL). The calculations still work.');
  }

  wireUI();
  const tag = readTag();
  if (tag && /^(design|drawings?|op-?ashig|schem(e|es|atics?)|sxem)$/i.test(tag.raw)) { location.replace(`design.html${location.hash}`); return; }
  const id = resolve(state.index, tag?.raw) || 'overview';
  // an NFC tag's own link opens its tag page (index.html usually sends it there before this script loads)
  if (state.byId.get(id)?.kind === 'nfc' && !new URLSearchParams(location.search).get('all')) {
    const q = new URLSearchParams({ tag: id });
    if (state.review) q.set('review', '1');
    location.replace(`tag.html?${q}`);
    return;
  }
  const fromNfc = !!tag && id !== 'overview';
  select('overview', { push: false, instant: true, quiet: true });
  if (tag && !resolve(state.index, tag.raw)) toast(t('Unknown tag "{tag}" · showing the whole mine', { tag: esc(tag.raw) }));
  setProgress(1);
  setTimeout(() => $('loader').classList.add('done'), 150);
  if (fromNfc) {
    setTimeout(() => {
      select(id, { push: false });
      const n = state.byId.get(id);
      toast(`${ICON.nfc}<span>${n.kind === 'nfc' ? t('NFC tag {n}', { n: n.nfc }) : esc(n.badge)} · <b>${esc(n.title)}</b></span>`);
    }, 450);
  } else if (viewer) {
    setTimeout(showHint, 600);
  }
  if (!viewer) setTimeout(() => toast(t('3D is not available in this browser. Here is a picture of the model; every calculation still works.')), 500);
  history.replaceState({ id }, '', urlFor(id, { review: state.review, all: true }));
}

// ---------------------------------------------------------------- pins
const SHORT = { 'dig-load': t('Digging & loading'), dragline: t('Dragline'), haulage: t('Haulage'), dumping: t('Internal dump'), 'coal-seams': t('Coal seams'),
  'central-ramp': t('Central ramp'), 'road-upkeep': t('Road upkeep'), lighting: t('Lighting') };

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
    el.setAttribute('aria-label', `${n.kind === 'nfc' ? t('NFC tag {n}', { n: n.nfc }) : n.badge}: ${n.title}`);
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
  if (state.machine) { closeMachine(); return; }             // a tap beside the machine closes its card
  if (!desktop.matches && isOpen('playPanel')) return;        // phones: keep the Try-it panel while playing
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
  document.title = n.kind === 'overview' ? t('Open Pit Project · 3D coal mine model') : `${n.title} · Open Pit Project`;
  if (push) history.pushState({ id: n.id }, '', urlFor(n.id, { review: state.review, all: true }));
  if (state.machine) closeMachine({ relayout: false, restore: false });
  if (!desktop.matches && isOpen('playPanel')) closePlay({ relayout: false });   // phones: the sheet needs the space
  state.sheet = 'peek';
  layoutSheet(instant);
  if (state.viewer) {
    state.viewer.setFocus(n.meshes);
    state.viewer.flyTo(n.camera, { instant });
    state.framed = true;
  }
  refreshPinLabels();
  if (!quiet) hideHint();
  stopHour(n);
}

// The lighting stop is shown at night. Leaving it brings back the visitor's own time of day.
const NIGHT_H = 21.5;
function stopHour(n) {
  const w = state.world;
  if (!w) return;
  if (n.id === 'lighting') {
    if (!state.stopNight && w.night < 0.5) { state.stopNight = true; w.setHour(NIGHT_H, { animate: true }); syncHour(NIGHT_H); }
  } else if (state.stopNight) {
    state.stopNight = false;
    w.setHour(state.userHour, { animate: true });
    syncHour(state.userHour);
  }
}

// ---------------------------------------------------------------- sheet
// Phones: the sheet sits at the bottom (mini / peek / full) and moves out of the way while a panel is open.
// Wide screens: the sheet is a column on the right and the panels float on the left.
function layoutSheet(instant = false) {
  const sheet = $('sheet');
  const v = state.viewer;
  if (desktop.matches) {
    if (v) v.slow = false;
    sheet.style.transform = '';
    sheet.classList.remove('collapsed');
    const right = sheet.offsetWidth + 28;
    const left = isOpen('playPanel') && window.innerWidth - right - 354 >= 520 ? 354 : 0;   // room to spare: frame the mine beside the panel
    v?.setInsets({ left, right, bottom: 0 }, instant);
    return;
  }
  if (isOpen('playPanel') && isOpen('machineCard')) { $('playPanel').hidden = true; state.playBack = true; setPlayBtn(false); }
  if (anyPanel() && state.sheet !== 'hidden') { state.sheetBack = state.sheet; state.sheet = 'hidden'; }
  const H = sheet.offsetHeight;
  const peekZone = sheet.querySelector('.peek-zone');
  const peek = Math.round(Math.min(window.innerHeight * 0.56, Math.max(170, (peekZone ? peekZone.offsetHeight : 240) + 26 + 18)));
  state.peekPx = peek;
  const visible = state.sheet === 'hidden' ? 0 : state.sheet === 'full' ? H : state.sheet === 'mini' ? 86 : peek;
  if (v) v.slow = state.sheet === 'full';
  sheet.style.transform = `translateY(${H - visible + (visible ? 0 : 40)}px)`;
  const bottom = state.sheet === 'hidden' ? $('side').offsetHeight + 16 : state.sheet === 'mini' ? 86 : peek;
  v?.setInsets({ left: 0, right: 0, bottom }, instant);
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

// ---------------------------------------------------------------- panels: "Try it" and the machine card
const isOpen = (id) => !$(id).hidden;
const anyPanel = () => isOpen('playPanel') || isOpen('machineCard');

function showPanel(id) {
  if (!desktop.matches && !anyPanel() && state.sheet !== 'hidden') state.sheetBack = state.sheet;
  $(id).hidden = false;
  if (!desktop.matches) state.sheet = 'hidden';
  layoutSheet();
}

function hidePanel(id, { relayout = true } = {}) {
  if ($(id).hidden) return;
  $(id).hidden = true;
  if (!anyPanel() && state.sheet === 'hidden') state.sheet = state.sheetBack && state.sheetBack !== 'hidden' ? state.sheetBack : 'peek';
  if (relayout) layoutSheet();
}

// ---------------------------------------------------------------- what if: time of day, trucks, speed
// The formulas of the Dump truck selection sheet (DUMP SONGOLT L59–L65), redone for any number of trucks and speed.
function whatIf(N, f) {
  const H = state.world?.haul;
  if (!H) return null;
  const x = (k) => H[k].value;
  const tLS = x('t_load') + x('t_spot');                       // one truck at the excavator: loading + spotting
  const T = tLS + x('t_dump') + (x('t_loaded') + x('t_empty')) / f;
  const bucket = x('n') * x('EKf');
  const Q = ((N * 3600 * bucket) / T) * x('K_u');                // L63: what the trucks can carry
  const If = N * x('truckPrice');
  const Zh = x('q_f') * N * x('p_f') * 1.1 + (If / 60000) * 0.1 + If / (8760 * 10) + x('w_h') * N;   // L64
  const Qex = ((x('N_ex') * 3600 * bucket) / tLS) * x('K_u');   // what the excavators can fill, from the same times
  return {
    N, f, T, Q, Zh, c: Zh / Q, Qex, tLS, nEx: x('N_ex'), perEx: N / x('N_ex'), need: T / tLS, kRes: x('k_res'),
    sheetN: H.results.N, sheetNe: H.results.N_e, vLoaded: (x('L') / (x('t_loaded') / f)) * 3600, vEmpty: (x('L') / (x('t_empty') / f)) * 3600,
    bucketM3: bucket, passes: x('n'), bucketOne: x('EKf'),
  };
}

const num = (v, d = 0) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const tg = (v) => (MNL ? `${v} ₮` : `₮${v}`);   // Mongolian writes the tögrög sign after the number
const kfCell = (label, value, sub) => `<div><span>${esc(label)}</span><b>${esc(value)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;

function hourText(h) {
  const hh = Math.floor(h) % 24, mm = Math.round((h - Math.floor(h)) * 60);
  const el = Math.sin(((h - 6) / 12) * Math.PI);                // same sun as the 3D view
  const phase = el > 0.16 ? t('daylight') : el > -0.14 ? `${h < 12 ? t('dawn') : t('dusk')}${el < 0.01 ? ` · ${t('lights on')}` : ''}` : `${t('night')} · ${t('lights on')}`;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · ${phase}`;
}

function fillTrack(el) {
  const p = ((+el.value - +el.min) / (+el.max - +el.min)) * 100;
  el.style.setProperty('--p', `${p.toFixed(1)}%`);
}

function syncHour(h) {
  const el = $('hourIn');
  el.value = String(h);
  $('hourOut').textContent = hourText(h);
}

function renderWhatIf() {
  const N = +$('fleetIn').value, f = +$('speedIn').value / 100;
  [$('fleetIn'), $('speedIn')].forEach(fillTrack);
  const r = whatIf(N, f);
  if (!r) return;
  $('fleetOut').textContent = t('{n} trucks · {p} per excavator', { n: N, p: r.perEx });
  $('speedOut').textContent = t('{p} % · {a} km/h loaded, {b} empty', { p: Math.round(f * 100), a: Math.round(r.vLoaded), b: Math.round(r.vEmpty) });
  $('wiGrid').innerHTML = kfCell(t('Round trip'), t('{v} min', { v: num(r.T / 60, 1) }), t('load to load'))
    + kfCell(t('Trucks can carry'), t('{v} m³/h', { v: num(r.Q) }), t('sheet formula'))
    + kfCell(t('Excavators can fill'), t('{v} m³/h', { v: num(r.Qex) }), t('{n} excavators', { n: r.nEx }))
    + kfCell(t('Cost per m³'), tg(num(r.c)), t('₮{v} M an hour', { v: num(r.Zh / 1e6, 2) }));
  const ratio = r.perEx / r.need;
  let cls = 'ok', text;
  if (ratio > 1.03) {
    cls = 'wait';
    text = t('Trucks wait in line: {p} per excavator, but one excavator keeps only {k} busy. Watch the lines at the face shovels.', { p: r.perEx, k: num(r.need, 1) });
  } else if (ratio < 0.97) {
    cls = 'idle';
    text = t('Too few trucks: each excavator stands idle about {p} % of the time, waiting for a truck.', { p: Math.round((1 - ratio) * 100) });
  } else text = t('Balanced: each excavator keeps its {p} trucks busy with almost no line.', { p: r.perEx });
  const st = $('wiStatus');
  st.className = `wi-status ${cls}`;
  st.textContent = text;
}

function wiNoteText() {
  const R = state.world.routeList.find((x) => x.load !== 'coal');
  const lapse = R ? Math.round(1 / R.k) : 15;
  if (!state.world.haul) return t('On screen the machines work about {x} times faster than real life.', { x: lapse });
  const r = whatIf(state.world.haul.results.N, 1);
  return t("Formulas from the Dump truck selection sheet (DUMP SONGOLT, cells L59–L65). The sheet's {n} trucks: {k} trucks keep one excavator busy; with the {res} % reserve that is {kr}, rounded to {ne} per excavator, so a short line is planned. In the sheet's formula the cost per m³ does not change with the number of trucks, because the cost and the output both grow with every truck; trucks that wait in line add cost but carry nothing more. On screen the machines keep the sheet's loading, hauling and dumping times, about {x} times faster than real life. Two of the three face shovels have a truck loop, each with a third of the fleet.",
    { n: r.sheetN, k: num(r.need, 2), res: Math.round((r.kRes - 1) * 100), kr: num(r.need * r.kRes, 2), ne: r.sheetNe, x: lapse });
}

function openPlay({ focus = false, refit = true } = {}) {
  if (!state.world) return;
  if (!desktop.matches && state.machine) closeMachine({ relayout: false, restore: false });
  state.playBack = false;
  syncHour(+$('hourIn').value);
  renderWhatIf();
  syncPause();
  showPanel('playPanel');
  setPlayBtn(true);
  hideHint();
  if (refit) reframe();
  if (focus) $('hourIn').focus();
}

function closePlay({ relayout = true, refit = false } = {}) {
  state.playBack = false;
  hidePanel('playPanel', { relayout });
  setPlayBtn(false);
  if (refit) reframe();
}

// wide screens: the panel took or gave back a strip on the left, so frame the stop again (unless the visitor moved the view).
// Phones keep the distance; the view simply centres in the space above the panel.
function reframe() {
  if (desktop.matches && state.framed && state.current && state.viewer) state.viewer.flyTo(state.current.camera, { duration: 900 });
}
function setPlayBtn(on) { $('playBtn').setAttribute('aria-expanded', String(on)); }

function syncPause() {
  const w = state.world;
  $('pauseBtn').textContent = w.reduced || w.paused ? t('Play') : t('Pause');
}

function resetPlay() {
  const w = state.world, H = w.haul;
  $('fleetIn').value = String(H ? H.results.N : 21);
  $('speedIn').value = '100';
  state.userHour = 10.5;
  state.stopNight = false;
  syncHour(10.5);
  w.setHour(10.5, { animate: true });
  w.setFleet(+$('fleetIn').value / (H ? H.N_ex.value : 3));
  w.setSpeed(1);
  w.reduced = reducedMotion.matches;
  w.setPaused(false);
  syncPause();
  renderWhatIf();
}

function wirePanels() {
  if (!state.world) { $('playBtn').hidden = true; return; }
  const w = state.world, H = w.haul;
  if (!H) for (const id of ['fleetIn', 'speedIn']) $(id).closest('.ctl').hidden = true;
  if (!H) for (const id of ['wiGrid', 'wiStatus']) $(id).hidden = true;
  if (H) $('fleetIn').value = String(H.results.N);
  $('wiNote').textContent = wiNoteText();
  $('playBtn').addEventListener('click', (e) => (isOpen('playPanel') ? closePlay({ refit: true }) : openPlay({ focus: e.detail === 0 })));
  $('playClose').addEventListener('click', () => { closePlay({ refit: true }); $('playBtn').focus(); });
  $('hourIn').addEventListener('input', () => {
    const h = +$('hourIn').value;
    state.userHour = h;
    state.stopNight = false;                 // the visitor's own choice holds, even on the lighting stop
    syncHour(h);
    w.setHour(h);
  });
  $('fleetIn').addEventListener('input', () => { w.setFleet(+$('fleetIn').value / H.N_ex.value); renderWhatIf(); });
  $('speedIn').addEventListener('input', () => { w.setSpeed(+$('speedIn').value / 100); renderWhatIf(); });
  $('pauseBtn').addEventListener('click', () => {
    if (w.reduced) { w.reduced = false; w.setPaused(false); }   // reduced motion: the machines move only when asked to
    else w.setPaused(!w.paused);
    syncPause();
  });
  $('resetBtn').addEventListener('click', resetPlay);
  $('mcClose').addEventListener('click', () => closeMachine());
  $('mcZoom').addEventListener('click', zoomMachine);
  $('mcCalc').addEventListener('click', () => { const id = $('mcCalc').dataset.stop; closeMachine({ relayout: false, restore: false }); select(id); });
  syncHour(state.userHour);
}

// ---------------------------------------------------------------- tapping a machine
const MACHINES = {
  truck: { title: 'Dump truck', sub: 'CAT 785C · 130 t payload · takes waste rock to the internal dump', stop: 'haulage', color: '#e5ad1c', zoom: 120 },
  coalTruck: { title: 'Coal truck', sub: 'CAT 785C · takes coal up the central ramp to the stockpile', stop: 'central-ramp', color: '#e5ad1c', zoom: 120,
    figs: ['Grade', 'Length', 'Drop'] },
  shovel: { title: 'Face shovel', sub: 'CAT 6040 · 22 m³ bucket · digs the waste rock', stop: 'dig-load', color: '#df6f1f', zoom: 120,
    figs: ['CAT 6040 output', 'Machines', 'Unit cost'] },
  backhoe: { title: 'Backhoe excavator', sub: 'CAT 6030 · 15 m³ bucket · digs the coal', stop: 'dig-load', color: '#e5ad1c', zoom: 120,
    figs: ['CAT 6030 output', 'Machines', 'Unit cost'] },
  dragline: { title: 'Walking dragline', sub: 'CAT 8200 · 50 m³ bucket · strips the rock above the coal', stop: 'dragline', color: '#e3a11f', zoom: 150,
    figs: ['Hourly output', 'Cycle time', 'Cut width', 'Unit cost'] },
  dozer: { title: 'Bulldozer', sub: 'CAT D10 · pushes the tipped rock over the edge of the dump', stop: 'dumping', color: '#e5ad1c', zoom: 100,
    figs: ['Dozer pushes per load', 'Trucks per hour', 'Dump front', 'Dump area per year'] },
  drill: { title: 'Blast-hole drill', sub: 'Drills holes in the bench so it can be blasted', stop: 'dig-load', color: '#e5ad1c', zoom: 100,
    note: 'Drilling and blasting are not in the workbook, so this machine has no numbers.' },
  tower: { title: 'Light tower', sub: 'Mobile lamps for night work at the digging face', stop: 'lighting', color: '#f3d48a', zoom: 110,
    figs: ['Shifts'], note: 'Light towers are not in the workbook. On screen they show how the faces are lit at night.' },
  pole: { title: 'Light pole', sub: 'One of the 30 poles printed along the haul roads', stop: 'lighting', color: '#ffc477', zoom: 110,
    figs: ['Poles', 'Sections', 'Spacing', 'Shifts'] },
};

function stopFigs(stopId, labels) {
  const kf = state.byId.get(stopId)?.keyFigures || [];
  return (labels || []).map((l) => kf.find((k) => (k.key || k.label) === l)).filter(Boolean).map((k) => kfCell(k.label, k.value, k.sub)).join('');
}

function openMachine(it) {
  const w = state.world, m = MACHINES[it.kind];
  if (!w || !m) return;
  if (state.following) stopFollow();
  if (!desktop.matches && isOpen('playPanel')) { $('playPanel').hidden = true; state.playBack = true; setPlayBtn(false); }
  state.machine = it;
  w.select(it);
  const stop = state.byId.get(m.stop);
  $('mcDot').style.background = m.color;
  $('mcTitle').textContent = t(m.title);
  $('mcSub').textContent = it.truck && !it.truck.route ? `${m.sub.split(' · ')[0]} · ${t('being loaded at a bench')}` : t(m.sub);
  $('mcLabel').textContent = t(m.title);
  state.labelW = 0;
  $('mcCalc').textContent = `${stop ? stop.title : t('Details')} ›`;
  $('mcCalc').dataset.stop = m.stop;
  $('mcCalc').setAttribute('aria-label', t('Open the {s} stop', { s: stop ? stop.title : '' }));
  $('mcNote').hidden = !m.note;
  $('mcNote').textContent = m.note ? t(m.note) : '';
  setZoomBtn();
  updateMachineCard(true);
  showPanel('machineCard');
  hideHint();
  keepInView(it);
}

function closeMachine({ relayout = true, restore = true } = {}) {
  if (!state.machine && !isOpen('machineCard')) return;
  if (state.following) stopFollow();
  state.machine = null;
  state.world?.select(null);
  $('mcLabel').hidden = true;
  const back = restore && state.playBack && !desktop.matches;   // phones: bring back the Try-it panel it replaced
  state.playBack = false;
  hidePanel('machineCard', { relayout: relayout && !back });
  if (back) openPlay({ refit: false });
}

// live part of the card: what the machine is doing and its numbers right now
let cardFigs = '';
function updateMachineCard(force = false) {
  const it = state.machine, w = state.world;
  if (!it) return;
  const m = MACHINES[it.kind];
  const stopped = w.reduced || w.paused;
  const status = w.status(it) + (stopped && it.kind !== 'pole' && it.kind !== 'tower' ? ` · ${t('paused')}` : '');
  if ($('mcStatus').textContent !== status) $('mcStatus').textContent = status;
  $('machineCard').classList.toggle('paused', stopped);
  let figs;
  const r = whatIf(+$('fleetIn').value, +$('speedIn').value / 100);
  if ((it.kind === 'truck' || it.kind === 'coalTruck') && r) {
    const tk = it.truck, R = tk.route;
    const load = kfCell(t('Load'), t('{v} m³', { v: Math.round(tk.load * r.bucketM3) }), t('{n} buckets × {v} m³', { n: r.passes, v: num(r.bucketOne, 1) }));
    if (it.kind === 'coalTruck') figs = load + stopFigs(m.stop, m.figs);
    else if (!R) figs = load + kfCell(t('Round trip'), t('{v} min', { v: num(r.T / 60, 1) }), t('on the haul road')) + kfCell(t('Fleet'), t('{n} trucks', { n: r.N }), t('{p} per excavator', { p: r.perEx }));
    else {
      const loaded = tk.state === 'haul';
      const kmh = tk.state === 'haul' || tk.state === 'ret' ? (tk.v / R.v0) * (loaded ? r.vLoaded / r.f : r.vEmpty / r.f) : 0;
      const onLoop = w.trucks.filter((t) => t.route === R).length;
      figs = kfCell(t('Speed'), t('{v} km/h', { v: Math.round(kmh) }), loaded ? t('loaded') : tk.state === 'ret' ? t('empty') : t('stopped'))
        + load + kfCell(t('Round trip'), t('{v} min', { v: num(r.T / 60, 1) }), t('sheet times, this speed'))
        + kfCell(t('On this loop'), t('{n} trucks', { n: onLoop }), t('one excavator keeps {k} busy', { k: num(r.need, 1) }));
    }
  } else if ((it.kind === 'shovel' || it.kind === 'backhoe') && it.shovel.route) {
    const R = it.shovel.route;
    const line = w.trucks.filter((t) => t.route === R && t.state === 'ret' && t.v < 0.5 && t.x > R.len - R.gap * 30).length;
    figs = kfCell(t('Trucks in line'), String(line), R.loading ? t('one more is being loaded') : t('none at the bucket')) + stopFigs(m.stop, m.figs);
  } else figs = stopFigs(m.stop, m.figs);
  if (force || figs !== cardFigs) { $('mcFigs').innerHTML = figs; cardFigs = figs; }
  $('mcFigs').hidden = !figs;
}

// a machine tapped near the edge, or under a panel, glides to the middle of the free part of the screen
function keepInView(it) {
  const v = state.viewer;
  const p = it.pos(new Vector3());
  const s = p.clone().project(v.camera);
  const c = v.canvas.getBoundingClientRect();
  const dx = ((v.insetTarget.right - v.inset.right) - (v.insetTarget.left - v.inset.left)) / 2;   // where it ends up once the panels settle
  const dy = (v.insetTarget.bottom - v.inset.bottom) / 2;
  const x = c.left + ((s.x + 1) / 2) * c.width - dx, y = c.top + ((1 - s.y) / 2) * c.height - dy;
  const covers = ['machineCard', 'playPanel', 'sheet'].map((id) => $(id)).filter((el) => !el.hidden && el.offsetParent)
    .map((el) => el.getBoundingClientRect()).filter((b) => b.width && b.height && b.top < window.innerHeight - 2);
  const pad = 26;
  const hidden = s.z > 1 || x < c.left + pad || x > c.right - pad || y < c.top + 64 || y > c.bottom - pad
    || covers.some((b) => x > b.left - pad && x < b.right + pad && y > b.top - pad && y < b.bottom + pad);
  if (!hidden) return;
  const dir = v.camera.position.clone().sub(v.controls.target);
  v.flyTo({ target: p.toArray(), dir: dir.clone().normalize().toArray(), dist: dir.length() }, { duration: 900 });
  state.framed = false;
}

function zoomMachine() {
  const it = state.machine, v = state.viewer;
  if (!it) return;
  const moving = !!(it.truck && it.truck.route);
  if (moving && state.following) { stopFollow(); return; }
  const p = it.pos(new Vector3());
  const dir = v.camera.position.clone().sub(v.controls.target).normalize();
  const flat = Math.hypot(dir.x, dir.z) || 1;
  const el = Math.min(55, Math.max(25, (Math.asin(Math.max(-1, Math.min(1, dir.y))) * 180) / Math.PI)) * (Math.PI / 180);   // look down 25–55°
  dir.set((dir.x / flat) * Math.cos(el), Math.sin(el), (dir.z / flat) * Math.cos(el));
  v.flyTo({ target: p.toArray(), dir: dir.toArray(), radius: MACHINES[it.kind].zoom }, { duration: 1100 });
  state.framed = false;
  if (moving) {
    state.following = true;
    const tk = it.truck;
    v.follow((o) => (state.world.trucks.includes(tk) ? it.pos(o) : null));
  }
  setZoomBtn();
}

function stopFollow() { state.following = false; state.viewer?.follow(null); setZoomBtn(); }

function setZoomBtn() {
  const it = state.machine, b = $('mcZoom');
  const moving = !!(it && it.truck && it.truck.route);
  b.textContent = moving ? (state.following ? t('Stop following') : t('Follow')) : t('Zoom in');
}

// every drawn frame: compass, the label over the tapped machine and its card
const _lp = new Vector3();
let cardAt = 0;
function onFrame(camera) {
  updateCompass();
  const it = state.machine;
  if (!it) return;
  if (!state.world.selected) { closeMachine(); return; }           // the truck left when the fleet got smaller
  if (state.following && !state.viewer.followFn) stopFollow();
  const v = state.viewer, el = $('mcLabel');
  it.pos(_lp).project(camera);
  const w = v.canvas.clientWidth, h = v.canvas.clientHeight;
  let x = ((_lp.x + 1) / 2) * w;
  const y = ((1 - _lp.y) / 2) * h;
  const off = _lp.z > 1 || x < 0 || x > w || y < 0 || y > h;
  el.hidden = off;
  if (!off) {
    if (!state.labelW) state.labelW = el.offsetWidth;
    const half = state.labelW / 2 + 6;
    x = Math.min(w - half, Math.max(half, x));               // keep the whole name tag on screen
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, calc(-100% - 16px))`;
  }
  const now = performance.now();
  if (now - cardAt > 250) { cardAt = now; updateMachineCard(); }
}

// ---------------------------------------------------------------- UI wiring
function wireUI() {
  $('brand').addEventListener('click', () => select('overview'));
  $('stopsBtn').addEventListener('click', openStops);
  wirePanels();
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
    if (e.target.closest('textarea, input:not([type="range"])')) return;
    if (e.key === 'Escape') {
      if (!$('stopsMenu').hidden) closeStops();
      else if (state.machine) closeMachine();
      else if (isOpen('playPanel')) { closePlay({ refit: true }); $('playBtn').focus(); }
      else select('overview');
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      if (!state.current || state.current.kind === 'overview' || e.target.closest('input, .side')) return;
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
  $('stopsList').innerHTML = `<p class="stops-sub">${t('NFC tags on the rail')}</p>${stopCardsHTML(nfc)}<p class="stops-sub">${t('More stops')}</p>${stopCardsHTML(other)}
    <p class="stops-sub">${t('Whole mine')}</p><div class="stop-cards"><button class="stop-card" type="button" data-go="overview"><span class="n">⌂</span><span><b>${t('Overview')}</b><small>${t('Mine plan, annual volumes and total cost')}</small></span><span class="go">›</span></button>
    <a class="stop-card" href="design.html"><span class="n">✎</span><span><b>${t('Mining schematics in 3D')}</b><small>${t('The six technological schematics, rebuilt in 3D')}</small></span><span class="go">›</span></a></div>`;
  $('stopsMenu').hidden = false;
  $('stopsClose').focus();
}
function closeStops() { $('stopsMenu').hidden = true; }

async function copyLink() {
  const url = urlFor(state.current?.id || 'overview');
  try { await navigator.clipboard.writeText(url); toast(`${t('Link copied')} · <b>${esc(url.replace(/^https?:\/\//, ''))}</b>`); }
  catch { prompt(t('Copy this link:'), url); }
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
  $('loaderMsg').textContent = `${t('Something went wrong')}: ${e.message}`;
  $('loader').classList.add('error');
});
