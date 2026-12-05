import { store } from './store.js';
import { h, initTooltips, todayISO } from './ui.js';
import { dayEditor } from './day.js';
import { renderTable } from './table.js';
import { renderStats } from './stats.js';
import { renderSettings } from './settings.js';

const app = document.getElementById('app');
let current = null; // {route, params, el}
let lastHash = null;

function parse() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [r, a, b] = parts;
  if (!r || r === 'day') return { route: 'today', params: { date: /^\d{4}-\d\d-\d\d$/.test(a || '') ? a : todayISO() } };
  if (r === 'table') return { route: 'table', params: { year: a, month: b } };
  if (r === 'stats') return { route: 'stats', params: { scope: a } };
  if (r === 'settings') return { route: 'settings', params: { year: a } };
  return { route: 'today', params: { date: todayISO() } };
}

function render() {
  const { route, params } = parse();
  current?.el?.flush?.();
  document.querySelectorAll('.nav a').forEach((a) => a.toggleAttribute('aria-current', a.dataset.route === route));
  if (route === 'today') {
    const ed = dayEditor(params.date, { onNavigate: (d) => { location.hash = d === todayISO() ? '#/' : `#/day/${d}`; } });
    const banner = !store.remote && !store.years().length
      ? h('div', { class: 'banner' }, 'Pour retrouver tes données sur tous tes appareils, ', h('a', { href: '#/settings' }, 'connecte ton dépôt GitHub'), '.')
      : null;
    app.replaceChildren(h('div', { class: 'page today-page' }, banner, ed));
    current = { route, params, el: ed };
  } else {
    ({ table: renderTable, stats: renderStats, settings: renderSettings })[route](app, params);
    current = { route, params, el: null };
  }
  const t = { today: 'Journée', table: 'Tableau', stats: 'Stats', settings: 'Réglages' }[route];
  document.getElementById('appTitle').textContent = t;
  document.title = `${t} – By the hour`;
  if (lastHash !== location.hash) { window.scrollTo(0, 0); lastHash = location.hash; }
}

function paintStatus(st) {
  const pill = document.getElementById('syncPill');
  pill.dataset.state = st.state;
  pill.textContent = st.message.length > 22 ? { error: 'Erreur', offline: 'Hors ligne' }[st.state] || st.message : st.message;
  pill.title = st.message;
}

// Re-render when another device's data arrives, unless the user is typing.
function onRemoteChange(e) {
  if (e.kind !== 'remote' && e.kind !== 'bulk') return;
  const a = document.activeElement;
  const typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
  if (typing || document.querySelector('.sheet-wrap')) { pendingRender = true; return; }
  render();
}
let pendingRender = false;
document.addEventListener('focusout', () => setTimeout(() => {
  if (pendingRender && !document.querySelector('.sheet-wrap') && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) { pendingRender = false; render(); }
}, 300));

async function main() {
  initTooltips();
  await store.init();
  store.on('status', paintStatus);
  store.on('change', onRemoteChange);
  paintStatus(store.status);
  document.getElementById('syncPill').addEventListener('click', () => {
    if (store.remote) store.sync().catch(() => {}); else location.hash = '#/settings';
  });
  window.addEventListener('hashchange', render);
  if (store.remote && !store.years().length) {
    // first launch on this device: fetch everything before showing an (empty) editable day
    app.replaceChildren(h('p', { class: 'loading' }, 'Récupération de tes données…'));
    await store.sync().catch(() => {});
    render();
  } else {
    render();
    if (store.remote) store.sync().catch(() => {});
  }
  // Day rollover: if the app stays open past midnight on "today", move to the new day.
  let day = todayISO();
  setInterval(() => { if (todayISO() !== day) { day = todayISO(); if (parse().route === 'today' && !location.hash.includes('/day/')) render(); } }, 60_000);
}
main();
