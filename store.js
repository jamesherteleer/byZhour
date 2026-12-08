// Local-first store: IndexedDB cache + background sync to a private GitHub repo.
// Layout in the repo:  data/<year>/config.json  and  data/<year>/<MM>.json  ({days: {"YYYY-MM-DD": record}})
// Conflicts are merged per day (latest `u` wins) and per config (latest `u` wins).

import { GitHub, GitHubError } from './github.js';

const DB_NAME = 'by-the-hour';
const SETTINGS_KEY = 'bth.settings';

// ---------- IndexedDB ----------
function openDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'path' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function idbAll(db) {
  return new Promise((resolve, reject) => {
    const r = db.transaction('files').objectStore('files').getAll();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function idbPut(db, rec) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(rec);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
function idbClear(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- helpers ----------
const clone = (o) => JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const pad = (n) => String(n).padStart(2, '0');
const monthPath = (date) => `data/${date.slice(0, 4)}/${date.slice(5, 7)}.json`;
const configPath = (year) => `data/${year}/config.json`;

export function emptyDay() {
  return { off: false, loc: [], h: Array(24).fill(null), bf: false, lunch: { t: '', tags: [] }, dinner: { t: '', tags: [] },
    media: [], kiff: '', learn: '', couple: '', weight: null, res: {}, x: {}, u: 0 };
}
export function normalizeDay(r) {
  const d = Object.assign(emptyDay(), r ? clone(r) : {}); // deep copy: editors mutate it, the cache must not change underneath
  if (!Array.isArray(d.h) || d.h.length !== 24) d.h = Array.from({ length: 24 }, (_, i) => (d.h && d.h[i]) || null);
  d.lunch = Object.assign({ t: '', tags: [] }, d.lunch); d.dinner = Object.assign({ t: '', tags: [] }, d.dinner);
  return d;
}
export function dayHasContent(d) {
  return !!(d && (d.h.some(Boolean) || d.off || d.bf || d.lunch.tags.length || d.lunch.t || d.dinner.tags.length || d.dinner.t ||
    d.media.length || d.kiff || d.learn || d.couple || d.weight != null || Object.values(d.res).some(Boolean) ||
    Object.values(d.x).some(Boolean)));
}

export function defaultConfig(year) {
  const palette = ['#333333', '#b51a00', '#ff8648', '#feb43f', '#d19d01', '#016e8f', '#00a1d8', '#3a87fe'];
  return {
    year, u: Date.now(),
    categories: ['Sommeil', 'Travail', 'Projets', 'Corvées', 'Transports', 'Couple', 'Loisirs', 'Repas']
      .map((l, i) => ({ id: `c${i + 1}`, label: l, short: l, color: palette[i] })),
    resolutions: [], extraFields: [],
    mealTypes: [{ key: 'M', label: 'Maison' }, { key: 'R', label: 'Restaurant' }, { key: 'L', label: 'Livraison' },
      { key: 'P', label: 'Plat préparé' }, { key: 'S', label: 'Sandwich' }],
  };
}

// Each day carries a timestamp per field (t), so two devices editing different parts
// of the same day both keep their edits. Hours are tracked one by one (h0…h23).
const FIELDS = ['off', 'loc', 'bf', 'lunch', 'dinner', 'media', 'kiff', 'learn', 'couple', 'weight', 'res', 'x',
  ...Array.from({ length: 24 }, (_, i) => `h${i}`)];
const fget = (r, k) => (/^h\d+$/.test(k) ? (r.h || [])[+k.slice(1)] ?? null : r[k]);
const fset = (r, k, v) => { if (/^h\d+$/.test(k)) r.h[+k.slice(1)] = v; else r[k] = clone(v ?? null); };
const ftime = (r, k) => (r?.t ? r.t[k] ?? 0 : r?.u ?? 0); // records without t (imported) use u for every field

/** Stamps the fields that differ from `prev` (or from an empty day when there is no prev). */
function stampDay(prev, next, now = Date.now()) {
  const base = prev ? normalizeDay(prev) : emptyDay();
  const t = {};
  for (const k of FIELDS) {
    t[k] = JSON.stringify(fget(base, k) ?? null) !== JSON.stringify(fget(next, k) ?? null) ? now : prev ? ftime(prev, k) : 0;
  }
  const out = clone(next);
  out.t = t;
  out.u = Math.max(prev?.u || 0, ...Object.values(t));
  return out;
}

function mergeDay(a, b) {
  const A = normalizeDay(a), B = normalizeDay(b);
  const out = clone(A);
  const t = {};
  for (const k of FIELDS) {
    const ta = ftime(a, k), tb = ftime(b, k);
    if (tb > ta) fset(out, k, fget(B, k));
    t[k] = Math.max(ta, tb);
  }
  out.t = t;
  out.u = Math.max(a.u || 0, b.u || 0);
  return out;
}

function mergeData(path, a, b) {
  if (!a) return clone(b); if (!b) return clone(a);
  if (path.endsWith('config.json')) return clone((b.u || 0) > (a.u || 0) ? b : a);
  const days = { ...a.days };
  for (const [k, r] of Object.entries(b.days || {})) days[k] = days[k] ? (same(days[k], r) ? days[k] : mergeDay(days[k], r)) : r;
  const sorted = {};
  for (const k of Object.keys(days).sort()) sorted[k] = days[k];
  return clone({ days: sorted });
}

// ---------- Store ----------
class Store {
  constructor() {
    this.files = new Map(); // path -> {path, data, sha, dirty, ver}
    this.listeners = { change: new Set(), status: new Set() };
    this.status = { state: 'local', message: 'Données locales uniquement', last: null };
    this._tagCache = null;
    this._chain = Promise.resolve();
    this._pushTimer = null;
  }

  on(evt, fn) { this.listeners[evt].add(fn); return () => this.listeners[evt].delete(fn); }
  emit(evt, payload) { for (const fn of this.listeners[evt]) { try { fn(payload); } catch (e) { console.error(e); } } }

  async init() {
    this.db = await openDB();
    for (const f of await idbAll(this.db)) this.files.set(f.path, f);
    this.settings = this.loadSettings();
    this.setupRemote();
    this._startLoop();
  }

  // ----- settings -----
  loadSettings() {
    try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; }
  }
  saveSettings(s) {
    this.settings = { ...s };
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch {}
    this.setupRemote();
  }
  setupRemote() {
    const s = this.settings;
    this.gh = s.owner && s.repo && s.token
      ? new GitHub({ owner: s.owner, repo: s.repo, branch: s.branch || 'main', token: s.token, apiBase: s.apiBase || undefined })
      : null;
    this.setStatus(this.gh ? (this.dirtyPaths().length ? 'pending' : 'idle') : 'local');
  }
  get remote() { return !!this.gh; }

  setStatus(state, message) {
    const labels = { local: 'Local', idle: 'Synchronisé', pending: 'À envoyer', syncing: 'Synchro…', offline: 'Hors ligne', error: 'Erreur' };
    this.status = { ...this.status, state, message: message || labels[state] };
    if (state === 'idle') this.status.last = new Date();
    this.emit('status', this.status);
  }

  // ----- file access -----
  async _write(path, data, { dirty = true, sha } = {}) {
    const prev = this.files.get(path);
    const f = { path, data, sha: sha !== undefined ? sha : prev?.sha || null, dirty: dirty || false, ver: (prev?.ver || 0) + 1 };
    this.files.set(path, f);
    this._tagCache = null;
    await idbPut(this.db, f);
    return f;
  }
  dirtyPaths() { return [...this.files.values()].filter((f) => f.dirty).map((f) => f.path); }

  years() {
    const ys = new Set();
    for (const p of this.files.keys()) { const m = p.match(/^data\/(\d{4})\//); if (m) ys.add(+m[1]); }
    return [...ys].sort();
  }
  configYears() { return this.years().filter((y) => this.files.has(configPath(y))); }

  /** Config for a year; falls back to the closest earlier (or later) year so the UI can render before it exists. */
  config(year) {
    const f = this.files.get(configPath(year));
    if (f) return f.data;
    const ys = this.configYears();
    const prev = ys.filter((y) => y < year).pop() ?? ys[0];
    if (prev != null) return { ...clone(this.files.get(configPath(prev)).data), year };
    return defaultConfig(year);
  }
  hasConfig(year) { return this.files.has(configPath(year)); }
  async ensureConfig(year) {
    if (!this.hasConfig(year)) await this.setConfig(year, this.config(year));
  }
  async setConfig(year, cfg) {
    const data = { ...clone(cfg), year, u: Date.now() };
    await this._write(configPath(year), data);
    this.emit('change', { kind: 'config', year });
    this.schedulePush();
  }

  getDay(date) {
    const r = this.files.get(monthPath(date))?.data?.days?.[date];
    return r ? normalizeDay(r) : null;
  }
  async setDay(date, rec) {
    const year = +date.slice(0, 4);
    await this.ensureConfig(year);
    const path = monthPath(date);
    const data = clone(this.files.get(path)?.data || { days: {} });
    const prev = data.days[date];
    const { t, u, ...plain } = rec;
    const next = stampDay(prev, normalizeDay(plain));
    if (prev && same(next, prev)) return; // nothing changed
    if (!prev && !dayHasContent(normalizeDay(plain))) return; // don't create empty days
    data.days[date] = next;
    const sorted = {}; for (const k of Object.keys(data.days).sort()) sorted[k] = data.days[k];
    data.days = sorted;
    await this._write(path, data);
    this.emit('change', { kind: 'day', date });
    this.schedulePush();
  }

  /** Iterate days: [{date, rec}] sorted, optionally for one year. */
  days(year) {
    const out = [];
    for (const [p, f] of this.files) {
      const m = p.match(/^data\/(\d{4})\/(\d\d)\.json$/);
      if (!m || (year && +m[1] !== year)) continue;
      for (const [date, r] of Object.entries(f.data.days || {})) out.push({ date, rec: normalizeDay(r) });
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  /** Last day before `date` that has a location — used to pre-fill a new day. */
  previousLocation(date) {
    const all = this.days().filter((d) => d.date < date && d.rec.loc.length);
    return all.length ? all[all.length - 1].rec.loc : [];
  }

  /** Tag suggestions per pool: 'loc' | 'meal' | 'media'. Returns [{label, count, key}] by frequency. */
  tags(pool) {
    if (!this._tagCache) {
      const c = { loc: new Map(), meal: new Map(), media: new Map() };
      const add = (m, t) => { const k = normTag(t); const e = m.get(k); if (e) e.count++; else m.set(k, { label: t, count: 1, key: k }); };
      for (const { rec } of this.days()) {
        rec.loc.forEach((t) => add(c.loc, t));
        rec.lunch.tags.forEach((t) => add(c.meal, t));
        rec.dinner.tags.forEach((t) => add(c.meal, t));
        rec.media.forEach((t) => add(c.media, t));
      }
      this._tagCache = Object.fromEntries(Object.entries(c).map(([k, m]) => [k, [...m.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))]));
    }
    return this._tagCache[pool] || [];
  }

  /**
   * Activity usage across all years, keyed by normalized label (ids differ between years):
   * { overall: Map<key, count>, slot: Map<"weekday-hour", Map<key, count>> }
   */
  activityStats() {
    if (!this._tagCache) this.tags('loc'); // rebuilds the cache object
    if (this._tagCache.activity) return this._tagCache.activity;
    const overall = new Map(), slot = new Map();
    const labels = {};
    for (const { date, rec } of this.days()) {
      const y = +date.slice(0, 4);
      const map = labels[y] ||= Object.fromEntries(this.config(y).categories.map((c) => [c.id, normTag(c.label)]));
      const [yy, mm, dd] = date.split('-').map(Number);
      const wd = new Date(yy, mm - 1, dd).getDay();
      rec.h.forEach((id, h) => {
        const k = id && map[id];
        if (!k) return;
        overall.set(k, (overall.get(k) || 0) + 1);
        const sk = `${wd}-${h}`;
        if (!slot.has(sk)) slot.set(sk, new Map());
        const m = slot.get(sk); m.set(k, (m.get(k) || 0) + 1);
      });
    }
    return (this._tagCache.activity = { overall, slot });
  }

  /** Days where a tag appears: [{date, where}] most recent first. `where` names the field for meals. */
  tagDates(pool, label) {
    const k = normTag(label);
    const has = (arr) => arr.some((t) => normTag(t) === k);
    const out = [];
    for (const { date, rec } of this.days()) {
      if (pool === 'loc' && has(rec.loc)) out.push({ date, where: '' });
      if (pool === 'media' && has(rec.media)) out.push({ date, where: '' });
      if (pool === 'meal') {
        const w = [has(rec.lunch.tags) && 'Déjeuner', has(rec.dinner.tags) && 'Dîner'].filter(Boolean);
        if (w.length) out.push({ date, where: w.join(' et ') });
      }
    }
    return out.reverse();
  }

  /** Rename (or merge) a tag everywhere it is used in a pool. */
  async renameTag(pool, from, to) {
    const k = normTag(from);
    const fix = (arr) => { const out = []; for (const t of arr) { const v = normTag(t) === k ? to : t; if (v && !out.some((o) => normTag(o) === normTag(v))) out.push(v); } return out; };
    const touched = new Map();
    for (const { date, rec } of this.days()) {
      const before = JSON.stringify(rec);
      if (pool === 'loc') rec.loc = fix(rec.loc);
      if (pool === 'meal') { rec.lunch.tags = fix(rec.lunch.tags); rec.dinner.tags = fix(rec.dinner.tags); }
      if (pool === 'media') rec.media = fix(rec.media);
      if (JSON.stringify(rec) !== before) {
        const p = monthPath(date);
        const data = touched.get(p) || clone(this.files.get(p).data);
        data.days[date] = stampDay(data.days[date], rec);
        touched.set(p, data);
      }
    }
    for (const [p, data] of touched) await this._write(p, data);
    this.emit('change', { kind: 'bulk' });
    this.schedulePush();
    return touched.size;
  }

  // ----- import / export -----
  exportAll() {
    const out = { app: 'by-the-hour', exported: new Date().toISOString(), years: {} };
    for (const y of this.years()) {
      out.years[y] = { config: this.config(y), days: Object.fromEntries(this.days(y).map((d) => [d.date, d.rec])) };
    }
    return out;
  }
  async importAll(json) {
    let n = 0;
    for (const [y, { config, days }] of Object.entries(json.years || {})) {
      if (config) {
        const p = configPath(y);
        await this._write(p, mergeData(p, this.files.get(p)?.data, config));
      }
      const byMonth = {};
      for (const [date, r] of Object.entries(days || {})) { (byMonth[monthPath(date)] ||= { days: {} }).days[date] = r; n++; }
      for (const [p, data] of Object.entries(byMonth)) await this._write(p, mergeData(p, this.files.get(p)?.data, data));
    }
    this.emit('change', { kind: 'bulk' });
    this.schedulePush();
    return n;
  }
  async wipeLocal() {
    await idbClear(this.db);
    this.files.clear(); this._tagCache = null;
    this.emit('change', { kind: 'bulk' });
  }

  // ----- sync -----
  _serial(fn) {
    const run = this._chain.then(fn, fn);
    this._chain = run.catch(() => {});
    return run;
  }
  schedulePush() {
    if (!this.gh) return;
    this.setStatus('pending');
    clearTimeout(this._pushTimer);
    this._pushTimer = setTimeout(() => this.sync({ pull: false }), 1500);
  }
  _startLoop() {
    const tick = () => { if (document.visibilityState === 'visible') this.sync(); };
    setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('online', tick);
    window.addEventListener('pagehide', () => { if (this.dirtyPaths().length) this.sync({ pull: false }); });
  }

  /** Pull remote changes then push local ones. Safe to call any time (serialized). */
  sync({ pull = true } = {}) {
    if (!this.gh) return Promise.resolve();
    return this._serial(async () => {
      this.setStatus('syncing');
      try {
        if (pull) await this._pull();
        await this._push();
        this.setStatus(this.dirtyPaths().length ? 'pending' : 'idle');
      } catch (e) {
        console.warn(e);
        if (e instanceof GitHubError && e.status === 0) this.setStatus('offline', 'Hors ligne — envoi dès le retour du réseau');
        else this.setStatus('error', e.message);
        throw e;
      }
    });
  }

  async _pull() {
    const gh = this.gh;
    const top = await gh.list('data');
    let changed = false;
    for (const dir of top.filter((e) => e.type === 'dir' && /^\d{4}$/.test(e.name))) {
      for (const f of (await gh.list(dir.path)).filter((e) => e.type === 'file' && e.name.endsWith('.json'))) {
        const local = this.files.get(f.path);
        if (local && local.sha === f.sha) continue;
        const remote = await gh.get(f.path);
        if (!remote) continue;
        const cur = this.files.get(f.path); // re-read: the user may have edited during the await
        const merged = mergeData(f.path, cur?.data, remote.data);
        const dirty = (cur?.dirty || false) || !same(merged, remote.data);
        if (!cur || !same(merged, cur.data)) changed = true;
        await this._write(f.path, merged, { dirty, sha: remote.sha });
      }
    }
    if (changed) this.emit('change', { kind: 'remote' });
  }

  async _push() {
    const gh = this.gh;
    for (const path of this.dirtyPaths()) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const f = this.files.get(path);
        if (!f.dirty) break;
        const ver = f.ver;
        try {
          const sha = await gh.put(path, f.data, f.sha, `${path.replace('data/', '').replace('.json', '')} · mise à jour`);
          const now = this.files.get(path);
          now.sha = sha;
          if (now.ver === ver) now.dirty = false;
          await idbPut(this.db, now);
          break;
        } catch (e) {
          if (!(e instanceof GitHubError) || !e.conflict || attempt === 3) throw e;
          // Someone else wrote this file: fetch, merge, retry with their sha.
          const remote = await gh.get(path);
          const cur = this.files.get(path);
          const merged = mergeData(path, cur.data, remote?.data);
          const changed = !same(merged, cur.data);
          await this._write(path, merged, { dirty: true, sha: remote?.sha || null });
          if (changed) this.emit('change', { kind: 'remote' });
        }
      }
    }
  }

  /** Validates settings against GitHub without saving them. */
  async testConnection(s) {
    const gh = new GitHub({ owner: s.owner, repo: s.repo, branch: s.branch || 'main', token: s.token, apiBase: s.apiBase || undefined });
    const info = await gh.repoInfo();
    if (!info) throw new GitHubError('Dépôt introuvable (nom incorrect, ou le token n’y a pas accès)', 404);
    if (info.permissions && !info.permissions.push) throw new GitHubError('Le token peut lire mais pas écrire : donne-lui « Contents : Read and write »', 403);
    return { private: info.private, fullName: info.full_name };
  }
}

export function normTag(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export const store = new Store();
export { mergeDay, stampDay, mergeData };
