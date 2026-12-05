// CSV export (one row per day, opens in Numbers / Excel) and JSON backup.
import { store } from './store.js';
import { pad, DAYS, parseISO, download } from './ui.js';

const esc = (v) => {
  const s = v == null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function exportCSV(year) {
  const years = year === 'all' ? store.years() : [year];
  const rows = [];
  // Columns of the latest config; resolutions/extras of other years are matched by label.
  const cfgs = years.map((y) => store.config(y));
  const resCols = [...new Map(cfgs.flatMap((c) => c.resolutions).map((r) => [r.emoji + r.label, r])).values()];
  const extraCols = [...new Map(cfgs.flatMap((c) => c.extraFields).map((f) => [f.label, f])).values()];
  rows.push(['Date', 'Jour', 'Off', 'Lieu', ...Array.from({ length: 24 }, (_, i) => `${pad(i)}h`), 'Petit-déj',
    'Déj type', 'Déjeuner', 'Dîner type', 'Dîner', 'Livres/films', 'Kiff du jour', 'Appris', 'Kiff à deux', 'Poids',
    ...extraCols.map((f) => f.label), ...resCols.map((r) => `${r.emoji} ${r.label}`)]);
  for (const y of years) {
    const cfg = store.config(y);
    const cat = Object.fromEntries(cfg.categories.map((c) => [c.id, c.label]));
    const mt = Object.fromEntries(cfg.mealTypes.map((m) => [m.key, m.label]));
    for (const { date, rec: r } of store.days(y)) {
      rows.push([date, DAYS[parseISO(date).getDay()], r.off ? 1 : 0, r.loc.join(' / '), ...r.h.map((v) => (v ? cat[v] || v : '')),
        r.bf ? 1 : 0, mt[r.lunch.t] || r.lunch.t, r.lunch.tags.join(' / '), mt[r.dinner.t] || r.dinner.t, r.dinner.tags.join(' / '),
        r.media.join(' / '), r.kiff, r.learn, r.couple, r.weight == null ? '' : String(r.weight).replace('.', ','),
        ...extraCols.map((f) => { const own = cfg.extraFields.find((x) => x.label === f.label); return own ? r.x[own.id] || '' : ''; }),
        ...resCols.map((rc) => { const own = cfg.resolutions.find((x) => x.emoji + x.label === rc.emoji + rc.label); return own && r.res[own.id] ? 1 : 0; })]);
    }
  }
  // ";" + BOM: what French-locale Excel expects; Numbers detects it too.
  const csv = '﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n');
  download(`by-the-hour-${year}.csv`, csv, 'text/csv;charset=utf-8');
}

export function exportJSON() {
  download(`by-the-hour-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(store.exportAll(), null, 1), 'application/json');
}
