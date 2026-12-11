// The drawer (a real modal) and the brain dump.
let _drawerType = null, _wdDay = null; // the open drawer's type (null when closed); the day the Wind-down page was shown
function setDrawerBody(html) { document.getElementById('drawer-body').innerHTML = html; }

function setDrawerHead(title, icon) {
  document.getElementById('drawer-title').textContent = title;
  document.getElementById('drawer-icon').className = 'ti ' + icon;
}
function openDrawer(type, e, param) {
  if (e) e.stopPropagation();
  _drawerType = type;
  const drawer = document.getElementById('drawer');
  if (!drawer.classList.contains('open')) { _drawerOpener = document.activeElement; navHistory('pushState', { page: currentPage(), drawer: true, pushed: !!(history.state && history.state.pushed) }, location.href); }
  drawer.inert = false; // before any branch focuses a field inside it
  if (type === 'water') {
    setDrawerHead('Water tracker', 'ti-droplet');
    setDrawerBody(buildWater());
  } else if (type === 'task-add' || type === 'task-edit') {
    _taskSheetId = type === 'task-edit' ? param : null;
    setDrawerHead(_taskSheetId ? 'Edit task' : 'Add a task', _taskSheetId ? 'ti-pencil' : 'ti-checkbox');
    setDrawerBody(buildTaskSheet(_taskSheetId));
    const titleEl = document.getElementById('ts-title');
    if (titleEl) titleEl.focus({ preventScroll: true });
  } else if (type === 'person-add' || type === 'person-edit') {
    _personSheetId = type === 'person-edit' ? param : null;
    setDrawerHead(_personSheetId ? 'Edit person' : 'Add a person', 'ti-user');
    setDrawerBody(buildPersonSheet(_personSheetId));
    const nameEl = document.getElementById('ps-name');
    if (nameEl) nameEl.focus({ preventScroll: true });
  } else if (type === 'book-add' || type === 'book-edit' || type === 'book-finish') {
    _bookSheetMode = type.slice(5);
    _bookSheetId = _bookSheetMode === 'add' ? null : param;
    const [head, icon] = { add: ['Add a book', 'ti-book'], edit: ['Edit book', 'ti-pencil'], finish: ['Finished!', 'ti-trophy'] }[_bookSheetMode];
    setDrawerHead(head, icon);
    setDrawerBody(buildBookSheet(_bookSheetMode, _bookSheetId));
    const first = document.getElementById('bs-title') || document.querySelector('#bs-stars button');
    if (first) first.focus({ preventScroll: true });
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
  document.querySelectorAll('.app, .todo-page, #brief, #nav').forEach(el => { el.inert = on; });
}
function closeDrawer(opts = {}) {
  if (!opts.fromHistory && history.state && history.state.drawer && document.getElementById('drawer').classList.contains('open')) { _skipPop++; history.back(); } // drop the entry openDrawer pushed
  // Flush any pending text saves before closing the drawer.
  saveNotes.clear(); saveNotesNow();
  saveBrPrompt.clear();   flushBrPrompts();
  _drawerType = null;
  document.getElementById('overlay').classList.remove('open');
  document.getElementById('drawer').classList.remove('open');
  document.getElementById('drawer').inert = true;
  setPagesInert(false);
  if (currentPage() !== 'home') document.querySelector('.app').inert = true;
  // A rebuilt list drops the opener; fall back to the open page's back button.
  const to = _drawerOpener && _drawerOpener.isConnected ? _drawerOpener : document.querySelector('.todo-page:not([hidden]) .todo-icon-btn');
  if (to && to.focus) to.focus({ preventScroll: true });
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


