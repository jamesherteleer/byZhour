// The day editor: used full-page on "Aujourd'hui" and inside a sheet from the month table.
import { store, emptyDay, dayHasContent } from './store.js';
import { CHEV_L, CHEV_R } from './icons.js';
import { openHourPicker, hourLabel } from './picker.js';
import { h, DAYS, MONTHS, parseISO, addDays, todayISO, inkOn, debounce, tagInput } from './ui.js';


export function catMap(cfg) {
  return Object.fromEntries(cfg.categories.map((c) => [c.id, c]));
}

// direction of the last day change (1 = next, -1 = previous), so the new day slides in from that side
let slideDir = 0;

export function dayEditor(date, { onNavigate: navigate, compact = false } = {}) {
  const onNavigate = navigate && ((d) => { slideDir = d > date ? 1 : d < date ? -1 : 0; navigate(d); });
  const year = +date.slice(0, 4);
  const cfg = store.config(year);
  const cats = catMap(cfg);
  const existing = store.getDay(date);
  const rec = existing || emptyDay();
  if (!existing) rec.loc = [...store.previousLocation(date)]; // pre-filled, saved with the first edit

  const save = () => { store.setDay(date, rec); };
  const mealInputs = {};
  const saveSoon = debounce(save, 500);

  // ---------- header ----------
  const d = parseISO(date);
  const dateInput = h('input', { type: 'date', class: 'date-picker', value: date, 'aria-label': 'Choisir une date',
    onchange: (e) => e.target.value && onNavigate?.(e.target.value) });
  const head = h('header', { class: `day-head ${compact ? 'compact' : ''}` },
    onNavigate ? h('button', { class: 'icon-btn nav-day', type: 'button', 'aria-label': 'Jour précédent', onclick: () => onNavigate(addDays(date, -1)), html: CHEV_L }) : null,
    h('div', { class: 'day-title' },
      h('span', { class: 'wd' }, DAYS[d.getDay()]),
      h('span', { class: 'dn' }, d.getDate()),
      h('span', { class: 'mo' }, `${MONTHS[d.getMonth()]} ${d.getFullYear()}`),
      onNavigate ? dateInput : null),
    onNavigate ? h('button', { class: 'icon-btn nav-day', type: 'button', 'aria-label': 'Jour suivant', onclick: () => onNavigate(addDays(date, 1)), html: CHEV_R }) : null);

  // ---------- hours ----------
  const cells = [];
  const grid = h('div', { class: 'hgrid', 'aria-label': 'Heures de la journée' });
  const paintCell = (i) => {
    const c = cats[rec.h[i]];
    const el = cells[i];
    el.classList.toggle('empty', !rec.h[i]);
    el.style.setProperty('--c', c ? c.color : 'transparent');
    el.style.setProperty('--ink', c ? inkOn(c.color) : 'var(--muted)');
    el.querySelector('.lab').textContent = c ? (c.short || c.label) : rec.h[i] ? '?' : '';
    el.setAttribute('aria-label', `${hourLabel(i)} : ${c ? c.label : 'vide'}`);
  };
  for (let i = 0; i < 24; i++) {
    const el = h('button', { type: 'button', class: 'hcell', 'data-h': i }, h('span', { class: 'hr' }, hourLabel(i)), h('span', { class: 'lab' }));
    cells.push(el); grid.append(el);
  }
  cells.forEach((_, i) => paintCell(i));

  // Tap an hour to choose its activity. Several hours: long-press then slide (touch) or drag (mouse),
  // or extend the duration inside the picker.
  let sel = null, touch = null, lpTimer = null;
  const cellAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('.hcell');
  const showSel = () => cells.forEach((el, i) => el.classList.toggle('sel', !!sel && i >= Math.min(sel.from, sel.to) && i <= Math.max(sel.from, sel.to)));
  const applyRange = (from, to, id) => {
    for (let i = Math.min(from, to); i <= Math.max(from, to); i++) { rec.h[i] = id; paintCell(i); }
    save(); renderSummary();
  };
  const openPicker = (from, to) => openHourPicker({
    date, from, to, cfg, rec,
    onApply: (id, lo, hi) => applyRange(lo, hi, id),
    onMeal: (which, tags) => { rec[which].tags = tags; mealInputs[which]?.setValue(tags); save(); },
  });
  const finish = () => { if (!sel) return; const { from, to } = sel; sel = null; showSel(); openPicker(from, to); };
  const extend = (el) => { if (sel && el && grid.contains(el)) { sel.to = +el.dataset.h; showSel(); } };

  grid.addEventListener('touchstart', (e) => {
    const el = e.target.closest('.hcell');
    if (!el || e.touches.length > 1) return;
    const t = e.touches[0];
    touch = { i: +el.dataset.h, x: t.clientX, y: t.clientY, moved: false };
    lpTimer = setTimeout(() => { sel = { from: touch.i, to: touch.i }; showSel(); navigator.vibrate?.(8); }, 320);
  }, { passive: true });
  grid.addEventListener('touchmove', (e) => {
    if (!touch) return;
    const t = e.touches[0];
    if (sel) { e.preventDefault(); extend(cellAt(t.clientX, t.clientY)); return; } // selecting: no scroll
    if (Math.hypot(t.clientX - touch.x, t.clientY - touch.y) > 8) { clearTimeout(lpTimer); touch.moved = true; } // scrolling
  }, { passive: false });
  grid.addEventListener('touchend', (e) => {
    clearTimeout(lpTimer);
    if (sel) { e.preventDefault(); finish(); }
    else if (touch && !touch.moved) { e.preventDefault(); openPicker(touch.i, touch.i); }
    touch = null;
  });
  grid.addEventListener('touchcancel', () => { clearTimeout(lpTimer); sel = null; touch = null; showSel(); });
  grid.addEventListener('mousedown', (e) => {
    const el = e.target.closest('.hcell');
    if (!el || e.button !== 0) return;
    e.preventDefault();
    sel = { from: +el.dataset.h, to: +el.dataset.h }; showSel();
    const move = (ev) => extend(ev.target.closest?.('.hcell'));
    const up = () => { grid.removeEventListener('mouseover', move); window.removeEventListener('mouseup', up); finish(); };
    grid.addEventListener('mouseover', move);
    window.addEventListener('mouseup', up);
  });
  grid.addEventListener('click', (e) => { // keyboard (Enter / Space)
    const el = e.target.closest('.hcell');
    if (el && e.detail === 0) openPicker(+el.dataset.h, +el.dataset.h);
  });

  const summary = h('div', { class: 'hsummary' });
  const renderSummary = () => {
    const count = {};
    rec.h.forEach((v) => { if (v) count[v] = (count[v] || 0) + 1; });
    const filled = rec.h.filter(Boolean).length;
    const ids = Object.keys(count).sort((a, b) => count[b] - count[a]);
    summary.replaceChildren(
      h('div', { class: 'hbar', 'aria-hidden': 'true' }, ...ids.map((id) => h('span', { style: { flexGrow: count[id], background: cats[id]?.color || 'var(--line)' } })),
        filled < 24 ? h('span', { class: 'rest', style: { flexGrow: 24 - filled } }) : null),
      h('p', { class: 'hlegend' }, filled ? ids.map((id) => h('span', {}, h('i', { style: { background: cats[id]?.color } }), `${cats[id]?.short || '?'} ${count[id]} h`)) : 'Touche une heure, ou glisse sur plusieurs, pour choisir l’activité.',
        filled && filled < 24 ? h('span', { class: 'muted' }, `${24 - filled} h à remplir`) : null));
  };
  renderSummary();

  const copyPrev = h('button', { type: 'button', class: 'link-btn', onclick: () => {
    const prev = store.getDay(addDays(date, -1));
    if (!prev || !prev.h.some(Boolean)) return;
    let n = 0;
    prev.h.forEach((v, i) => { if (!rec.h[i] && v) { rec.h[i] = v; n++; } });
    if (n) { cells.forEach((_, i) => paintCell(i)); renderSummary(); save(); }
  } }, 'Compléter les cases vides avec la veille');

  const hoursSection = h('section', { class: 'block hours' }, grid, summary, h('div', { class: 'row-end' }, copyPrev));

  // ---------- quick facts ----------
  const toggle = (labelText, key) => {
    const b = h('button', { type: 'button', class: 'toggle', 'aria-pressed': String(!!rec[key]), onclick: () => {
      rec[key] = !rec[key]; b.setAttribute('aria-pressed', String(rec[key])); save();
    } }, labelText);
    return b;
  };
  const facts = h('section', { class: 'block facts' },
    h('div', { class: 'toggles' }, toggle('Jour off', 'off'), toggle('🥐 Petit-déj', 'bf')));
  const where = h('div', { class: 'field inline where' }, h('span', { class: 'flabel' }, 'Où j’étais'),
    tagInput({ value: rec.loc, suggestions: () => store.tags('loc'), placeholder: 'Ville, lieu…', label: 'Où j’étais',
      onChange: (v) => { rec.loc = v; save(); } }));

  // ---------- meals ----------
  const mealBlock = (title, key) => {
    const seg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': `Type de ${title}` });
    const renderSeg = () => seg.replaceChildren(...cfg.mealTypes.map((m) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(rec[key].t === m.key), title: m.label,
      onclick: () => { rec[key].t = rec[key].t === m.key ? '' : m.key; renderSeg(); save(); },
    }, m.label)));
    renderSeg();
    mealInputs[key] = tagInput({ value: rec[key].tags, suggestions: () => store.tags('meal'), placeholder: 'Plat…', label: title, onChange: (v) => { rec[key].tags = v; save(); } });
    return field(title, h('div', { class: 'meal' }, seg, mealInputs[key]));
  };
  const meals = h('section', { class: 'block meals' }, mealBlock('🍽️ Déjeuner', 'lunch'), mealBlock('🍽️ Dîner', 'dinner'));

  // ---------- media + journal ----------
  const area = (title, key, placeholder) => {
    const t = h('textarea', { rows: 2, placeholder, 'aria-label': title });
    t.value = rec[key] || '';
    const grow = () => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };
    t.addEventListener('input', () => { rec[key] = t.value; grow(); saveSoon(); });
    t.addEventListener('blur', () => saveSoon.flush());
    requestAnimationFrame(grow);
    return field(title, t);
  };
  const journal = h('section', { class: 'block journal' },
    field('🎬📖 Livres, films, séries', tagInput({ value: rec.media, suggestions: () => store.tags('media'), placeholder: 'Titre…', label: 'Livres et films',
      onChange: (v) => { rec.media = v; save(); } })),
    area('🚀 Mon kiff du jour', 'kiff', 'Le meilleur moment…'),
    area('👨‍🎓 Ce que j’ai appris', 'learn', 'Une chose apprise aujourd’hui…'),
    area('❤️ Kiff à deux', 'couple', 'Un moment ensemble…'));

  // ---------- resolutions ----------
  const resBlock = cfg.resolutions.length ? h('section', { class: 'block res' },
    h('h3', {}, 'Résolutions'),
    h('div', { class: 'res-grid', style: { gridTemplateColumns: `repeat(${cfg.resolutions.length}, minmax(0, 1fr))` } }, ...cfg.resolutions.map((r) => {
      const b = h('button', { type: 'button', class: 'res-btn', 'aria-pressed': String(!!rec.res[r.id]), title: r.label, 'aria-label': r.label, onclick: () => {
        rec.res[r.id] = !rec.res[r.id]; if (!rec.res[r.id]) delete rec.res[r.id];
        b.setAttribute('aria-pressed', String(!!rec.res[r.id])); save();
      } }, h('span', { class: 'emo' }, r.emoji));
      return b;
    }))) : null;

  // ---------- body + extras ----------
  const weight = h('input', { type: 'number', inputmode: 'decimal', step: '0.1', min: '20', max: '300', placeholder: '—', 'aria-label': 'Poids', value: rec.weight ?? '' });
  weight.addEventListener('change', () => { const v = parseFloat(String(weight.value).replace(',', '.')); rec.weight = Number.isFinite(v) ? v : null; save(); });
  const extras = h('section', { class: 'block extras' },
    field('Poids', h('div', { class: 'unit' }, weight, h('span', {}, 'kg'))),
    ...cfg.extraFields.map((f) => {
      const inp = h('input', { type: 'text', 'aria-label': f.label, value: rec.x[f.id] || '' });
      inp.addEventListener('input', () => { if (inp.value) rec.x[f.id] = inp.value; else delete rec.x[f.id]; saveSoon(); });
      inp.addEventListener('blur', () => saveSoon.flush());
      return field(f.label, inp);
    }));

  const root = h('div', { class: `day ${compact ? 'compact' : ''} ${slideDir > 0 ? 'from-next' : slideDir < 0 ? 'from-prev' : ''}` }, head, where, hoursSection,
    h('div', { class: 'day-cols' },
      h('div', { class: 'col' }, facts, meals, extras),
      h('div', { class: 'col' }, journal, resBlock)));
  slideDir = 0;

  // Swipe left / right on the day = next / previous day.
  // Ignored when it starts on a field, a horizontally scrolling control, near the screen edges
  // (system gestures), or while hours are being selected with a long press.
  if (onNavigate) {
    let sw = null;
    const reset = () => {
      root.style.transition = 'transform 0.2s, opacity 0.2s';
      root.style.transform = ''; root.style.opacity = '';
      setTimeout(() => { root.style.transition = ''; }, 220);
    };
    root.addEventListener('touchstart', (e) => {
      sw = null;
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
      if (e.target.closest('input, textarea, select, .seg, .suggest')) return;
      sw = { x: t.clientX, y: t.clientY, dx: 0, axis: null };
    }, { passive: true });
    root.addEventListener('touchmove', (e) => {
      if (!sw || sel) return;
      const t = e.touches[0];
      const dx = t.clientX - sw.x, dy = t.clientY - sw.y;
      if (!sw.axis && Math.hypot(dx, dy) > 10) sw.axis = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y';
      if (sw.axis !== 'x') return;
      e.preventDefault(); // horizontal: the page must not scroll
      sw.dx = dx;
      root.style.transform = `translateX(${dx * 0.5}px)`;
      root.style.opacity = String(1 - Math.min(Math.abs(dx) / 700, 0.35));
    }, { passive: false });
    const end = () => {
      if (!sw) return;
      const { dx, axis } = sw;
      sw = null;
      if (axis === 'x' && Math.abs(dx) > 70) onNavigate(addDays(date, dx < 0 ? 1 : -1));
      else if (axis === 'x') reset();
    };
    root.addEventListener('touchend', end);
    root.addEventListener('touchcancel', () => { if (sw?.axis === 'x') reset(); sw = null; });
  }

  root.flush = () => saveSoon.flush();
  root.hasContent = () => dayHasContent(rec);
  return root;
}

function field(label, control) {
  // a <div>, not a <label>: a label would forward clicks to the first button inside (e.g. a chip's ×)
  return h('div', { class: 'field' }, h('span', { class: 'flabel' }, label), control);
}
