// Deep links: ?tag=<id> (what the NFC tags open) and #<id>. Aliases such as ?tag=2 or ?tag=nfc-2 also work.
export function buildIndex(nodes) {
  const map = new Map();
  for (const n of nodes) {
    map.set(n.id.toLowerCase(), n.id);
    for (const a of n.aliases || []) map.set(String(a).toLowerCase(), n.id);
  }
  return map;
}

export function readTag(loc = window.location) {
  const q = new URLSearchParams(loc.search);
  for (const k of ['tag', 'node', 'stop', 'nfc', 'id']) {
    const v = q.get(k);
    if (v) return { raw: v.trim(), via: 'query' };
  }
  const h = decodeURIComponent((loc.hash || '').replace(/^#\/?/, '')).trim();
  if (h) return { raw: h, via: 'hash' };
  return null;
}

export function resolve(index, raw) {
  if (!raw) return null;
  return index.get(String(raw).toLowerCase()) || null;
}

// all: stay in the whole-mine app (an NFC tag's link on its own opens that tag's page, tag.html)
export function urlFor(id, { review = false, all = false } = {}) {
  const u = new URL(window.location.href);
  u.hash = '';
  const q = new URLSearchParams();
  if (id && id !== 'overview') q.set('tag', id);
  if (all && id && id !== 'overview') q.set('all', '1');
  if (review) q.set('review', '1');
  const qs = q.toString();
  u.search = qs ? `?${qs}` : '';
  return u.toString();
}

export function canonicalBase() {
  const u = new URL(window.location.href);
  u.hash = ''; u.search = '';
  return u.toString();
}
