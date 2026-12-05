// Month table: one month at a time, every cell editable.
import { store, emptyDay } from './store.js';
import { h, DAYS_SHORT, MONTHS, pad, parseISO, daysInMonth, todayISO, inkOn, sheet } from './ui.js';
import { dayEditor, catMap } from './day.js';
import { CHEV_L, CHEV_R } from './icons.js';
import { openHourPicker, hourLabel } from './picker.js';

export function renderTable(root, { year, month }) {
  const now = new Date();
  year = +year || now.getFullYear();
  month = +month || now.getMonth() + 1;
  const go = (y, m) => { location.hash = `#/table/${y}/${pad(m)}`; };

  const years = [...new Set([...store.years(), now.getFullYear(), year])].sort();
  const cfg = store.config(year);
  const cats = catMap(cfg);

  const yearSel = h('select', { 'aria-label': 'Année', onchange: (e) => go(+e.target.value, month) },
    ...years.map((y) => h('option', { value: y, selected: y === year }, y)));
  const monthSel = h('select', { 'aria-label': 'Mois', onchange: (e) => go(year, +e.target.value) },
    ...MONTHS.map((m, i) => h('option', { value: i + 1, selected: i + 1 === month }, m)));
  const prev = () => (month === 1 ? go(year - 1, 12) : go(year, month - 1));
  const next = () => (month === 12 ? go(year + 1, 1) : go(year, month + 1));

  const toolbar = h('div', { class: 'toolbar' },
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Mois précédent', onclick: prev, html: CHEV_L }),
    monthSel, yearSel,
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Mois suivant', onclick: next, html: CHEV_R }));

  // ----- month summary bar -----
  const n = daysInMonth(year, month);
  const dates = Array.from({ length: n }, (_, i) => `${year}-${pad(month)}-${pad(i + 1)}`);
  const recs = Object.fromEntries(dates.map((d) => [d, store.getDay(d)]));
  const totals = {};
  let filled = 0;
  for (const r of Object.values(recs)) if (r) r.h.forEach((v) => { if (v) { totals[v] = (totals[v] || 0) + 1; filled++; } });
  const order = cfg.categories.map((c) => c.id).filter((id) => totals[id]);
  const summary = h('div', { class: 'month-sum' }, filled
    ? h('div', { class: 'hbar big' }, ...order.map((id) => h('span', { style: { flexGrow: totals[id], background: cats[id].color }, 'data-tip': `${cats[id].label} : ${totals[id]} h (${Math.round((totals[id] / filled) * 100)} %)` })))
    : h('div', { class: 'hbar big' }, h('span', { class: 'rest', style: { flexGrow: 1 } })));

  // ----- table -----
  const extra = cfg.extraFields;
  const head = h('tr', {},
    h('th', { class: 'sticky' }, 'Jour'), h('th', { title: 'Jour off' }, 'Off'), h('th', {}, 'Lieu'),
    ...Array.from({ length: 24 }, (_, i) => h('th', { class: 'hh' }, pad(i))),
    h('th', { title: 'Petit-déjeuner' }, '🥐'), h('th', {}, 'Déjeuner'), h('th', {}, 'Dîner'), h('th', {}, '🎬📖'),
    h('th', { title: 'Kiff du jour' }, '🚀'), h('th', { title: 'Appris' }, '👨‍🎓'), h('th', { title: 'Kiff à deux' }, '❤️'), h('th', {}, 'Poids'),
    ...extra.map((f) => h('th', {}, f.label)),
    ...cfg.resolutions.map((r) => h('th', { title: r.label, class: 'res-h' }, r.emoji)));

  const today = todayISO();
  const rows = dates.map((date) => {
    const r = recs[date];
    const d = parseISO(date);
    const we = d.getDay() === 0 || d.getDay() === 6;
    const edit = () => openDay(date, () => renderTable(root, { year, month }));
    const textCell = (v, cls = '') => h('td', { class: `txt ${cls}`, title: v || '', onclick: edit }, v || '');
    const meal = (m) => h('td', { class: 'txt meal-c', onclick: edit, title: m?.tags.join(' / ') || '' },
      m?.t ? h('b', { class: 'mt' }, m.t) : null, m?.tags.join(' / ') || '');
    const check = (on, set, label) => h('td', { class: 'chk' }, h('button', { type: 'button', class: 'cbox', 'aria-pressed': String(!!on), 'aria-label': label, onclick: set }));
    const update = (fn) => { const cur = store.getDay(date) || emptyDay(); fn(cur); store.setDay(date, cur); renderTable(root, { year, month }); };

    return h('tr', { class: `${we ? 'we' : ''} ${date === today ? 'today' : ''} ${r ? '' : 'blank'}` },
      h('th', { class: 'sticky dcell', scope: 'row' }, h('button', { type: 'button', class: 'dbtn', onclick: edit }, h('span', { class: 'dw' }, DAYS_SHORT[d.getDay()]), h('span', { class: 'dd' }, pad(d.getDate())))),
      check(r?.off, () => update((c) => { c.off = !c.off; }), `Jour off le ${date}`),
      textCell(r?.loc.join(', '), 'loc'),
      ...Array.from({ length: 24 }, (_, i) => {
        const c = cats[r?.h[i]];
        return h('td', { class: `hc ${c ? '' : 'empty'}` }, h('button', {
          type: 'button', class: 'hbtn', style: c ? { background: c.color, color: inkOn(c.color) } : null,
          'aria-label': `${date} ${hourLabel(i)} : ${c ? c.label : 'vide'}`,
          onclick: () => openHourPicker({ date, from: i, cfg, rec: r || emptyDay(),
            onApply: (id, lo, hi) => update((cur) => { for (let k = lo; k <= hi; k++) cur.h[k] = id; }),
            onMeal: (which, tags) => update((cur) => { cur[which].tags = tags; }) }),
        }, c ? (c.short || c.label).slice(0, 3) : ''));
      }),
      check(r?.bf, () => update((c) => { c.bf = !c.bf; }), `Petit-déjeuner le ${date}`),
      meal(r?.lunch), meal(r?.dinner),
      textCell(r?.media.join(' / ')), textCell(r?.kiff, 'long'), textCell(r?.learn, 'long'), textCell(r?.couple, 'long'),
      textCell(r?.weight != null ? String(r.weight).replace('.', ',') : '', 'num'),
      ...extra.map((f) => textCell(r?.x[f.id])),
      ...cfg.resolutions.map((rs) => check(r?.res[rs.id], () => update((c) => { if (c.res[rs.id]) delete c.res[rs.id]; else c.res[rs.id] = true; }), `${rs.label} le ${date}`)));
  });

  const table = h('div', { class: 'table-wrap' }, h('table', { class: 'month' }, h('thead', {}, head), h('tbody', {}, rows)));
  // keep the scroll position when re-rendering after an edit
  const old = root.querySelector('.table-wrap');
  const keep = old && root.dataset.tableKey === `${year}-${month}` ? { x: old.scrollLeft, y: old.scrollTop, wy: window.scrollY } : null;
  root.replaceChildren(h('div', { class: 'page table-page' }, toolbar, summary, table));
  root.dataset.tableKey = `${year}-${month}`;
  if (keep) { table.scrollLeft = keep.x; table.scrollTop = keep.y; window.scrollTo(0, keep.wy); }
  else if (year === new Date().getFullYear() && month === new Date().getMonth() + 1) {
    requestAnimationFrame(() => table.querySelector('tr.today')?.scrollIntoView({ block: 'center' }));
  }
}

export function openDay(date, onClose) {
  let ed;
  const body = h('div');
  const mount = (d) => {
    ed?.flush();
    ed = dayEditor(d, { compact: true, onNavigate: (nd) => { mount(nd); } });
    body.replaceChildren(ed);
  };
  mount(date);
  sheet(body, { title: 'Modifier la journée', wide: true, onClose: () => { ed?.flush(); onClose?.(); } });
}
