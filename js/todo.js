// Full-screen to-do page and the add/edit task sheet.
let _todoFilter = 'all'; // session only
let _taskSheetId = null;
function openTodoPage() { goTo('tasks'); }
function closeTodoPage() { goTo('home'); }
let _todoOverdueSig = '';
const overdueSig = today => getTaskStore().tasks.filter(t => isOverdue(t, today)).map(t => t.id).join();
function renderTodoPage() {
  if (document.getElementById('todo-page').hidden) return;
  _todoOverdueSig = overdueSig(stateIsoDate(getState()));
  document.getElementById('todo-body').innerHTML = buildTodoList(_todoFilter);
}
// Timer / return-to-app: redraw only if a task became (or stopped being) overdue, so opened sections stay open.
function refreshTodoOverdue() {
  if (!document.getElementById('todo-page').hidden && overdueSig(stateIsoDate(getState())) !== _todoOverdueSig) renderTodoPage();
}
function setTodoFilter(f) { _todoFilter = f; renderTodoPage(); }
function tickTodo(id) {
  const t = findTask(id);
  if (!t) return;
  setTaskDone(id, !t.completedAt);
  render(getState());
  renderTodoPage();
  renderWorkPage();
}
function todoDueText(t, today) {
  if (!t.dueDate) return '';
  const [y, m, d] = t.dueDate.split('-').map(Number), [ty, tm, td] = today.split('-').map(Number);
  const days = Math.round((new Date(y, m - 1, d) - new Date(ty, tm - 1, td)) / 86400000);
  if (days < 0) return (-days) + (days === -1 ? ' day late' : ' days late');
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return day + (t.dueTime ? ' ' + formatClock(t.dueTime) : '');
}
function todoRow(t, today) {
  const done = !!t.completedAt;
  const meta = [['', 'High', 'Medium', 'Low'][t.importance] || '', t.tag === 'work' ? 'Work' : 'Personal', done ? "Done " + new Date(t.completedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : todoDueText(t, today)].filter(Boolean).join(' · ');
  const title = escapeHtml(t.title);
  return `<div class="todo-row${done ? ' done' : ''}">
    <button class="todo-tick${done ? ' done' : ''}" data-id="${escapeHtml(t.id)}" onclick="tickTodo(this.dataset.id)" aria-label="${done ? 'Mark not done' : 'Mark done'}: ${title}"><span class="todo-circle">✓</span></button>
    <button class="todo-main" data-id="${escapeHtml(t.id)}" onclick="openDrawer('task-edit', null, this.dataset.id)">
      <span class="todo-title-text">${title}</span>${isOverdue(t, today) ? OVERDUE_BADGE : ''}<span class="todo-meta">${escapeHtml(meta)}</span>
    </button>
  </div>`;
}
// Page sections: the four Dash Order tiers regrouped (urgent = Overdue + Due soon), then the finished history.
const TODO_SECTIONS = [{ label: "Do now", tiers: [1, 2] }, { label: "Make time for", tiers: [3] }, { label: "Someday", tiers: [4], collapsed: true }, { label: "Done", collapsed: true }];
// A collapsible page section (Tasks, Work, People, Library). The choice is stored in state.sectionOpen under key; `extra` adds attributes.
function tierSection(key, headHtml, bodyHtml, defaultOpen, extra = '') {
  return `<details class="todo-tier" data-sec="${escapeHtml(key)}"${defaultOpen ? ' data-def-open' : ''}${extra}${sectionIsOpen(key, defaultOpen) ? ' open' : ''}><summary class="todo-tier-head">${headHtml}<i class="ti ti-chevron-down settings-chevron" aria-hidden="true"></i></summary>${bodyHtml}</details>`;
}
document.addEventListener('toggle', e => { // toggle does not bubble, so capture; no re-render needed
  const d = e.target;
  if (!d.matches || !d.matches('details.todo-tier[data-sec]')) return;
  const s = getState(), o = getSectionOpen(s), key = d.dataset.sec;
  // details rendered open also fire toggle on insert: skip when nothing changed, default included, so untouched sections stay unsaved
  if (sectionIsOpen(key, d.hasAttribute('data-def-open')) === d.open) return;
  s.sectionOpen = { ...o, [key]: d.open };
  persist(s);
}, true);
function buildTodoList(filter) {
  const s = getState();
  const today = stateIsoDate(s);
  const all = getTaskStore().tasks.filter(t => !t.workType && (filter === 'all' || t.tag === filter));
  const active = dashOrder(all, today);
  const chip = (f, label) => `<button class="todo-chip" data-filter="${f}" aria-pressed="${filter === f}" onclick="setTodoFilter('${f}')">${label}</button>`;
  let html = `<div class="todo-chips" role="group" aria-label="Filter">${chip('all', 'All')}${chip('work', 'Work')}${chip('personal', 'Personal')}</div>`;
  const done = all.filter(t => t.completedAt).sort((a, b) => cmpStr(b.completedAt, a.completedAt)); // full history, newest first
  TODO_SECTIONS.map(sec => ({ ...sec, rows: sec.tiers ? active.filter(t => sec.tiers.includes(dashTier(t, today))) : done })).forEach(sec => {
    if (!sec.rows.length) return;
    const head = `<span class="todo-tier-label">${sec.label}</span> <span class="todo-tier-count">${sec.rows.length}</span>`;
    const body = sec.rows.map(t => todoRow(t, today)).join('');
    html += tierSection('tasks:' + sec.label, head, body, !sec.collapsed);
  });
  if (!all.length) html += '<p class="todo-empty">No tasks yet. Tap + to add one.</p>';
  return html;
}
// One-tap chips inside the add/edit sheet: exactly one pressed per group.
function pickChip(btn) {
  btn.parentElement.querySelectorAll('.todo-chip').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
  if (btn.parentElement.dataset.group === 'tag') { // the Type row belongs to Work only
    const row = document.getElementById('ts-worktype');
    row.hidden = btn.dataset.value !== 'work';
    if (row.hidden) row.querySelectorAll('.todo-chip').forEach(b => b.setAttribute('aria-pressed', 'false'));
  }
}
// Optional chip: press again to clear.
function toggleChip(btn) {
  const on = btn.getAttribute('aria-pressed') !== 'true';
  btn.parentElement.querySelectorAll('.todo-chip').forEach(b => b.setAttribute('aria-pressed', String(b === btn && on)));
}
function syncTaskTime() {
  const date = document.getElementById('ts-date'), time = document.getElementById('ts-time');
  time.disabled = !date.value;
  if (!date.value) time.value = '';
}
function buildTaskSheet(id) {
  const t = findTask(id);
  if (id && !t) return '<p class="todo-empty">That task is gone.</p>';
  const v = t || makeTask({});
  const chips = (group, label, opts, cur, fn = 'pickChip') => `<span class="sheet-label" id="ts-${group}-label">${label}</span>
    <div class="todo-chips" role="group" aria-labelledby="ts-${group}-label" data-group="${group}">${opts.map(([val, text]) =>
      `<button type="button" class="todo-chip" data-value="${val}" aria-pressed="${String(cur) === String(val)}" onclick="${fn}(this)">${text}</button>`).join('')}</div>`;
  return `<form id="task-sheet" onsubmit="saveTaskSheet(); return false;">
    <label class="sheet-label" for="ts-title">Name</label>
    <input class="sheet-input" id="ts-title" type="text" maxlength="200" placeholder="What needs doing?" value="${escapeHtml(v.title)}">
    <div class="sheet-row">
      <div><label class="sheet-label" for="ts-date">Due date</label><input class="sheet-input" id="ts-date" type="date" value="${v.dueDate || ''}" onchange="syncTaskTime()"></div>
      <div><label class="sheet-label" for="ts-time">Time</label><input class="sheet-input" id="ts-time" type="time" value="${v.dueTime || ''}" ${v.dueDate ? '' : 'disabled'}></div>
    </div>
    ${chips('importance', 'Importance', [[0, 'Off'], [1, 'High'], [2, 'Medium'], [3, 'Low']], v.importance)}
    ${chips('tag', 'Area', [['personal', 'Personal'], ['work', 'Work']], v.tag)}
    <div id="ts-worktype" ${v.tag === 'work' ? '' : 'hidden'}>${chips('workType', 'Type', [['deep', 'Deep'], ['shallow', 'Shallow']], v.workType, 'toggleChip')}</div>
    ${t ? `<label class="sheet-label" for="ts-notes">Notes</label><textarea class="sheet-input" id="ts-notes">${escapeHtml(v.notes)}</textarea>` : ''}
    <div class="sheet-actions">
      <button type="submit" class="sheet-save">Save</button>
      ${t ? '<button type="button" class="sheet-delete" onclick="deleteTaskFromSheet()">Delete</button>' : ''}
    </div>
  </form>`;
}
function saveTaskSheet() {
  const title = document.getElementById('ts-title').value.trim();
  if (!title) return;
  const pressed = g => { const b = document.querySelector('#task-sheet [data-group="' + g + '"] [aria-pressed="true"]'); return b ? b.dataset.value : null; };
  const dueDate = document.getElementById('ts-date').value || null;
  const fields = { title, dueDate, dueTime: dueDate ? (document.getElementById('ts-time').value || null) : null, importance: Number(pressed('importance')) || 0, tag: pressed('tag') || 'personal', workType: pressed('workType') };
  if (_taskSheetId) {
    const notes = document.getElementById('ts-notes');
    updateTask(_taskSheetId, notes ? { ...fields, notes: notes.value } : fields);
  } else {
    addTask(fields);
  }
  closeDrawer(); // renders the dashboard
  renderTodoPage();
  renderWorkPage();
}
function deleteTaskFromSheet() {
  const t = findTask(_taskSheetId);
  if (!t || !confirm('Delete "' + t.title + '"?')) return;
  deleteTask(t.id);
  closeDrawer(); // renders the dashboard
  renderTodoPage();
  renderWorkPage();
}
