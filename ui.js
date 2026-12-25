// Small DOM helpers and shared widgets.
import { normTag } from './store.js';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sv == null) continue; if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; } }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export const DAYS_SHORT = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
export const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const MONTHS_SHORT = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];

export const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); };
export const todayISO = () => iso(new Date());
export const daysInMonth = (y, m) => new Date(y, m, 0).getDate(); // m: 1-12

/** Readable text color on top of a background color. */
export function inkOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#1d2230';
  const n = parseInt(m[1], 16);
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.36 ? '#161a24' : '#ffffff';
}

export function debounce(fn, ms) {
  let t = null;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => { t = null; fn(...a); }, ms); };
  d.flush = (...a) => { if (t === null) return; clearTimeout(t); t = null; fn(...a); }; // only if something is pending
  return d;
}

export function toast(msg, kind = '') {
  const el = h('div', { class: `toast ${kind}` }, msg);
  document.getElementById('toasts').append(el);
  setTimeout(() => el.classList.add('out'), 2600);
  setTimeout(() => el.remove(), 3000);
}

// ---------- tooltip (hover on desktop, tap on touch) ----------
const tip = () => document.getElementById('tip');
export function initTooltips() {
  const show = (target, x, y) => {
    const t = tip();
    t.textContent = target.dataset.tip;
    t.hidden = false;
    const r = t.getBoundingClientRect();
    const left = Math.min(Math.max(8, x - r.width / 2), window.innerWidth - r.width - 8);
    const top = y - r.height - 14 < 8 ? y + 18 : y - r.height - 14;
    t.style.transform = `translate(${left}px, ${top}px)`;
  };
  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest('[data-tip]');
    if (el && e.pointerType === 'mouse') show(el, e.clientX, e.clientY);
  });
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest('[data-tip]');
    if (el && e.pointerType === 'mouse') show(el, e.clientX, e.clientY);
    else if (e.pointerType === 'mouse') tip().hidden = true;
  });
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('[data-tip]');
    if (el && e.pointerType !== 'mouse' && !el.closest('.no-tap-tip')) show(el, e.clientX, e.clientY);
    else tip().hidden = true;
  });
  document.addEventListener('scroll', () => { tip().hidden = true; }, true);
}

// ---------- bottom sheet ----------
export function sheet(content, { title, onClose, wide } = {}) {
  const close = () => { wrap.classList.add('closing'); setTimeout(() => wrap.remove(), 180); document.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const panel = h('div', { class: `sheet ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Fenêtre' },
    h('div', { class: 'sheet-head' }, h('h2', {}, title || ''), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Fermer', onclick: close }, '✕')),
    h('div', { class: 'sheet-body' }, content));
  const wrap = h('div', { class: 'sheet-wrap', onclick: (e) => { if (e.target === wrap) close(); } }, panel);
  document.body.append(wrap);
  document.addEventListener('keydown', onKey);
  return { close, panel };
}

// ---------- tag input ----------
/**
 * Free-text tag field. Typing shows existing tags of the pool that start like the text;
 * Enter / comma / leaving the field turns the text into a tag (created if new).
 */
export function tagInput({ value = [], suggestions, onChange, placeholder = 'Ajouter…', label }) {
  let tags = [...value];
  let active = -1;
  const chips = h('div', { class: 'chips' });
  const input = h('input', { class: 'tag-text', type: 'text', placeholder, 'aria-label': label || placeholder, autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'done' });
  const list = h('div', { class: 'suggest', role: 'listbox', hidden: true });
  const root = h('div', { class: 'tag-input' }, chips, input, list);

  const commit = () => onChange([...tags]);
  const renderChips = () => {
    chips.replaceChildren(...tags.map((t, i) => h('span', { class: 'chip' }, t,
      h('button', { type: 'button', class: 'chip-x', 'aria-label': `Retirer ${t}`, onclick: (e) => { e.stopPropagation(); tags.splice(i, 1); renderChips(); commit(); } }, '×'))));
  };
  const add = (t) => {
    t = t.replace(/\s+/g, ' ').trim();
    if (!t) return;
    // reuse the existing spelling if the tag already exists in the pool
    const existing = suggestions().find((s) => s.key === normTag(t));
    const label = existing ? existing.label : t;
    if (!tags.some((x) => normTag(x) === normTag(label))) { tags.push(label); renderChips(); commit(); }
  };
  const matches = () => {
    const q = normTag(input.value);
    if (!q) return [];
    const taken = new Set(tags.map(normTag));
    const all = suggestions().filter((s) => !taken.has(s.key));
    const starts = all.filter((s) => s.key.startsWith(q));
    const words = all.filter((s) => !s.key.startsWith(q) && s.key.split(/[\s/'’-]+/).some((w) => w.startsWith(q)));
    return [...starts, ...words].slice(0, 8);
  };
  // A suggestion is chosen on pointerup (click as a fallback, e.g. keyboard). On iOS the field
  // loses focus before the click: `picking` tells the blur handler not to turn the typed
  // letters into a tag in the meantime.
  let picking = null;
  const choose = (label) => { picking = null; add(label); input.value = ''; renderList(); input.focus(); };
  const option = (cls, label, ...content) => {
    const b = h('button', { type: 'button', class: cls, role: 'option' }, ...content);
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); picking = label; });
    b.addEventListener('pointerup', () => { if (picking === label) choose(label); });
    b.addEventListener('pointercancel', () => { picking = null; });
    b.addEventListener('click', () => { if (picking === label || picking === null) { if (list.hidden) return; choose(label); } });
    return b;
  };
  const renderList = () => {
    const m = matches();
    const q = input.value.trim();
    if (!q) { list.hidden = true; return; }
    const exact = m.some((s) => s.key === normTag(q));
    active = Math.min(active, m.length - 1);
    list.replaceChildren(...[
      ...m.map((s, i) => option(`sug ${i === active ? 'on' : ''}`, s.label, h('span', {}, s.label), h('span', { class: 'n' }, s.count))),
      exact ? null : option(`sug new ${active === -1 ? 'on' : ''}`, q, h('span', {}, `Créer « ${q} »`))].filter(Boolean));
    list.hidden = false;
  };
  input.addEventListener('input', () => { active = -1; renderList(); });
  input.addEventListener('keydown', (e) => {
    const m = matches();
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, m.length - 1); renderList(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, -1); renderList(); }
    else if (e.key === 'Enter' || e.key === ',' || (e.key === 'Tab' && input.value.trim())) {
      if (!input.value.trim()) return;
      e.preventDefault();
      add(active >= 0 && m[active] ? m[active].label : input.value);
      input.value = ''; active = -1; renderList();
    } else if (e.key === 'Backspace' && !input.value && tags.length) { tags.pop(); renderChips(); commit(); }
    else if (e.key === 'Escape') { list.hidden = true; }
  });
  input.addEventListener('blur', () => setTimeout(() => {
    if (picking !== null || document.activeElement === input) return; // a suggestion is being chosen, or focus came back
    if (input.value.trim()) { add(input.value); input.value = ''; }
    list.hidden = true;
  }, 200));
  root.addEventListener('click', (e) => { if (e.target === root || e.target === chips) input.focus(); });
  renderChips();
  root.setValue = (v) => { tags = [...v]; renderChips(); };
  root.commitText = () => { if (input.value.trim()) { add(input.value); input.value = ''; } list.hidden = true; }; // pending letters become a tag now
  return root;
}

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
