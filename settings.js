// Settings: sync connection, per-year customisation, tag clean-up, export/import.
import { store, normTag } from './store.js';
import { h, toast, inkOn, sheet, parseISO, DAYS, MONTHS } from './ui.js';
import { exportCSV, exportJSON } from './export.js';

const uid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function renderSettings(root, { year }) {
  const nowY = new Date().getFullYear();
  const known = store.configYears();
  year = +year || (known.includes(nowY) ? nowY : known[known.length - 1] || nowY);
  root.replaceChildren(h('div', { class: 'page settings-page' },
    syncSection(),
    yearSection(year),
    tagSection(),
    dataSection()));
}

// ---------- sync ----------
function syncSection() {
  const s = store.settings;
  const inp = (name, attrs) => { const i = h('input', { type: 'text', name, value: s[name] || '', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', ...attrs }); return i; };
  const owner = inp('owner', { placeholder: 'ton-pseudo' });
  const repo = inp('repo', { placeholder: 'by-the-hour-data' });
  const branch = inp('branch', { placeholder: 'main' });
  const token = inp('token', { type: 'password', placeholder: s.token ? '•••••••• (enregistré)' : 'github_pat_…', value: '' });
  const status = h('p', { class: 'sync-status' });
  const paint = () => {
    const st = store.status;
    status.textContent = store.remote
      ? `${st.message}${st.last ? ` — dernière synchro à ${st.last.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : ''}`
      : 'Pas connecté : les données restent sur cet appareil.';
    status.dataset.state = st.state;
  };
  paint();
  const off = store.on('status', paint);
  const obs = new MutationObserver(() => { if (!status.isConnected) { off(); obs.disconnect(); } });
  obs.observe(document.getElementById('app'), { childList: true });

  const connect = async (e) => {
    e.preventDefault();
    const next = { ...s, owner: owner.value.trim(), repo: repo.value.trim(), branch: branch.value.trim() || 'main', token: token.value.trim() || s.token };
    if (!next.owner || !next.repo || !next.token) { toast('Renseigne le compte, le dépôt et le token.', 'err'); return; }
    btn.disabled = true; btn.textContent = 'Vérification…';
    try {
      const info = await store.testConnection(next);
      if (!info.private) toast('Attention : ce dépôt est public, tes données seraient visibles par tous.', 'err');
      store.saveSettings(next);
      await store.sync();
      toast(`Connecté à ${info.fullName}`);
      token.value = ''; token.placeholder = '•••••••• (enregistré)';
    } catch (err) {
      toast(err.message, 'err');
    } finally { btn.disabled = false; btn.textContent = 'Connecter et synchroniser'; }
  };
  const btn = h('button', { type: 'submit', class: 'btn primary' }, 'Connecter et synchroniser');

  return h('section', { class: 'set-block' },
    h('h2', {}, 'Synchronisation GitHub'),
    h('p', { class: 'note' }, 'Tes données vivent dans un dépôt privé. Chaque appareil s’y connecte avec un token limité à ce seul dépôt (Contents : lecture et écriture). Le token reste dans ce navigateur.'),
    h('form', { class: 'form-grid', onsubmit: connect },
      h('label', {}, h('span', {}, 'Compte GitHub'), owner),
      h('label', {}, h('span', {}, 'Dépôt de données'), repo),
      h('label', {}, h('span', {}, 'Branche'), branch),
      h('label', {}, h('span', {}, 'Token'), token),
      h('div', { class: 'actions' }, btn,
        store.remote ? h('button', { type: 'button', class: 'btn', onclick: () => store.sync().then(() => toast('Synchronisé')).catch((e) => toast(e.message, 'err')) }, 'Synchroniser maintenant') : null,
        store.remote ? h('button', { type: 'button', class: 'btn ghost', onclick: () => { store.saveSettings({ ...s, token: '' }); toast('Token retiré de cet appareil'); location.reload(); } }, 'Déconnecter cet appareil') : null)),
    status);
}

// ---------- year customisation ----------
function yearSection(year) {
  const known = store.configYears();
  const next = Math.max(new Date().getFullYear(), ...known) + 1;
  const years = [...new Set([...known, year])].sort();
  const draft = JSON.parse(JSON.stringify(store.config(year)));
  const exists = store.hasConfig(year);
  const usage = { cat: {}, res: {}, x: {} };
  for (const { rec } of store.days(year)) {
    rec.h.forEach((v) => { if (v) usage.cat[v] = (usage.cat[v] || 0) + 1; });
    for (const k in rec.res) if (rec.res[k]) usage.res[k] = (usage.res[k] || 0) + 1;
    for (const k in rec.x) if (rec.x[k]) usage.x[k] = (usage.x[k] || 0) + 1;
  }

  const body = h('div');
  const saveBtn = h('button', { type: 'button', class: 'btn primary', disabled: exists, onclick: async () => {
    if (draft.categories.some((c) => !c.label.trim())) { toast('Chaque activité a besoin d’un nom.', 'err'); return; }
    await store.setConfig(year, draft);
    saveBtn.disabled = true; saveBtn.textContent = 'Enregistré'; saveBtn.parentNode?.classList.remove('dirty'); toast(`Personnalisation ${year} enregistrée`);
  } }, exists ? 'Enregistré' : `Créer ${year}`);
  const dirty = () => { saveBtn.disabled = false; saveBtn.textContent = 'Enregistrer les changements'; saveBtn.parentNode?.classList.add('dirty'); };

  const move = (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; dirty(); render(); };
  const del = (arr, i, used, what) => (e) => {
    const b = e.currentTarget;
    if (used && !b.dataset.armed) { b.dataset.armed = '1'; b.textContent = `Supprimer quand même (${used} ${what})`; return; }
    arr.splice(i, 1); dirty(); render();
  };
  const rowTools = (arr, i, used, what) => h('span', { class: 'row-tools' },
    h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': 'Monter', onclick: () => move(arr, i, -1) }, '↑'),
    h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': 'Descendre', onclick: () => move(arr, i, 1) }, '↓'),
    h('button', { type: 'button', class: 'del', onclick: del(arr, i, used, what) }, 'Supprimer'));
  const text = (obj, key, { after, ...attrs } = {}) => h('input', { type: 'text', value: obj[key] || '', ...attrs, oninput: (e) => { obj[key] = e.target.value; dirty(); after?.(); } });

  const render = () => {
    body.replaceChildren(
      h('h3', {}, `Activités heure par heure (${draft.categories.length})`),
      h('p', { class: 'note' }, 'Touche la couleur pour la changer.'),
      h('div', { class: 'cfg-list' }, ...draft.categories.map((c, i) => {
        const sw = h('label', { class: 'swatch', style: { background: c.color, color: inkOn(c.color) }, title: 'Changer la couleur' },
          h('input', { type: 'color', value: c.color, 'aria-label': `Couleur de ${c.label}`, oninput: (e) => { c.color = e.target.value; dirty(); repaint(); } }),
          h('span', { html: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>' }));
        const repaint = () => {
          sw.style.background = c.color; sw.style.color = inkOn(c.color);
        };
        return h('div', { class: 'cfg-row cat' },
          sw,
          text(c, 'label', { placeholder: 'Nom complet', 'aria-label': 'Nom', after: repaint }),
          text(c, 'short', { placeholder: 'Court', class: 'short', 'aria-label': 'Nom court', after: repaint }),
          h('div', { class: 'cat-foot' },
            h('span', { class: 'used' }, usage.cat[c.id] ? `${usage.cat[c.id]} h` : ''),
            rowTools(draft.categories, i, usage.cat[c.id], 'h')));
      })),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { draft.categories.push({ id: uid('c'), label: 'Nouvelle activité', short: 'Nouvelle', color: '#8a94a6' }); dirty(); render(); } }, 'Ajouter une activité'),

      h('h3', {}, `Résolutions (${draft.resolutions.length})`),
      h('div', { class: 'cfg-list' }, ...draft.resolutions.map((r, i) => h('div', { class: 'cfg-row res' },
        text(r, 'emoji', { class: 'emoji', 'aria-label': 'Emoji', placeholder: '🙂' }),
        text(r, 'label', { placeholder: 'Résolution', 'aria-label': 'Intitulé' }),
        h('span', { class: 'used' }, usage.res[r.id] ? `${usage.res[r.id]} j` : ''),
        rowTools(draft.resolutions, i, usage.res[r.id], 'jours')))),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { draft.resolutions.push({ id: uid('r'), emoji: '⭐️', label: 'Nouvelle résolution' }); dirty(); render(); } }, 'Ajouter une résolution'),

      h('h3', {}, 'Types de repas'),
      h('div', { class: 'cfg-list' }, ...draft.mealTypes.map((m, i) => h('div', { class: 'cfg-row meal' },
        text(m, 'label', { 'aria-label': 'Type' }),
        rowTools(draft.mealTypes, i, 0, '')))),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { draft.mealTypes.push({ key: uid('m'), label: 'Autre' }); dirty(); render(); } }, 'Ajouter un type'),

      h('h3', {}, 'Champs texte en plus'),
      h('div', { class: 'cfg-list' }, ...draft.extraFields.map((f, i) => h('div', { class: 'cfg-row extra' },
        text(f, 'label', { 'aria-label': 'Nom du champ' }),
        h('span', { class: 'used' }, usage.x[f.id] ? `${usage.x[f.id]} j` : ''),
        rowTools(draft.extraFields, i, usage.x[f.id], 'jours')))),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { draft.extraFields.push({ id: uid('f'), label: 'Nouveau champ' }); dirty(); render(); } }, 'Ajouter un champ'),
      h('div', { class: 'sticky-save' }, saveBtn));
  };
  render();

  const sel = h('select', { 'aria-label': 'Année à personnaliser', onchange: (e) => { location.hash = `#/settings/${e.target.value}`; } },
    ...years.map((y) => h('option', { value: y, selected: y === year }, y)),
    !years.includes(next) ? h('option', { value: next }, `${next} (nouvelle, copie de ${known[known.length - 1] ?? year})`) : null);

  return h('section', { class: 'set-block' },
    h('div', { class: 'set-head' }, h('h2', {}, 'Personnaliser l’année'), sel),
    h('p', { class: 'note' }, exists
      ? 'Les changements valent pour cette année uniquement. Renommer ou recolorer une activité met à jour tous les jours déjà remplis.'
      : `${year} n’existe pas encore : elle reprend la personnalisation de l’année précédente. Ajuste puis crée-la.`),
    body);
}

// ---------- tags ----------
// Tab, sort and filter survive re-renders (renaming a tag redraws the page) and page changes.
const TAG_STATE_KEY = 'bth.tagAdmin';
const tagState = (() => { try { return { pool: 'loc', sort: 'freq', q: '', ...JSON.parse(localStorage.getItem(TAG_STATE_KEY)) }; } catch { return { pool: 'loc', sort: 'freq', q: '' }; } })();
const saveTagState = () => { try { localStorage.setItem(TAG_STATE_KEY, JSON.stringify(tagState)); } catch {} };

function showTagDates(pool, t) {
  const dates = store.tagDates(pool, t.label);
  let s;
  const list = h('div', { class: 'pick-list' }, ...dates.map(({ date, where }) => {
    const d = parseISO(date);
    return h('button', { type: 'button', class: 'pick date-pick', onclick: () => { s.close(); location.hash = `#/day/${date}`; } },
      h('span', { class: 'pl' }, `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`),
      where ? h('span', { class: 'used' }, where) : null);
  }));
  s = sheet(list, { title: `${t.label} : ${dates.length} jour${dates.length > 1 ? 's' : ''}` });
}

function tagSection() {
  const pools = { loc: 'Lieux', meal: 'Plats', media: 'Livres, films, séries' };
  let { pool, q, sort } = tagState;
  if (!pools[pool]) pool = 'loc';
  const list = h('div', { class: 'tag-admin' });
  const count = h('p', { class: 'used ta-count' });
  const render = () => {
    const items = store.tags(pool).filter((t) => !q || t.key.includes(normTag(q)));
    if (sort === 'az') items.sort((a, b) => a.key.localeCompare(b.key, 'fr'));
    count.textContent = `${items.length} tag${items.length > 1 ? 's' : ''}`;
    list.replaceChildren(...items.map((t) => {
      const inp = h('input', { type: 'text', value: t.label, 'aria-label': `Renommer ${t.label}` });
      inp.addEventListener('change', async () => {
        const to = inp.value.trim();
        if (!to || to === t.label) return;
        const n = await store.renameTag(pool, t.label, to);
        toast(`« ${t.label} » → « ${to} » (${n} mois mis à jour)`);
        render();
      });
      return h('div', { class: 'ta-row' }, inp, h('button', { type: 'button', class: 'ta-n', 'aria-label': `Voir les ${t.count} jours de ${t.label}`, onclick: () => showTagDates(pool, t) }, `${t.count}×`));
    }), ...(items.length ? [] : [h('p', { class: 'muted' }, 'Aucun tag.')]));
  };
  render();
  return h('section', { class: 'set-block' },
    h('h2', {}, 'Ranger les tags'),
    h('p', { class: 'note' }, 'Renomme un tag pour corriger une faute ; lui donner le nom d’un tag existant fusionne les deux.'),
    h('div', { class: 'ta-tools' },
      h('div', { class: 'seg' }, ...Object.entries(pools).map(([k, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === pool), onclick: (e) => { pool = k; tagState.pool = k; saveTagState(); e.currentTarget.parentNode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget))); render(); } }, l))),
      h('input', { type: 'search', placeholder: 'Filtrer…', 'aria-label': 'Filtrer les tags', value: q, oninput: (e) => { q = e.target.value; tagState.q = q; saveTagState(); render(); } }),
      h('div', { class: 'ta-sort' }, count,
        h('div', { class: 'seg' }, ...[['freq', 'Les plus utilisés'], ['az', 'A → Z']].map(([k, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === sort),
          onclick: (e) => { sort = k; tagState.sort = k; saveTagState(); e.currentTarget.parentNode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget))); render(); } }, l))))),
    list);
}

// ---------- export / import ----------
function dataSection() {
  const years = store.years();
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const n = await store.importAll(JSON.parse(await f.text())); toast(`${n} jours importés`); }
    catch (err) { toast(`Import impossible : ${err.message}`, 'err'); }
  } });
  let armed = false;
  return h('section', { class: 'set-block' },
    h('h2', {}, 'Exporter et importer'),
    h('p', { class: 'note' }, 'Le CSV s’ouvre dans Numbers ou Excel (une ligne par jour). Le JSON est une sauvegarde complète, réimportable ici.'),
    h('div', { class: 'actions wrap' },
      ...years.map((y) => h('button', { type: 'button', class: 'btn', onclick: () => exportCSV(y) }, `CSV ${y}`)),
      years.length > 1 ? h('button', { type: 'button', class: 'btn', onclick: () => exportCSV('all') }, 'CSV toutes années') : null,
      h('button', { type: 'button', class: 'btn', onclick: exportJSON }, 'Sauvegarde JSON'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => file.click() }, 'Importer une sauvegarde'), file),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'del', onclick: async (e) => {
        if (!armed) { armed = true; e.currentTarget.textContent = store.dirtyPaths().length ? 'Des changements ne sont pas encore envoyés : effacer quand même ?' : 'Confirmer : effacer le cache de cet appareil'; return; }
        await store.wipeLocal(); toast('Cache effacé'); if (store.remote) store.sync();
      } }, 'Effacer les données de cet appareil')));
}
