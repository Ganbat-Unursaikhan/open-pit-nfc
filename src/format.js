// Small helpers that turn the plain-text formulas in nodes.json into readable HTML.
import { t } from './i18n.js';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// "Q_h = 3600 · E^(1/3)" -> Q<sub>h</sub> = 3600 · E<sup>1/3</sup>
export function math(s) {
  let h = esc(s);
  h = h.replace(/\^\(([^)]+)\)/g, '<sup>$1</sup>');
  h = h.replace(/\^([0-9.]+)/g, '<sup>$1</sup>');
  h = h.replace(/([A-Za-zα-ωΑ-Ω′·])_([A-Za-z0-9α-ω,.]+)/g, '$1<sub>$2</sub>');
  return h;
}

export const refText = (r) => (r ? `${r.sheetEn} · ${r.cell}` : t('derived'));
