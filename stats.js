// Statistics for one year or all years.
import { store, normTag } from './store.js';
import { h, DAYS, MONTHS_SHORT, pad, parseISO, iso, todayISO } from './ui.js';

/** Hours as clock time: 7.5 → "7h30", 7 → "7h", 0.5 → "0h30". */
const fmtH = (x) => { const m = Math.round((x || 0) * 60); const r = m % 60; return `${Math.floor(m / 60)}h${r ? String(r).padStart(2, '0') : ''}`; };
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

/** Categories keyed by normalized label so different years can be pooled. */
function categoryIndex(years) {
  const idx = new Map(); // key -> {key,label,color,order}
  let order = 0;
  for (const y of [...years].sort((a, b) => b - a)) { // latest year wins label/color
    for (const c of store.config(y).categories) {
      const key = normTag(c.label);
      if (!idx.has(key)) idx.set(key, { key, label: c.label, short: c.short || c.label, color: c.color, order: order++ });
    }
  }
  return idx;
}

function aggregate(scope) {
  const allYears = store.configYears().length ? store.configYears() : store.years();
  const years = scope === 'all' ? allYears : [scope];
  const cindex = categoryIndex(years);
  const idToKey = {};
  for (const y of years) idToKey[y] = Object.fromEntries(store.config(y).categories.map((c) => [c.id, normTag(c.label)]));
  const days = years.flatMap((y) => store.days(y));

  const A = {
    years, cindex, days: days.length, filledDays: 0, hours: 0, byCat: {}, byHour: Array.from({ length: 24 }, () => ({})),
    byMonth: new Map(), byWeekday: Array.from({ length: 7 }, () => ({ days: 0, cat: {} })),
    off: 0, bf: 0, loc: new Map(), dishes: new Map(), media: new Map(), mealTypes: { lunch: {}, dinner: {} },
    res: new Map(), weights: [], mosaic: new Map(),
  };
  const bump = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
  for (const { date, rec } of days) {
    const y = +date.slice(0, 4);
    const map = idToKey[y] || {};
    const filled = rec.h.filter(Boolean).length;
    const mk = date.slice(0, 7);
    if (!A.byMonth.has(mk)) A.byMonth.set(mk, { days: 0, cat: {} });
    const M = A.byMonth.get(mk);
    const wd = A.byWeekday[parseISO(date).getDay()];
    if (filled) { A.filledDays++; M.days++; wd.days++; }
    A.mosaic.set(date, rec.h.map((v) => (v ? map[v] : null)));
    rec.h.forEach((v, i) => {
      if (!v) return;
      const k = map[v] || '?';
      A.hours++;
      A.byCat[k] = (A.byCat[k] || 0) + 1;
      A.byHour[i][k] = (A.byHour[i][k] || 0) + 1;
      M.cat[k] = (M.cat[k] || 0) + 1;
      wd.cat[k] = (wd.cat[k] || 0) + 1;
    });
    if (rec.off) A.off++;
    if (rec.bf) A.bf++;
    rec.loc.forEach((t) => bump(A.loc, t));
    [...rec.lunch.tags, ...rec.dinner.tags].forEach((t) => bump(A.dishes, t));
    rec.media.forEach((t) => bump(A.media, t));
    if (rec.lunch.t) A.mealTypes.lunch[rec.lunch.t] = (A.mealTypes.lunch[rec.lunch.t] || 0) + 1;
    if (rec.dinner.t) A.mealTypes.dinner[rec.dinner.t] = (A.mealTypes.dinner[rec.dinner.t] || 0) + 1;
    const rcfg = store.config(y).resolutions;
    for (const r of rcfg) {
      const key = r.emoji + r.label;
      if (!A.res.has(key)) A.res.set(key, { emoji: r.emoji, label: r.label, done: 0, of: 0, months: new Map() });
      const R = A.res.get(key);
      if (filled) { R.of++; const mm = R.months.get(mk) || { done: 0, of: 0 }; mm.of++; if (rec.res[r.id]) { R.done++; mm.done++; } R.months.set(mk, mm); }
    }
    if (rec.weight != null) A.weights.push({ date, v: rec.weight });
  }
  return A;
}

// ---------- chart pieces ----------
function topList(map, n = 10, unit = '') {
  const arr = [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  if (!arr.length) return h('p', { class: 'muted' }, 'Rien pour l’instant.');
  const max = arr[0][1];
  return h('ol', { class: 'toplist' }, ...arr.map(([k, v]) => h('li', {},
    h('span', { class: 'tl-l' }, k), h('span', { class: 'tl-bar' }, h('i', { style: { width: `${(v / max) * 100}%` } })), h('span', { class: 'tl-n' }, `${v}${unit}`))));
}

function catBars(A) {
  const rows = [...A.cindex.values()].filter((c) => A.byCat[c.key]).sort((a, b) => A.byCat[b.key] - A.byCat[a.key]);
  const max = Math.max(...rows.map((c) => A.byCat[c.key]), 1);
  return h('div', { class: 'catbars' }, ...rows.map((c) => {
    const v = A.byCat[c.key];
    return h('div', { class: 'cb-row', 'data-tip': `${c.label} : ${v} h au total, ${fmtH(v / A.filledDays)} par jour, ${pct(v, A.hours)} % du temps renseigné` },
      h('span', { class: 'cb-l' }, h('i', { style: { background: c.color } }), c.label),
      h('span', { class: 'cb-bar' }, h('b', { style: { width: `${(v / max) * 100}%`, background: c.color } })),
      h('span', { class: 'cb-n' }, `${fmtH(v / A.filledDays)}/j`),
      h('span', { class: 'cb-t' }, `${v} h`));
  }));
}

function stackCol(counts, total, cindex, labelFn) {
  const keys = [...cindex.values()].filter((c) => counts[c.key]).sort((a, b) => a.order - b.order);
  return keys.map((c) => h('span', { style: { flexGrow: counts[c.key], background: c.color }, 'data-tip': labelFn(c, counts[c.key]) }));
}

function typicalDay(A) {
  return h('div', { class: 'cols24' }, ...A.byHour.map((counts, i) => {
    const total = Object.values(counts).reduce((s, x) => s + x, 0);
    return h('div', { class: 'col' },
      h('div', { class: 'stack' }, ...stackCol(counts, total, A.cindex, (c, v) => `${i}h-${i + 1}h : ${c.label}, ${pct(v, total)} % des jours`)),
      h('span', { class: 'ax' }, i % 3 === 0 ? pad(i) : ''));
  }));
}

function monthly(A) {
  const months = [...A.byMonth.entries()].filter(([, m]) => m.days).sort();
  if (!months.length) return h('p', { class: 'muted' }, 'Rien pour l’instant.');
  const multi = A.years.length > 1;
  return h('div', { class: `cols-m ${multi ? 'many' : ''}` }, ...months.map(([mk, m]) => {
    const total = Object.values(m.cat).reduce((s, x) => s + x, 0);
    const [y, mo] = mk.split('-');
    return h('div', { class: 'col' },
      h('div', { class: 'stack', style: { '--f': Math.min(1, total / m.days / 24) } },
        ...stackCol(m.cat, total, A.cindex, (c, v) => `${MONTHS_SHORT[+mo - 1]} ${y} : ${c.label}, ${fmtH(v / m.days)} par jour`)),
      h('span', { class: 'ax' }, multi ? `${MONTHS_SHORT[+mo - 1]} ${y.slice(2)}` : MONTHS_SHORT[+mo - 1]));
  }));
}

function mosaic(A) {
  const wrap = h('div', { class: 'mosaic' });
  const tip = document.getElementById('tip');
  for (const y of [...A.years].sort()) {
    const months = h('div', { class: 'mos-grid' });
    for (let m = 0; m < 12; m++) {
      const n = new Date(y, m + 1, 0).getDate();
      const cw = 4, ch = 3;
      const canvas = h('canvas', { width: n * cw, height: 24 * ch, class: 'mos-c', 'aria-label': `${MONTHS_SHORT[m]} ${y}` });
      const ctx = canvas.getContext('2d');
      const days = [];
      for (let d = 1; d <= n; d++) {
        const date = `${y}-${pad(m + 1)}-${pad(d)}`;
        const hrs = A.mosaic.get(date);
        days.push({ date, hrs });
        hrs?.forEach((k, i) => { if (!k) return; ctx.fillStyle = A.cindex.get(k)?.color || '#999'; ctx.fillRect((d - 1) * cw, i * ch, cw, ch); });
      }
      const at = (e) => {
        const r = canvas.getBoundingClientRect();
        const d = Math.floor(((e.clientX - r.left) / r.width) * n), i = Math.floor(((e.clientY - r.top) / r.height) * 24);
        const cell = days[d];
        if (!cell || i < 0 || i > 23) { tip.hidden = true; return; }
        const c = cell.hrs?.[i] ? A.cindex.get(cell.hrs[i]) : null;
        const dt = parseISO(cell.date);
        tip.textContent = `${DAYS[dt.getDay()]} ${dt.getDate()} ${MONTHS_SHORT[m]}, ${i}h-${i + 1}h : ${c ? c.label : 'vide'}`;
        tip.hidden = false;
        const tr = tip.getBoundingClientRect();
        tip.style.transform = `translate(${Math.min(Math.max(8, e.clientX - tr.width / 2), innerWidth - tr.width - 8)}px, ${e.clientY - tr.height - 18}px)`;
      };
      canvas.addEventListener('pointermove', at);
      canvas.addEventListener('pointerdown', at);
      canvas.addEventListener('pointerleave', () => { tip.hidden = true; });
      months.append(h('div', { class: 'mos-m' }, h('span', { class: 'mos-l' }, MONTHS_SHORT[m]), canvas));
    }
    wrap.append(h('div', { class: 'mos-year' }, A.years.length > 1 ? h('h4', {}, y) : null, months));
  }
  return wrap;
}

function weekday(A) {
  const cats = [...A.cindex.values()].filter((c) => A.byCat[c.key]).sort((a, b) => A.byCat[b.key] - A.byCat[a.key]);
  if (!cats.length) return h('p', { class: 'muted' }, 'Rien pour l’instant.');
  let sel = cats.find((c) => c.key === sessionStorage.getItem('bth.wdcat')) || cats[0];
  const chart = h('div', { class: 'wd-chart' });
  const select = h('select', { 'aria-label': 'Activité', onchange: (e) => { sel = cats.find((c) => c.key === e.target.value); sessionStorage.setItem('bth.wdcat', sel.key); draw(); } },
    ...cats.map((c) => h('option', { value: c.key, selected: c === sel }, c.label)));
  const order = [1, 2, 3, 4, 5, 6, 0];
  const draw = () => {
    const vals = order.map((d) => (A.byWeekday[d].days ? (A.byWeekday[d].cat[sel.key] || 0) / A.byWeekday[d].days : 0));
    const max = Math.max(...vals, 0.1);
    chart.replaceChildren(...order.map((d, i) => h('div', { class: 'wd-col', 'data-tip': `${DAYS[d]} : ${fmtH(vals[i])} de ${sel.label.toLowerCase()} en moyenne` },
      h('span', { class: 'wd-v' }, fmtH(vals[i])),
      h('div', { class: 'wd-bar' }, h('b', { style: { height: `${(vals[i] / max) * 100}%`, background: sel.color } })),
      h('span', { class: 'ax' }, DAYS[d].slice(0, 3)))));
  };
  draw();
  return h('div', {}, h('div', { class: 'row-end' }, select), chart);
}

function resolutions(A) {
  const list = [...A.res.values()];
  if (!list.length) return h('p', { class: 'muted' }, 'Aucune résolution définie.');
  const monthsAll = [...new Set(list.flatMap((r) => [...r.months.keys()]))].sort();
  return h('div', { class: 'res-stats' }, ...list.map((r) => h('div', { class: 'rs-row' },
    h('span', { class: 'rs-e', title: r.label }, r.emoji),
    h('div', { class: 'rs-main' },
      h('div', { class: 'rs-top' }, h('span', {}, r.label), h('b', {}, `${pct(r.done, r.of)} %`)),
      h('div', { class: 'rs-months' }, ...monthsAll.map((mk) => {
        const m = r.months.get(mk);
        const p = m ? m.done / m.of : 0;
        const [y, mo] = mk.split('-');
        return h('span', { style: { '--p': p }, 'data-tip': `${MONTHS_SHORT[+mo - 1]} ${y} : ${m ? `${m.done}/${m.of} jours` : 'aucun jour'}` });
      }))))));
}

function mealTypes(A) {
  const types = {};
  for (const y of A.years) for (const m of store.config(y).mealTypes) types[m.key] ||= m.label;
  const tone = { M: 1, R: 0.8, L: 0.6, P: 0.45, S: 0.3 };
  const row = (title, counts) => {
    const total = Object.values(counts).reduce((s, x) => s + x, 0);
    const keys = Object.keys(types).filter((k) => counts[k]);
    return h('div', { class: 'mt-row' }, h('span', { class: 'mt-t' }, title),
      h('div', { class: 'hbar' }, ...keys.map((k, i) => h('span', { class: 'mt-seg', style: { flexGrow: counts[k], '--o': tone[k] ?? 1 - i * 0.15 }, 'data-tip': `${types[k]} : ${counts[k]} (${pct(counts[k], total)} %)` }, pct(counts[k], total) >= 9 ? types[k] : ''))));
  };
  return h('div', { class: 'mealtypes' }, row('Déjeuner', A.mealTypes.lunch), row('Dîner', A.mealTypes.dinner));
}

function weightChart(A) {
  const w = A.weights;
  if (w.length < 2) return w.length ? h('p', {}, `Une seule pesée : ${String(w[0].v).replace('.', ',')} kg le ${w[0].date}.`) : h('p', { class: 'muted' }, 'Aucune pesée.');
  const W = 600, H = 160, P = 28;
  const t0 = parseISO(w[0].date).getTime(), t1 = parseISO(w[w.length - 1].date).getTime() || t0 + 1;
  const vs = w.map((x) => x.v); const lo = Math.min(...vs) - 0.5, hi = Math.max(...vs) + 0.5;
  const X = (d) => P + ((parseISO(d).getTime() - t0) / (t1 - t0 || 1)) * (W - 2 * P);
  const Y = (v) => H - P - ((v - lo) / (hi - lo)) * (H - 2 * P);
  const path = w.map((x, i) => `${i ? 'L' : 'M'}${X(x.date).toFixed(1)},${Y(x.v).toFixed(1)}`).join(' ');
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="wchart" role="img" aria-label="Évolution du poids">
    <line x1="${P}" x2="${W - P}" y1="${H - P}" y2="${H - P}" class="axis"/>
    <text x="${P}" y="${Y(hi - 0.5) - 6}" class="lbl">${String(Math.max(...vs)).replace('.', ',')} kg</text>
    <text x="${P}" y="${Y(lo + 0.5) + 14}" class="lbl">${String(Math.min(...vs)).replace('.', ',')} kg</text>
    <path d="${path}" class="line"/>
    ${w.map((x) => `<circle cx="${X(x.date)}" cy="${Y(x.v)}" r="4" class="pt" data-tip="${x.date} : ${String(x.v).replace('.', ',')} kg"/>`).join('')}
  </svg>`;
  return h('div', { html: svg });
}

// ---------- page ----------
export function renderStats(root, { scope }) {
  const years = store.years();
  const nowY = new Date().getFullYear();
  if (!years.length) {
    root.replaceChildren(h('div', { class: 'page' }, h('h1', {}, 'Statistiques'), h('p', { class: 'empty-note' }, 'Pas encore de données. Remplis une journée ou connecte ton dépôt dans Réglages.')));
    return;
  }
  scope = scope === 'all' ? 'all' : +scope || (years.includes(nowY) ? nowY : years[years.length - 1]);
  const A = aggregate(scope);

  const seg = h('div', { class: 'seg scope', role: 'tablist' },
    ...years.map((y) => h('a', { href: `#/stats/${y}`, role: 'tab', 'aria-selected': String(scope === y) }, y)),
    h('a', { href: '#/stats/all', role: 'tab', 'aria-selected': String(scope === 'all') }, 'Depuis toujours'));

  const sleepKey = [...A.cindex.values()].find((c) => /sommeil/i.test(c.label))?.key;
  const tiles = h('div', { class: 'tiles' },
    tile(A.filledDays, 'jours renseignés'),
    tile(A.off, 'jours off'),
    tile(`${pct(A.bf, A.days)} %`, 'avec petit-déjeuner'),
    sleepKey && A.byCat[sleepKey] ? tile(fmtH(A.byCat[sleepKey] / A.filledDays), 'de sommeil par nuit') : null,
    A.weights.length ? tile(`${String(A.weights[A.weights.length - 1].v).replace('.', ',')} kg`, 'dernière pesée') : null);

  const section = (title, body, note) => h('section', { class: 'stat-block' }, h('h2', {}, title), note ? h('p', { class: 'note' }, note) : null, body);

  root.replaceChildren(h('div', { class: 'page stats-page' },
    h('div', { class: 'stats-head' }, h('h1', {}, scope === 'all' ? 'Depuis toujours' : `Mon année ${scope}`), seg),
    tiles,
    section('L’année heure par heure', mosaic(A), 'Un bloc par mois : chaque colonne est un jour, de minuit en haut à 23 h en bas.'),
    h('div', { class: 'two' },
      section('Où passent mes heures', catBars(A), 'Moyenne par jour renseigné.'),
      section('Ma journée type', typicalDay(A), 'Pour chaque heure, la part des jours passée à chaque activité.')),
    section('Mois par mois', monthly(A), 'Heures moyennes par jour ; une colonne pleine fait 24 h.'),
    section('Par jour de la semaine', weekday(A)),
    section('Travail', work(A), 'Jours travaillés : jours de semaine, moins les jours off, jusqu’à aujourd’hui.'),
    section('Résolutions', resolutions(A), 'Part des jours renseignés où la case est cochée, puis mois par mois.'),
    h('div', { class: 'three' },
      section('Lieux', topList(A.loc, 8, ' j')),
      section('Plats', topList(A.dishes, 10, '×')),
      section('Livres, films, séries', topList(A.media, 10, ' j'))),
    h('div', { class: 'two' },
      section('Repas', mealTypes(A)),
      section('Poids', weightChart(A)))));
}

/** Worked days = calendar days (up to today) minus weekends minus days off. */
function work(A) {
  const key = [...A.cindex.values()].find((c) => /travail/i.test(c.label))?.key;
  if (!key) return h('p', { class: 'muted' }, 'Aucune activité dont le nom contient « travail ».');
  const today = todayISO();
  const total = A.byCat[key] || 0;
  let worked = 0, onWorked = 0;
  const byLoc = new Map();
  for (const y of A.years) {
    const map = Object.fromEntries(store.config(y).categories.map((c) => [c.id, normTag(c.label)]));
    for (const d = new Date(y, 0, 1); d.getFullYear() === y; d.setDate(d.getDate() + 1)) {
      const date = iso(d);
      if (date > today) break;
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      const rec = store.getDay(date);
      if (rec?.off) continue;
      worked++;
      if (rec) onWorked += rec.h.filter((id) => id && map[id] === key).length;
      for (const l of rec?.loc.length ? rec.loc : ['Lieu non renseigné']) byLoc.set(l, (byLoc.get(l) || 0) + 1);
    }
  }
  return h('div', {},
    h('div', { class: 'tiles' },
      tile(`${total.toLocaleString('fr-FR')} h`, 'de travail au total'),
      tile(fmtH(A.filledDays ? total / A.filledDays : 0), 'par jour renseigné'),
      tile(worked, 'jours travaillés'),
      tile(fmtH(worked ? onWorked / worked : 0), 'par jour travaillé')),
    h('h3', { class: 'sub' }, 'Jours travaillés par lieu'),
    topList(byLoc, 8, ' j'));
}

function tile(v, label) {
  return h('div', { class: 'tile' }, h('b', {}, v), h('span', {}, label));
}
