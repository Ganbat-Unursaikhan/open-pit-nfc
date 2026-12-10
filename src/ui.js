// Builds the HTML of the details sheet from one node of nodes.json.
import { esc, math, refText } from './format.js';
import { t, MNL } from './i18n.js';

const ICON = {
  nfc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 7.5a7 7 0 0 1 0 9M10 5a10.5 10.5 0 0 1 0 14M3 10a3.2 3.2 0 0 1 0 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.3 7-12a7 7 0 1 0-14 0c0 5.7 7 12 7 12z" fill="#f0a838"/><circle cx="12" cy="10" r="2.6" fill="#1b232b"/></svg>',
  link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  check: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
export { ICON };

export function badgeHTML(n) {
  if (n.kind === 'nfc') return `<span class="badge nfc"><span class="n">${n.nfc}</span>${t('NFC tag {n}', { n: n.nfc })}</span>`;
  if (n.kind === 'stop') return `<span class="badge"><span class="n">${esc(n.pin.label)}</span>${esc(n.badge)}</span>`;
  return `<span class="badge">${t('Overview')}</span>`;
}

export function keyFigures(n) {
  if (!n.keyFigures?.length) return '';
  return `<div class="kf">${n.keyFigures.map((k) => `<div><span>${esc(k.label)}</span><b>${esc(k.value)}</b>${k.sub ? `<small>${esc(k.sub)}</small>` : ''}</div>`).join('')}</div>`;
}

function inputRow(i) {
  const unit = i.unit ? ` <small>${esc(i.unit)}</small>` : '';
  return `<tr><td class="sym">${math(i.sym)}</td><td>${esc(i.name)}<span class="ref">${esc(refText(i.ref))}</span></td><td class="val">${esc(i.display)}${unit}</td></tr>`;
}

function calcHTML(c) {
  if (c.type === 'table') return tableHTML(c);
  const r = c.result;
  return `<div class="calc">
    <h3>${esc(c.title)}${c.verified ? `<span class="verified" title="${t('Re-computed from the input cells; matches the workbook')}">${ICON.check}${t('checked')}</span>` : ''}</h3>
    <div class="formula">${math(c.formula)}</div>
    ${c.explain ? `<p class="explain">${esc(c.explain)}</p>` : ''}
    <table class="inputs"><tbody>${c.inputs.map(inputRow).join('')}</tbody></table>
    ${c.steps ? `<div class="steps-line">${math(c.steps)}</div>` : ''}
    <div class="result"><div class="what"><span class="sym">${math(r.sym)}</span>${esc(r.name)}<span class="ref">${esc(refText(r.ref))}</span></div>
      <div class="num">${esc(r.display)}${r.unit ? `<small>${esc(r.unit)}</small>` : ''}</div></div>
    ${c.note ? `<div class="note">${esc(c.note)}</div>` : ''}
  </div>`;
}

function tableHTML(t) {
  const hlCol = t.columns.findIndex((c) => c === 'Rank' || c === 'Эрэмбэ');
  const rows = t.rows.map((r) => `<tr${hlCol >= 0 && String(r[hlCol]) === '1' ? ' class="hl"' : ''}>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
  const refs = (t.refs || []).map(refText).join(', ');
  return `<div class="calc"><div class="tbl-title">${esc(t.title)}</div>
    <div class="tbl-wrap"><table class="data"><thead><tr>${t.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    ${t.note ? `<p class="tbl-note">${esc(t.note)}</p>` : ''}${refs ? `<span class="ref">${esc(refs)}</span>` : ''}</div>`;
}

export function groupsHTML(n) {
  if (!n.calculations?.length) return '';
  const groups = n.calculations.map((g, i) => {
    const count = g.items.filter((x) => x.formula).length;
    return `<details class="calc-group"${i === 0 ? ' open' : ''}><summary>${esc(g.group)}${count ? `<span class="count">${count}</span>` : ''}</summary>
      <div class="calc-body">${g.intro ? `<p class="calc-intro">${esc(g.intro)}</p>` : ''}${g.items.map(calcHTML).join('')}</div></details>`;
  }).join('');
  return `<section class="section" id="calcs"><h2>${t('Calculations · tootsoo')}</h2>${groups}</section>`;
}

export function stopCardsHTML(nodes, { exclude } = {}) {
  return `<div class="stop-cards">${nodes.filter((n) => n.kind !== 'overview' && n.id !== exclude).map((n) => `
    <button class="stop-card${n.kind === 'nfc' ? ' nfc' : ''}" type="button" data-go="${esc(n.id)}">
      <span class="n">${esc(n.pin.label)}</span><span><b>${esc(n.title)}</b><small>${n.kind === 'nfc' ? `${t('NFC tag {n}', { n: n.nfc })} · ` : ''}${esc(n.subtitle)}</small></span><span class="go">›</span>
    </button>`).join('')}</div>`;
}

export function reviewHTML(n) {
  if (!n.review?.length) return '';
  const label = { fix: t('Fix'), check: t('Check'), minor: t('Minor') };
  return `<section class="section review"><h2>${t('Review notes · workbook audit')}</h2>
    <ul class="review-list">${n.review.map((r) => `<li class="lvl-${esc(r.level)}"><span>${label[r.level] || esc(r.level)}</span><p>${esc(r.text)}</p></li>`).join('')}</ul>
    <p class="foot">${t('Visible because the address has review=1. Visitors who scan the tags do not see this section.')}</p></section>`;
}

// What the screen adds on top of the printed model
const SCREEN_NOTE = {
  overview: 'On screen, trucks, excavators, the dragline and dozers work on the printed roads and benches. They are drawn about twice their real size so you can see them; the dragline is drawn at its real size so it fits on its printed pad. Tap a machine to see what it is doing. Try it, at the top, changes the time of day, the number of trucks and their speed.',
  haulage: 'On screen the trucks keep the workbook\'s loading, hauling and dumping times, only faster. Open Try it at the top to change the number of trucks or their speed: the trip time, output and cost are worked out again with the sheet\'s formulas, and the lines at the excavators grow or disappear.',
  lighting: 'This stop shows the model at night: the pole lamps, the glowing wire between the poles, the light towers and the LED strips under the truck lanes are lit. Try it, at the top, sets any time of day.',
};

// Schematic sheets of the drawing op ashig.dwg that belong to each stop; design.html walks through them in 3D
const DESIGN = {
  overview: [['', 'Mining schematics in 3D', 'The six technological schematics, rebuilt in 3D', 'face']],
  'dig-load': [['face', 'Digging and loading face', 'Sheet 1:500 · CAT 6040 and CAT 785C']],
  dragline: [['dragline', 'Dragline stripping with re-handling', 'Sheet 1:1000 · CAT 8200 on its pad']],
  haulage: [['lanes', 'Haul road: lanes and width', 'Sheet 1:200 · three lanes, 31.5 m'], ['sight', 'Seeing danger over a crest', 'Sheet 1:500 · 140 m sight distance']],
  dumping: [['dump', 'Dumping on the internal dump', 'Sheet 1:1000 · trucks back up to the bund']],
  'road-upkeep': [['grader', 'Motor grader work pattern', 'Sheet 1:500 · passes on a 40.1 m road']],
};
// the schematics walk-through chapters of a stop, in order (the tag pages show these)
export function designChapters(id) { return (DESIGN[id] || []).map((d) => d[0]).filter(Boolean); }
export { SCREEN_NOTE };
export const screenNote = (id) => (SCREEN_NOTE[id] ? t(SCREEN_NOTE[id]) : '');

export function designHTML(id) {
  const list = DESIGN[id];
  if (!list) return '';
  return `<section class="section"><h2>${id === 'overview' ? t('Technological schematics') : t('Technological schematic')}</h2><div class="design-cards">${list.map(([ch, title, sub, img]) => `
    <a class="design-card" href="design.html${ch ? `#${ch}` : ''}"><img src="img/design/${img || ch}.jpg" alt="" width="240" height="150" loading="lazy">
      <span><b>${esc(t(title))}</b><small>${esc(t(sub))}</small><em>${t('Walk through it in 3D ›')}</em></span></a>`).join('')}</div></section>`;
}

// the team that made the project: Mongolian names in Mongolian, the usual Latin spelling in English
export const TEAM = {
  supervisor: ['Д.Ганзориг', 'D. Ganzorig'],
  members: [['Ө.Ганбат', 'U. Ganbat', true], ['Г.Баярхүү', 'G. Bayarkhuu'], ['Т.Альфараби', 'T. Alfarabi'], ['С.Жанцанбал', 'S. Jantsanbal'],
    ['А.Хосшагай', 'A. Khosshagai'], ['Ж.Энхтуул', 'J. Enkhtuul'], ['Э.Түмэнбилэг', 'E. Tumenbileg'], ['Б.Энхтуул', 'B. Enkhtuul'],
    ['Б.Есүхэй', 'B. Yesukhei'], ['Б.Төгөлдөр', 'B. Tuguldur'], ['Ц.Мөнхочир', 'Ts. Munkhochir']],
};
const teamName = (m) => (MNL ? m[0] : m[1]);
export function teamHTML() {
  return `<section class="section team"><h2>${t('Team')}</h2>
    <dl class="team-lead"><div><dt>${t('Supervisor')}</dt><dd>${esc(teamName(TEAM.supervisor))}</dd></div></dl>
    <p class="team-k">${t('Team members')}</p><ul class="team-list">${TEAM.members.map((m) => `<li>${esc(teamName(m))}${m[2] ? ` <em>${t('(leader)')}</em>` : ''}</li>`).join('')}</ul></section>`;
}

export function nodeHTML(n, ctx) {
  const { prev, next, nodes, review } = ctx;
  const team = n.teamContext ? `<section class="section"><h2>${t("From the team's presentation")}</h2><div class="quote"><ul>${n.teamContext.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><div class="src">${esc(n.teamContext.source)}${t(' · translated from Mongolian')}</div></div></section>` : '';
  const figs = n.figures?.length ? `<section class="section"><h2>${t('Drawings')}</h2>${n.figures.map((f) => `<figure><img src="${esc(f.src)}" width="${f.w}" height="${f.h}" loading="lazy" alt="${esc(f.caption)}"><figcaption>${esc(f.caption)}</figcaption></figure>`).join('')}</section>` : '';
  const facts = n.facts?.length ? `<section class="section"><h2>${t('The printed model')}</h2><dl class="facts">${n.facts.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl></section>` : '';
  const stops = n.kind === 'overview' ? `<section class="section"><h2>${t('Explore the stops')}</h2>${stopCardsHTML(nodes)}</section>` : '';
  const nav = n.kind === 'overview' ? '' : `<div class="nav-row">
      <button type="button" data-go="${esc(prev.id)}"><small>${t('‹ Previous')}</small><b>${esc(prev.title)}</b></button>
      <button type="button" class="next" data-go="${esc(next.id)}"><small>${t('Next ›')}</small><b>${esc(next.title)}</b></button></div>`;
  return `
  <div class="peek-zone">
    <div class="card-head">
      <div class="titles">${badgeHTML(n)}<h1 class="title">${esc(n.title)}</h1><p class="subtitle">${esc(n.subtitle)}</p></div>
      <div class="head-actions">
        <button type="button" data-act="copy" aria-label="${t('Copy the link to this stop')}" title="${t('Copy link')}">${ICON.link}</button>
        ${n.kind === 'overview' ? '' : `<button type="button" data-go="overview" aria-label="${t('Back to the whole mine')}" title="${t('Whole mine')}">${ICON.close}</button>`}
      </div>
    </div>
    ${keyFigures(n)}
    <div class="peek-cta"><button type="button" data-act="expand">${n.kind === 'overview' ? t('Read more') : t('How it works and the calculations')}</button></div>
  </div>
  ${stops}${n.kind === 'overview' ? teamHTML() : ''}
  <section class="section"><h2>${t('What it is')}</h2><p>${esc(n.summary)}</p></section>
  <section class="section"><h2>${t('How it works')}</h2><ol class="steps">${n.howItWorks.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></section>
  <section class="section"><h2>${t('On the model')}</h2><div class="on-model">${ICON.pin}<p>${esc(n.onTheModel)}${SCREEN_NOTE[n.id] ? `<span class="screen-note">${screenNote(n.id)}</span>` : ''}</p></div></section>
  ${designHTML(n.id)}
  ${team}${figs}${groupsHTML(n)}${review ? reviewHTML(n) : ''}${facts}
  ${n.sources?.length ? `<section class="section"><h2>${t('Sources')}</h2><ul class="sources">${n.sources.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></section>` : ''}
  ${nav}
  <p class="foot">${t('Every formula marked "checked" was re-computed from its input cells and matches the team workbook. Values are taken from the workbook as the team wrote them.')}</p>`;
}
