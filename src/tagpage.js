// One page per NFC tag (tag.html?tag=dig-load): the process on the 3D model, its technological schematic(s) in 3D,
// then the team's calculations and links to the other tags. Two 3D scenes take turns on screen as the page scrolls:
// the whole-mine model (viewer.js + world.js) and the schematics (the Tour from design.js). The camera of each follows
// the scroll between card views, and between sections the screen dips to the paper colour.
import { Vector3 } from 'three';
import { Viewer } from './viewer.js';
import { World } from './world.js';
import { Tour, bindViewer, lerp, clamp, sstep, reduced } from './design.js';
import { buildIndex, readTag, resolve } from './router.js';
import { esc } from './format.js';
import { keyFigures, groupsHTML, reviewHTML, designChapters, teamHTML } from './ui.js';
import { t, MNL, dataUrl, translateDom, translateHead, langSwitch } from './i18n.js';

const $ = (id) => document.getElementById(id);
const review = new URLSearchParams(location.search).get('review') === '1';
const desktopMQ = window.matchMedia('(min-width: 900px)');
const getJSON = async (u) => { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); };

// ------------------------------------------------------------------------------------------------ page content
function modelSteps(n) {
  const step = (i, html) => `<div class="step" data-ch="model" data-step="${i}"><div class="card">${html}</div></div>`;
  return `<section class="chapter" data-ch="model" id="model">
    ${step(0, `<p class="kicker"><span class="num">${n.nfc}</span>${t('NFC tag {n}', { n: n.nfc })} · ${esc(n.padText)}</p>
      <h1>${esc(n.title)}</h1>
      <p class="mn">${esc(n.subtitle)}</p>
      ${keyFigures(n)}
      <p class="scroll-hint" aria-hidden="true">${t('Scroll ↓ the model, the schematic, the calculations')}</p>`)}
    ${step(1, `<h3>${t('What it is')}</h3><p>${esc(n.summary)}</p>`)}
    ${step(2, `<h3>${t('On the model')}</h3><p>${esc(n.onTheModel)}</p>`)}
    ${step(3, `<h3>${t('How it works')}</h3><ol class="steps">${n.howItWorks.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`)}
  </section>`;
}

function paperHTML(n, nodes) {
  const team = n.teamContext ? `<section class="section"><h2>${t("From the team's presentation")}</h2><div class="quote"><ul>${n.teamContext.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><div class="src">${esc(n.teamContext.source)}${t(' · translated from Mongolian')}</div></div></section>` : '';
  const sources = n.sources?.length ? `<section class="section"><h2>${t('Sources')}</h2><ul class="sources">${n.sources.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></section>` : '';
  const others = nodes.filter((m) => m.kind === 'nfc' && m.id !== n.id).map((m) => `
    <a class="stop-card nfc" href="tag.html?tag=${esc(m.id)}${review ? '&review=1' : ''}"><span class="n">${m.nfc}</span><span><b>${esc(m.title)}</b><small>${t('NFC tag {n}', { n: m.nfc })} · ${esc(m.subtitle)}</small></span><span class="go">›</span></a>`).join('');
  return `<section class="paper" data-ch="calcs" id="calcs">
    <div class="paper-in">
      <p class="kicker"><span class="num">${n.nfc}</span>${esc(n.title)}</p>
      ${groupsHTML(n)}
      ${team}${review ? reviewHTML(n) : ''}${sources}
      <p class="foot">${t('Every formula marked "checked" was re-computed from its input cells and matches the team workbook (dahij zasav alf.xlsx).')}</p>
    </div>
    <div class="paper-in others" id="others">
      <h2>${t('Other processes')}</h2>
      <div class="stop-cards">${others}
        <a class="stop-card" href="./?tag=${esc(n.id)}&amp;all=1"><span class="n">⌂</span><span><b>${t('The whole mine in 3D')}</b><small>${t('Every process, the machines and the lights on one model')}</small></span><span class="go">›</span></a>
        <a class="stop-card" href="design.html"><span class="n">✎</span><span><b>${t('All six schematics in 3D')}</b><small>${t('The technological schematics of op ashig.dwg, one by one')}</small></span><span class="go">›</span></a>
      </div>
    </div>
    <div class="paper-in team-in">${teamHTML()}</div>
  </section>`;
}

// the schematic chapters are written once, in design.html; this page borrows the ones that belong to its tag
async function schematicChapters(ids) {
  if (!ids.length) return '';
  try {
    const html = await (await fetch('design.html', { cache: 'no-cache' })).text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return ids.map((id) => {
      const sec = doc.querySelector(`section.chapter[data-ch="${CSS.escape(id)}"]`);
      if (!sec) return '';
      sec.querySelectorAll('.calc-link').forEach((a) => { a.setAttribute('href', '#calcs'); a.textContent = t('The calculations below ›'); });
      translateDom(sec);
      return sec.outerHTML;
    }).join('');
  } catch (e) {
    console.warn('schematics unavailable', e);
    return '';
  }
}

// ------------------------------------------------------------------------------------------------ the model's camera
// Card views on the whole-mine model, followed by the scroll like the schematics' camera.
class ModelCam {
  constructor(viewer, n, overview) {
    this.viewer = viewer;
    this.n = n;
    this.overview = overview;
    this.views = null;
    this.p = 0; this.fade = 0;
    this.want = null;
    this.cam = null;
    this.pointer = { x: 0, y: 0, sx: 0, sy: 0 };
    viewer.controls.enabled = false;          // the page scrolls; the scroll moves the camera
    viewer.preFrame = (raw) => this.step(raw);
    if (window.matchMedia('(pointer: fine)').matches && !reduced) {
      window.addEventListener('pointermove', (e) => { this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1; this.pointer.y = (e.clientY / window.innerHeight) * 2 - 1; }, { passive: true });
    }
  }

  // the part of the screen not under the cards: right column on wide screens, above the card on phones
  insets() {
    const w = window.innerWidth, h = window.innerHeight;
    this.viewer.setInsets(desktopMQ.matches ? { right: Math.min(470, w * 0.36) } : { bottom: h * 0.34 }, true);
    this.views = null;
  }

  computeViews() {
    const c = this.n.camera, t = c.target;
    const d = new Vector3().fromArray(c.dir).normalize();
    // closer and lower, turned away from the front of the model, where the NFC rail would stand in the way
    const turn = 0.6 * (d.x < 0 ? -1 : 1), Y = new Vector3(0, 1, 0);
    const low = new Vector3(d.x, d.y * 0.62, d.z).normalize().applyAxisAngle(Y, turn);
    const side = low.clone().applyAxisAngle(Y, turn);
    const list = [
      this.overview,                                                             // the whole mine, the process lit up
      c,                                                                         // the process, as on the tag
      { target: t, dir: low.toArray(), radius: c.radius * 0.6 },
      { target: t, dir: side.toArray(), radius: c.radius * 0.72 },
    ];
    this.views = list.map((v) => {
      const { target, pos } = this.viewer.viewFor(v);
      const off = pos.clone().sub(target);
      return { target, dir: off.clone().normalize(), dist: off.length() };
    });
  }

  setScroll(p, fade, snap = false) {
    if (!this.views) this.computeViews();
    const n = this.views.length;
    p = clamp(reduced ? Math.round(p) : p, 0, n - 1);
    this.p = p; this.fade = reduced ? 0 : fade;
    const i = Math.min(Math.floor(p), n - 1), j = Math.min(i + 1, n - 1), f = p - i;
    const A = this.views[i], B = this.views[j];
    const dir = A.dir.clone().lerp(B.dir, f);
    if (dir.lengthSq() < 1e-6) dir.copy(B.dir);
    this.want = { target: A.target.clone().lerp(B.target, f), dir: dir.normalize(), dist: Math.exp(lerp(Math.log(A.dist), Math.log(B.dist), f)) };
    if (snap || reduced || !this.cam) this.cam = { target: this.want.target.clone(), dir: this.want.dir.clone(), dist: this.want.dist };
    this.viewer.requestRender();
  }

  step(raw) {
    const c = this.cam, w = this.want;
    if (!c || !w) return false;
    const k = reduced ? 1 : 1 - Math.exp(-raw * 5.5);
    c.target.lerp(w.target, k);
    c.dir.lerp(w.dir, k).normalize();
    c.dist = Math.exp(lerp(Math.log(c.dist), Math.log(w.dist), k));
    const dist = c.dist * (1 + 0.35 * this.fade);
    const pos = c.target.clone().addScaledVector(c.dir, dist);
    if (!reduced) {
      const P = this.pointer;
      P.sx = lerp(P.sx, P.x, 1 - Math.exp(-raw * 3)); P.sy = lerp(P.sy, P.y, 1 - Math.exp(-raw * 3));
      const right = new Vector3().crossVectors(new Vector3(0, 1, 0), c.dir);
      if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
      right.normalize();
      const up = new Vector3().crossVectors(c.dir, right).normalize();
      const sway = Math.sin(performance.now() / 1000 * 0.21) * 0.01;
      pos.addScaledVector(right, dist * (sway + P.sx * 0.025)).addScaledVector(up, dist * (-P.sy * 0.015));
    }
    const v = this.viewer;
    v.controls.target.copy(c.target);
    v.camera.position.copy(pos);
    v.camera.lookAt(c.target);
    return c.target.distanceToSquared(w.target) > 0.01 || Math.abs(c.dist - w.dist) > 0.05;
  }
}

// ------------------------------------------------------------------------------------------------ scroll
// Marks: each card's step, plus the calculations. Between two marks of one section the camera glides; between sections
// the screen dips to the paper colour and the other scene takes over at the middle of the dip.
function bindScroll({ model, tour, tourIds }) {
  const els = [...document.querySelectorAll('.step[data-ch], section.paper[data-ch]')];
  const navs = [...document.querySelectorAll('.dots a')];
  let marks = [];
  const kindOf = (ch) => (ch === 'model' ? 'model' : ch === 'calcs' ? 'paper' : 'tour');
  const measure = () => {
    const y = window.scrollY;
    marks = els.map((el) => ({ el, ch: el.dataset.ch, kind: kindOf(el.dataset.ch), k: tourIds.indexOf(el.dataset.ch), step: Number(el.dataset.step || 0), y: el.getBoundingClientRect().top + y }));
  };
  const glide = (f) => sstep((f - 0.12) / 0.76);
  let shown = '', activeEl = null, activeCh = '';
  const modelCanvas = $('model3d');
  const show = (kind) => {                       // only the scene on screen draws
    if (kind === shown) return;
    shown = kind;
    model?.viewer.pause(kind !== 'model');
    tour?.pause(kind !== 'tour');
    if (modelCanvas) modelCanvas.style.opacity = kind === 'model' ? '' : '0';
  };
  const frame = () => {
    if (!marks.length) return;
    const vh = window.innerHeight, y = window.scrollY;
    let i = 0;
    while (i < marks.length - 1 && marks[i + 1].y <= y) i++;
    const A = marks[i], B = marks[Math.min(i + 1, marks.length - 1)];
    const f = B === A || y <= A.y ? 0 : clamp((y - A.y) / (B.y - A.y), 0, 1);
    let M = A, p = A.step, fade = 0;
    if (B.ch === A.ch) p = A.step + (B.step - A.step) * glide(f);
    else {
      const x = 1 - Math.abs(f - 0.5) * 2;
      fade = reduced ? 0 : sstep((x - 0.3) / 0.55);
      if (f >= 0.5) { M = B; p = B.step; }
    }
    show(M.kind);
    if (M.kind === 'model' && model) {
      model.setScroll(p, fade);
      modelCanvas.style.opacity = fade > 0.001 ? (1 - fade).toFixed(3) : '';
    } else if (M.kind === 'tour' && tour) tour.setScroll(M.k, p, fade);
    const near = f < 0.5 ? A : B;
    for (const m of marks) {
      if (m.kind === 'paper') continue;
      const d = Math.abs(y - m.y);
      if (d > vh * 1.6) { if (m.v !== 0) { m.v = 0; m.el.style.setProperty('--v', '0'); } continue; }
      const v = reduced ? (m === near ? 1 : 0) : sstep(1 - d / (vh * 0.7));
      if (m.v === undefined || Math.abs(m.v - v) > 0.004) { m.v = v; m.el.style.setProperty('--v', v.toFixed(3)); }
    }
    if (near.el !== activeEl) { activeEl?.classList.remove('on'); near.el.classList.add('on'); activeEl = near.el; }
    if (near.ch !== activeCh) { activeCh = near.ch; navs.forEach((a) => a.classList.toggle('on', a.dataset.ch === activeCh)); }
  };
  const tick = () => { frame(); requestAnimationFrame(tick); };
  measure();
  window.addEventListener('resize', measure);
  window.addEventListener('load', measure);
  if (window.ResizeObserver) new ResizeObserver(measure).observe(document.querySelector('.story'));
  // the first frame puts each camera where the page is, without a glide
  if (model) model.setScroll(0, 0, true);
  requestAnimationFrame(tick);
  if (location.hash) {
    const el = document.getElementById(location.hash.slice(1));
    if (el) { el.scrollIntoView({ behavior: 'instant', block: 'start' }); measure(); }
  }
}

// ------------------------------------------------------------------------------------------------ boot
async function boot() {
  translateHead();
  translateDom(document.body);
  langSwitch($('wholeMine'));
  const nodesP = getJSON(dataUrl('data/nodes.json'));
  const designP = getJSON('data/design.json').catch(() => null);
  const sceneP = getJSON('data/scene.json').catch(() => null);
  let data;
  try { data = await nodesP; } catch (e) { $('story').innerHTML = `<p class="fail">${t('The page could not load its data.')} <a href="./">${t('Open the whole mine')}</a>.</p>`; return; }
  const index = buildIndex(data.nodes);
  const id = resolve(index, readTag()?.raw);
  const n = data.nodes.find((x) => x.id === id);
  if (!n || n.kind === 'overview') { location.replace('./'); return; }
  const overview = data.nodes.find((x) => x.kind === 'overview');

  document.title = `${n.title} · ${t('NFC tag {n}', { n: n.nfc ?? n.pin.label })} · Open Pit Project`;
  $('brandSub').textContent = `${t('NFC tag {n}', { n: n.nfc ?? n.pin.label })} · ${n.title}`;
  $('wholeMine').href = `./?tag=${encodeURIComponent(n.id)}&all=1`;

  // content: the model, the schematic(s), the calculations
  const ids = designChapters(n.id);
  const design = await designP;
  const chapters = design ? design.chapters.filter((c) => ids.includes(c.id)) : [];
  const tourIds = ids.filter((c) => chapters.some((d) => d.id === c));
  $('story').innerHTML = modelSteps(n) + (await schematicChapters(tourIds)) + paperHTML(n, data.nodes);
  const titles = { face: t('Schematic'), dragline: t('Schematic'), lanes: t('Lanes'), sight: t('Sight'), dump: t('Schematic'), grader: t('Schematic') };
  $('secs').innerHTML = `<a href="#model" data-ch="model">${t('Model')}</a>${tourIds.map((c) => `<a href="#${c}" data-ch="${c}">${titles[c] || t('Schematic')}</a>`).join('')}<a href="#calcs" data-ch="calcs">${t('Calculations')}</a>`;
  bindViewer();
  document.body.classList.add('ready');

  // 3D: the whole-mine model first, then the schematics' scene
  let model = null, tour = null;
  try {
    const viewer = new Viewer($('model3d'), { zones: Object.keys(data.model.zones) });
    const sceneData = await sceneP;
    if (sceneData) {
      try {
        const haul = data.nodes.find((x) => x.id === 'haulage')?.whatIf || null;
        const world = new World(viewer, sceneData, { reduced, mobile: viewer.mobile, haul });
        viewer.attachWorld(world);
      } catch (e) { console.warn('machines unavailable', e); viewer.addBasicLights(); }
    } else viewer.addBasicLights();
    model = new ModelCam(viewer, n, overview.camera);
    model.insets();
    window.addEventListener('resize', () => { model.insets(); model.setScroll(model.p, model.fade, true); });
    viewer.load(data.model.file).then(() => {
      viewer.setFocus(n.meshes);
      document.body.classList.add('model-ready');
    }).catch((e) => { console.error(e); $('model3d').style.display = 'none'; });
    window.__viewer = viewer;
  } catch (e) {
    console.warn('3D model unavailable', e);
    document.body.classList.add('no3d');
  }
  if (chapters.length && !document.body.classList.contains('no3d')) {
    try {
      tour = new Tour($('scene3d'), { ...design, chapters });
      tour.pause(true);
      window.__tour = tour;
      // build the first schematic while the visitor reads about the model
      (window.requestIdleCallback || ((f) => setTimeout(f, 800)))(() => { try { tour.build(0); } catch (e) { console.warn(e); } });
    } catch (e) { console.warn('schematics 3D unavailable', e); tour = null; }
  }
  bindScroll({ model, tour, tourIds });
}

boot();
