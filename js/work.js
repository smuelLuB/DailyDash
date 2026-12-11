// Work page: deep/shallow slots, owned here; Home and the briefing only read them.
const WORK_SLOT_COUNT = 2;
const workPinsOf = (s, type) => Array.from({ length: WORK_SLOT_COUNT }, (_, i) => (s.workPins && Array.isArray(s.workPins[type]) && s.workPins[type][i]) || null);
const workOfType = (type, store) => store.tasks.filter(t => t.workType === type);

// Fill empty or dangling Work slots from the Dash Order of that type. Filled slots (done included) are never replaced.
function fillWorkSlots(s, store = getTaskStore()) {
  const today = stateIsoDate(s), next = {};
  WORK_TYPES.forEach(type => {
    const own = workOfType(type, store);
    const keep = workPinsOf(s, type).map(id => (id && own.some(t => t.id === id)) ? id : null);
    const picks = dashOrder(own, today).filter(t => t.status !== 'waiting' && !keep.includes(t.id));
    keep.forEach((id, i) => { if (!id && picks.length) keep[i] = picks.shift().id; });
    next[type] = keep;
  });
  if (JSON.stringify(next) === JSON.stringify(s.workPins)) return false;
  s.workPins = next;
  if (!_nativeRestore) persist(s); // mid-restore: show it, but write nothing
  return true;
}
function workSlotTasks(s, type, store = getTaskStore()) {
  return workPinsOf(s, type).map(id => store.tasks.find(t => t.id === id) || null);
}
// Open tasks of this type in Dash Order that are not in a slot and not waiting.
function workUpNext(s, type, store = getTaskStore()) {
  const pinned = workPinsOf(s, type);
  return dashOrder(workOfType(type, store), stateIsoDate(s)).filter(t => t.status !== 'waiting' && !pinned.includes(t.id));
}
function workSlotsCount(s, store = getTaskStore()) {
  const ts = WORK_TYPES.flatMap(type => workSlotTasks(s, type, store)).filter(Boolean);
  return { filled: ts.length, done: ts.filter(t => t.completedAt).length };
}

// ── Work page ──
let _workShowAll = new Set(); // 'deep' | 'shallow' | 'done'; session only
let _workFocusId = null; // after a swap, focus goes to the task that took the slot
let _workSwapId = null; // Up next task whose "Replace" buttons are open
const WORK_LABEL = { deep: 'Deep work', shallow: 'Shallow work' };
function openWorkPage() { goTo('work'); }
function closeWorkPage() { goTo('home'); }
function renderWorkPage() {
  const page = document.getElementById('work-page');
  if (page.hidden) return;
  const s = getState();
  fillWorkSlots(s);
  const body = document.getElementById('work-body'), a = document.activeElement;
  const mark = a && body.contains(a) ? { cls: ['work-swap', 'work-showall', 'block-dot', 'work-title', 'todo-tick', 'todo-main'].find(c => a.classList.contains(c)), id: a.dataset.id, key: a.dataset.key } : null;
  body.innerHTML = buildWorkPage(s);
  const focusId = _workFocusId;
  _workFocusId = null; // used once, never steers a later render
  if (!mark) return;
  // The rebuild drops focus: put it back on the same control, else on the first slot title (a Replace button is gone by then).
  const same = [...body.querySelectorAll('.' + mark.cls)].find(e => e.dataset.id === mark.id && e.dataset.key === mark.key);
  (same || (focusId && body.querySelector('.work-title[data-id="' + focusId + '"]')) || body.querySelector('.work-title') || body.querySelector('.work-swap')).focus();
}
function workCard(t, today) {
  if (!t) return '<div class="block-card work-empty"><div class="block-info"><div class="block-sub">Empty slot</div></div></div>';
  const done = !!t.completedAt, title = escapeHtml(t.title), id = escapeHtml(t.id);
  return `<div class="block-card${done ? ' done' : ''}">
    <button type="button" class="work-title" data-id="${id}" onclick="openDrawer('task-edit', null, this.dataset.id)">${title}</button>${isOverdue(t, today) ? OVERDUE_BADGE : ''}
    <button type="button" class="block-dot" role="checkbox" aria-checked="${done}" aria-label="${title}" data-id="${id}" onclick="tickWork(this.dataset.id)">✓</button>
  </div>`;
}
function workRow(t, today, extra) {
  const id = escapeHtml(t.id);
  return `<div class="todo-row">
    <button class="todo-main" data-id="${id}" onclick="openDrawer('task-edit', null, this.dataset.id)"><span class="todo-title-text">${escapeHtml(t.title)}</span>${isOverdue(t, today) ? OVERDUE_BADGE : ''}<span class="todo-meta">${escapeHtml(todoDueText(t, today))}</span></button>
    ${extra}
  </div>`;
}
function workList(key, rows) {
  const all = _workShowAll.has(key), shown = all ? rows : rows.slice(0, 1);
  const more = rows.length > 1 ? `<button type="button" class="work-showall" data-key="${key}" onclick="toggleWorkShowAll(this.dataset.key)" aria-expanded="${all}">${all ? 'Show less' : 'Show all (' + rows.length + ')'}</button>` : '';
  return shown.join('') + more;
}
function buildWorkPage(s) {
  const store = getTaskStore(), today = stateIsoDate(s);
  let html = '';
  WORK_TYPES.forEach(type => {
    const slots = workSlotTasks(s, type, store);
    const rows = workUpNext(s, type, store).map(t => {
      const id = escapeHtml(t.id), open = _workSwapId === t.id;
      const swap = `<button type="button" class="todo-icon-btn work-swap" data-id="${id}" aria-expanded="${open}" onclick="toggleWorkSwap(this.dataset.id)" aria-label="Swap in: ${escapeHtml(t.title)}"><i class="ti ti-arrows-exchange" aria-hidden="true"></i></button>`;
      const choices = open ? `<div class="work-replace-row">${slots.map((st, i) => `<button type="button" class="todo-chip work-replace" data-id="${id}" data-slot="${i}" onclick="swapWorkSlot('${type}', Number(this.dataset.slot), this.dataset.id)">${st ? 'Replace ' + escapeHtml(st.title) : 'Empty slot'}</button>`).join('')}</div>` : '';
      return workRow(t, today, swap + choices);
    });
    html += `<section class="todo-tier" data-work="${type}"><h3 class="todo-tier-head"><span class="todo-tier-label">${WORK_LABEL[type]}</span></h3>
      <div class="deep-work">${slots.map(t => workCard(t, today)).join('')}</div>
      ${rows.length ? '<div class="work-upnext">Up next</div>' + workList(type, rows) : ''}</section>`;
  });
  const done = store.tasks.filter(t => t.workType && t.completedAt).sort((a, b) => cmpStr(b.completedAt, a.completedAt));
  if (done.length) html += `<section class="todo-tier" data-work="done"><h3 class="todo-tier-head"><span class="todo-tier-label">Done</span> <span class="todo-tier-count">${done.length}</span></h3>${workList('done', done.map(t => workRow(t, today, '')))}</section>`;
  return html;
}
function tickWork(id) {
  const t = findTask(id);
  if (!t) return;
  setTaskDone(id, !t.completedAt);
  render(getState());
  renderWorkPage();
}
function toggleWorkShowAll(key) { _workShowAll.has(key) ? _workShowAll.delete(key) : _workShowAll.add(key); renderWorkPage(); }
function toggleWorkSwap(id) { _workSwapId = _workSwapId === id ? null : id; renderWorkPage(); }
function swapWorkSlot(type, slotIndex, taskId) {
  const s = getState();
  const pins = workPinsOf(s, type);
  pins[slotIndex] = taskId;
  s.workPins = { ...s.workPins, [type]: pins };
  _workSwapId = null;
  _workFocusId = taskId;
  persist(s);
  render(s);
  renderWorkPage();
}
// ── Home ──
// One card per filled slot, deep first. Read-only apart from ✓ and (deep) ▶; the body opens the task's edit sheet.
function renderHomeWork(s, store = getTaskStore()) {
  const el = document.getElementById('home-work'), a = document.activeElement;
  const mark = a && el.contains(a) ? { cls: ['work-start', 'block-dot', 'work-title'].find(c => a.classList.contains(c)), id: a.dataset.id } : null;
  const today = stateIsoDate(s);
  const cards = WORK_TYPES.flatMap(type => workSlotTasks(s, type, store).filter(Boolean).map(t => {
    const done = !!t.completedAt, title = escapeHtml(t.title), id = escapeHtml(t.id);
    const play = type === 'deep' ? `<button type="button" class="work-start" data-id="${id}" onclick="startFocusFromBlock(event)" aria-label="Start focus timer for ${title}"><i class="ti ti-player-play" aria-hidden="true"></i></button>` : '';
    return `<div class="block-card${done ? ' done' : ''}" onclick="openDrawer('task-edit', null, this.querySelector('.work-title').dataset.id)">
      <div class="block-info"><div class="block-sub">${type === 'deep' ? 'Deep' : 'Shallow'}</div><button type="button" class="work-title" data-id="${id}">${title}</button></div>${isOverdue(t, today) ? OVERDUE_BADGE : ''}${play}
      <button type="button" class="block-dot" role="checkbox" aria-checked="${done}" aria-label="Done: ${title}" data-id="${id}" onclick="event.stopPropagation(); tickWork(this.dataset.id)">✓</button>
    </div>`;
  }));
  el.innerHTML = cards.length ? '<div class="deep-work">' + cards.join('') + '</div>' : '<button type="button" class="work-none" onclick="openWorkPage()">No work planned</button>';
  if (mark) { const again = [...el.querySelectorAll('.' + mark.cls)].find(e => e.dataset.id === mark.id); if (again) again.focus({ preventScroll: true }); }
}
// Progress: one check per filled Work slot (empty slots are not counted).
function workChecks(s, store = getTaskStore()) {
  return WORK_TYPES.flatMap(type => workSlotTasks(s, type, store)).filter(Boolean).map(t => !!t.completedAt);
}
