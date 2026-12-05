// Bottom sheet to choose the activity of one hour (or a range), then the meal if it is "Repas".
import { store, normTag } from './store.js';
import { h, sheet, tagInput, parseISO, DAYS, inkOn } from './ui.js';

export const hourLabel = (i) => `${i}h-${i + 1}h`;
export const isMealCat = (c) => !!c && /repas|d[ée]jeuner|d[îi]ner/i.test(c.label);

/** Categories ordered for this slot: [suggestion|null, rest...] */
export function rankCategories(cfg, date, hour) {
  const { overall, slot } = store.activityStats();
  const wd = parseISO(date).getDay();
  const key = (c) => normTag(c.label);
  const bySlot = slot.get(`${wd}-${hour}`);
  let suggestion = null;
  if (bySlot) {
    let best = 0;
    for (const c of cfg.categories) { const n = bySlot.get(key(c)) || 0; if (n > best) { best = n; suggestion = c; } }
  }
  const order = new Map(cfg.categories.map((c, i) => [c.id, i]));
  const rest = cfg.categories.filter((c) => c !== suggestion)
    .sort((a, b) => (overall.get(key(b)) || 0) - (overall.get(key(a)) || 0) || order.get(a.id) - order.get(b.id));
  return { suggestion, rest, slotCount: suggestion ? bySlot.get(key(suggestion)) : 0 };
}

/**
 * opts: { date, from, to, cfg, rec, onApply(id|null), onMeal(which, tags) }
 * `rec` is read for the current value and the meal prefill.
 */
export function openHourPicker({ date, from, to = from, cfg, rec, onApply, onMeal }) {
  let lo = Math.min(from, to), hi = Math.max(from, to);
  const spanText = () => (lo === hi ? hourLabel(lo) : `${lo}h-${hi + 1}h`);
  const current = lo === hi ? rec.h[lo] : null;
  const { suggestion, rest } = rankCategories(cfg, date, lo);
  const wd = DAYS[parseISO(date).getDay()];
  const body = h('div', { class: 'picker' });
  const s = sheet(body, { title: spanText() });
  const title = s.panel.querySelector('.sheet-head h2');

  const pick = (c) => {
    onApply(c ? c.id : null, lo, hi);
    if (isMealCat(c) && onMeal) mealStep(c, hi); else s.close();
  };
  const row = (c) => h('button', { type: 'button', class: `pick ${current === c.id ? 'on' : ''}`, onclick: () => pick(c) },
    h('i', { style: { background: c.color } }), h('span', { class: 'pl' }, c.label));

  const dur = h('span', { class: 'dur-v' });
  const setHi = (v) => { hi = Math.max(lo, Math.min(23, v)); dur.textContent = `${hi - lo + 1} h`; title.textContent = spanText(); };
  setHi(hi);
  const duration = h('div', { class: 'dur' }, h('span', {}, 'Durée'),
    h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': 'Une heure de moins', onclick: () => setHi(hi - 1) }, '−'), dur,
    h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': 'Une heure de plus', onclick: () => setHi(hi + 1) }, '+'));

  body.append(...[
    duration,
    suggestion ? h('div', { class: 'pick-sugg' },
      h('p', { class: 'pick-cap' }, `Le plus courant le ${wd} à ${lo}h`),
      h('button', { type: 'button', class: 'pick big', style: { '--c': suggestion.color, '--ink': inkOn(suggestion.color) }, onclick: () => pick(suggestion) },
        h('i'), h('span', { class: 'pl' }, suggestion.label))) : null,
    h('div', { class: 'pick-list' }, ...rest.map((c) => row(c))),
    h('button', { type: 'button', class: 'pick clear', onclick: () => pick(null) }, h('i'), h('span', { class: 'pl' }, 'Vider'))].filter(Boolean));

  function mealStep(cat, hour) {
    let which = hour >= 16 || hour < 5 ? 'dinner' : 'lunch';
    let tags = [...rec[which].tags];
    const input = tagInput({ value: tags, suggestions: () => store.tags('meal'), placeholder: 'Ce que j’ai mangé…', label: 'Repas', onChange: (v) => { tags = v; } });
    const seg = h('div', { class: 'seg full', role: 'radiogroup', 'aria-label': 'Quel repas' });
    const renderSeg = () => seg.replaceChildren(...[['lunch', 'Déjeuner'], ['dinner', 'Dîner']].map(([k, l]) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(which === k),
      onclick: () => { which = k; tags = [...rec[k].tags]; input.setValue(tags); renderSeg(); },
    }, l)));
    renderSeg();
    s.panel.querySelector('.sheet-head h2').textContent = cat.label;
    body.replaceChildren(h('div', { class: 'meal-step' }, seg, input,
      h('div', { class: 'actions end' },
        h('button', { type: 'button', class: 'btn ghost', onclick: () => s.close() }, 'Passer'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => {
          input.querySelector('input').blur(); // turns pending text into a tag
          onMeal(which, tags); s.close();
        } }, 'Enregistrer'))));
    setTimeout(() => input.querySelector('input').focus(), 60);
  }
  return s;
}
