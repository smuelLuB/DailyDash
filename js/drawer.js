// The drawer (a real modal), the brain dump and deep work block notes.
let _drawerType = null, _wdStep = 0, _wdDay = null; // the open drawer's type (null when closed); the wind-down step on show; the day the sheet opened
function setDrawerBody(html) { document.getElementById('drawer-body').innerHTML = html; }

function setDrawerHead(title, icon) {
  document.getElementById('drawer-title').textContent = title;
  document.getElementById('drawer-icon').className = 'ti ' + icon;
}
function openDrawer(type, e, param) {
  if (e) e.stopPropagation();
  _drawerType = type;
  const drawer = document.getElementById('drawer');
  if (!drawer.classList.contains('open')) _drawerOpener = document.activeElement;
  drawer.inert = false; // before any branch focuses a field inside it
  if (type === 'water') {
    setDrawerHead('Water tracker', 'ti-droplet');
    setDrawerBody(buildWater());
  } else if (type === 'winddown') {
    const s = getState(), w = getWindDown(s), first = windDownSteps(s).findIndex(x => !x);
    _wdStep = (param === 0 || param === 1) ? param : w.done ? 1 : first >= 0 ? first : w.step;
    _wdDay = s.date;
    setDrawerHead('Wind-down', 'ti-moon');
    setDrawerBody(buildWindDown());
  } else if (type === 'dw-notes') {
    _dwDrawerBlock = param;
    setDrawerHead(blockName(getState(), param) + ' — details', 'ti-align-left');
    setDrawerBody(buildDwNotes(param));
  } else if (type === 'task-add' || type === 'task-edit') {
    _taskSheetId = type === 'task-edit' ? param : null;
    setDrawerHead(_taskSheetId ? 'Edit task' : 'Add a task', _taskSheetId ? 'ti-pencil' : 'ti-checkbox');
    setDrawerBody(buildTaskSheet(_taskSheetId));
    const titleEl = document.getElementById('ts-title');
    if (titleEl) titleEl.focus({ preventScroll: true });
  } else if (type === 'focus') {
    setDrawerHead('Focus timer', 'ti-clock');
    setDrawerBody(buildFocus());
    // Ticking is independent of the drawer; this only guarantees a live tick.
    const f = getState().focus;
    if (f && f.status === 'running') startFocusTick();
  } else if (type === 'settings') {
    setDrawerHead('Settings', 'ti-settings');
    setDrawerBody(buildSettings());
    if (isNative()) refreshNativePermission().then(refreshSettingsIfOpen);
  } else {
    setDrawerHead('Brain dump', 'ti-notes');
    setDrawerBody(buildNotes());
  }
  document.getElementById('overlay').classList.add('open');
  drawer.classList.add('open');
  setPagesInert(true);
  if (!drawer.contains(document.activeElement)) drawer.querySelector('.close-btn').focus({ preventScroll: true });
}
let _drawerOpener = null;
// aria-modal: keep Tab inside the drawer. The to-do and habits pages can open it too.
function setPagesInert(on) {
  document.querySelectorAll('.app, #todo-page, #habits-page').forEach(el => { el.inert = on; });
}
function closeDrawer() {
  // Flush any pending text saves before closing the drawer.
  saveNotes.clear(); saveNotesNow();
  saveBrPrompt.clear();   flushBrPrompts();
  _drawerType = null;
  saveDwNotes.clear(); if (_dwDrawerBlock) saveDwNotesNow(_dwDrawerBlock);
  _dwDrawerBlock = null;
  document.getElementById('overlay').classList.remove('open');
  document.getElementById('drawer').classList.remove('open');
  document.getElementById('drawer').inert = true;
  setPagesInert(false);
  if (!document.getElementById('brief').hidden) document.querySelector('.app').inert = true; // briefing still open above
  else {
    // A rebuilt list drops the opener; fall back to the open page's back button.
    const to = _drawerOpener && _drawerOpener.isConnected ? _drawerOpener : document.querySelector('.todo-page:not([hidden]) .todo-icon-btn');
    if (to && to.focus) to.focus({ preventScroll: true });
  }
  _drawerOpener = null;
  render(getState()); // the dashboard status follows whatever the sheet changed
}
function buildNotes() {
  const notes = getState().notes || '';
  return `
    <div class="drawer-section-title">Brain dump — just write</div>
    <textarea class="notes-ta" id="notes-ta"
      placeholder="Thoughts, worries, ideas, things you don't want to forget…"
      oninput="saveNotes()">${escapeHtml(notes)}</textarea>
    <div class="notes-meta" id="notes-meta">${notes.length} chars · carries over day to day</div>`;
}
const saveNotes = debounce(saveNotesNow, 300);
function saveNotesNow() {
  const ta = document.getElementById('notes-ta');
  if (!ta) return;
  const s = getState();
  s.notes = ta.value;
  persist(s);
  const m = document.getElementById('notes-meta');
  if (m) m.textContent = ta.value.length + ' chars · carries over day to day';
}

let _dwDrawerBlock = null;
function buildDwNotes(n) {
  const s = getState();
  const notes = (s.dwNotes && s.dwNotes[n]) || '';
  return `
    <div class="drawer-section-title">Any specifics for this block?</div>
    <textarea class="notes-ta" id="dw-notes-ta"
      placeholder="Sub-tasks, context, what 'done' looks like…"
      oninput="saveDwNotes(${n})">${escapeHtml(notes)}</textarea>
    <div class="notes-meta">Resets with the rest of Deep Work at day rollover</div>`;
}
const saveDwNotes = debounce(saveDwNotesNow, 300);
function saveDwNotesNow(n) {
  const ta = document.getElementById('dw-notes-ta');
  if (!ta) return;
  const s = getState();
  if (!s.dwNotes) s.dwNotes = {};
  s.dwNotes[n] = ta.value;
  persist(s);
  const btn = document.getElementById('dw-note-btn-' + n);
  if (btn) btn.classList.toggle('has-note', !!ta.value.trim());
}
