// Wind-down page: Reset items, then the brain reset journal, then Done for today.
const RESET_ITEMS_MAX = 5, RESET_ITEM_NAME_MAX = 40;
// The user's own Reset items (ships blank); kept day to day, ticks live in windDown.reset by id.
function getResetItems(s) {
  const list = (s && Array.isArray(s.resetItems)) ? s.resetItems : [];
  const seen = new Set();
  return list
    .filter(i => i && typeof i.id === 'string' && /^r\d+$/.test(i.id) && typeof i.name === 'string' && i.name.trim()
      && !seen.has(i.id) && seen.add(i.id))
    .map(i => ({ id: i.id, name: i.name.trim().slice(0, RESET_ITEM_NAME_MAX) }))
    .slice(0, RESET_ITEMS_MAX);
}
// Normalised view of s.windDown; tolerates {} (daily rebuild) and old shapes; ticks only for current items.
function getWindDown(s) {
  const w = (s && s.windDown && typeof s.windDown === 'object') ? s.windDown : {};
  const r = (w.reset && typeof w.reset === 'object') ? w.reset : {};
  const reset = {};
  getResetItems(s).forEach(i => { reset[i.id] = r[i.id] === true; });
  return { done: !!w.done, reset };
}
// [Reset has items and all are ticked, Empty your head has any prompt text or a mood]
function windDownSteps(s) {
  const p = (s && s.brPrompts) || {};
  const journal = BRAIN_PROMPTS.some(b => typeof p[b.key] === 'string' && p[b.key].trim()) || !!p.mood;
  const ticks = Object.values(getWindDown(s).reset);
  return [ticks.length > 0 && ticks.every(Boolean), journal];
}
function addResetItem(name) {
  const s = getState();
  const items = getResetItems(s);
  const clean = String(name || '').trim().slice(0, RESET_ITEM_NAME_MAX);
  if (!clean || items.length >= RESET_ITEMS_MAX) return false;
  const n = Math.max(Date.now(), ...items.map(i => Number(i.id.slice(1)) + 1)); // unique even within one millisecond
  s.resetItems = [...items, { id: 'r' + n, name: clean }];
  persist(s); render(s); refreshWindDownPage();
  return true;
}
function removeResetItem(id) {
  const s = getState();
  const items = getResetItems(s);
  const next = items[items.findIndex(i => i.id === id) + 1];
  s.resetItems = items.filter(i => i.id !== id);
  s.windDown = getWindDown(s);
  persist(s); render(s); refreshWindDownPage();
  if (currentPage() === 'winddown') wdFocusReset(next ? 'del-' + next.id : 'wd-add'); // the pressed ✕ is gone; keep keyboard users in place
}
function mutateWindDown(fn) {
  const s = getState();
  const w = getWindDown(s);
  fn(w);
  s.windDown = w;
  persist(s);
  render(s);
  refreshWindDownPage();
}
function toggleResetItem(key) { mutateWindDown(w => { if (key in w.reset) w.reset[key] = !w.reset[key]; }); }
function toggleResetAll() {
  mutateWindDown(w => { const ids = Object.keys(w.reset); const all = ids.every(k => w.reset[k]); ids.forEach(k => { w.reset[k] = !all; }); });
}
function refreshWindDownPage() {
  if (currentPage() !== 'winddown') return;
  const act = document.activeElement && document.activeElement.id;
  flushBrPrompts(); // the rebuild would drop journal text typed since the last save
  document.getElementById('winddown-body').innerHTML = buildWindDown();
  const el = act && document.getElementById(act);
  if (el) el.focus({ preventScroll: true });
}
// Focus an element of the sheet; a disabled Reset heading (no items) hands focus to + Add item.
function wdFocusReset(id) {
  let el = document.getElementById(id);
  if (el && el.disabled) el = document.getElementById('wd-add');
  if (el) el.focus({ preventScroll: true });
}
function showResetAdd() {
  ['wd-add-input', 'wd-add-save'].forEach(id => { document.getElementById(id).hidden = false; });
  document.getElementById('wd-add').hidden = true;
  document.getElementById('wd-add-input').focus();
}
function hideResetAdd() {
  ['wd-add-input', 'wd-add-save'].forEach(id => { const el = document.getElementById(id); if (el) el.hidden = true; });
  const btn = document.getElementById('wd-add');
  if (btn) { btn.hidden = false; btn.focus({ preventScroll: true }); }
}
function commitResetAdd() {
  const input = document.getElementById('wd-add-input');
  if (!input || !addResetItem(input.value)) return hideResetAdd();
  wdFocusReset(document.getElementById('wd-add') ? 'wd-add' : 'wd-heading');
}
function resetAddKey(e) {
  if (e.key === 'Enter') { e.preventDefault(); commitResetAdd(); }
  else if (e.key === 'Escape') { e.preventDefault(); hideResetAdd(); }
}
function finishFromPage() {
  if (checkDayRollover()) return; // past midnight: the page goes Home instead of marking the new day done
  flushBrPrompts();
  finishWindDown();
}
function buildWindDown() {
  const s = getState();
  const w = getWindDown(s);
  const list = getResetItems(s);
  const items = list.map(i => `<div class="wd-item"><label class="wd-check"><input type="checkbox" id="reset-${i.id}"${w.reset[i.id] ? ' checked' : ''}${w.done ? ' disabled' : ''} onchange="toggleResetItem('${i.id}')"><span>${escapeHtml(i.name)}</span></label>` +
    (w.done ? '' : `<button type="button" class="wd-item-del" id="del-${i.id}" aria-label="Remove ${escapeHtml(i.name)}" onclick="removeResetItem('${i.id}')"><i class="ti ti-x" aria-hidden="true"></i></button>`) + '</div>').join('');
  const add = (w.done || list.length >= RESET_ITEMS_MAX) ? '' :
    `<div class="wd-add"><button type="button" class="wd-add-btn" id="wd-add" onclick="showResetAdd()">+ Add item</button>` +
    `<input type="text" class="wd-add-input" id="wd-add-input" maxlength="${RESET_ITEM_NAME_MAX}" aria-label="New reset item" hidden onkeydown="resetAddKey(event)">` +
    `<button type="button" class="wd-nav-btn" id="wd-add-save" hidden onclick="commitResetAdd()">Add</button></div>`;
  const sub = list.length ? '2 min · tap here to tick or clear everything' : 'Add up to 5 things to reset before bed';
  return `<div class="wd-block"><button type="button" class="wd-step-heading" id="wd-heading"${w.done || !list.length ? ' disabled' : ''} onclick="toggleResetAll()">Reset<span class="wd-step-sub">${sub}</span></button>` + items + add + '</div>' +
    `<div class="wd-block">` + buildBrainReset() + '</div>' +
    `<div class="wd-nav"><button type="button" class="mark-done-btn${w.done ? ' done' : ''}" id="wd-finish" onclick="finishFromPage()">${w.done ? '✓ Done for today' : 'Done for today'}</button></div>`;
}
function finishWindDown() { mutateWindDown(w => { w.done = !w.done; }); if (getWindDown(getState()).done) pulseCheck(document.getElementById('wd-finish')); }
