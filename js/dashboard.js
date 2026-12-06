// Dashboard: text saves, new-day reset, render() and the progress bar.
function toggleFlat(key)        { const s=getState(); s[key]=!s[key]; persist(s); render(s); if (s[key]) pulseCheck(document.getElementById('br-check')); } // only the ball roller uses it
function pulseCheck(el) { if (!el) return; el.classList.remove('just-done'); void el.offsetWidth; el.classList.add('just-done'); }

const save = debounce(saveNow, 300);
function saveNow() {
  const s = getState();
  s.br  = document.getElementById('br-input').value;
  s.dwLabel = {
    1: document.getElementById('dw-name-1').value,
    2: document.getElementById('dw-name-2').value,
  };
  persist(s);
  updateProgress(s);
}
// Flush any pending save before the page unloads.
function flushPendingSaves() {
  if (_nativeRestore) return; // a write now would stop the backup from being restored
  checkDayRollover(); // after midnight: clear yesterday's inputs before they are saved into today
  saveNow(); saveNotesNow(); flushBrPrompts(); if (_dwDrawerBlock) saveDwNotesNow(_dwDrawerBlock);
}
// Android never fires beforeunload when the app is swiped away; pagehide and hidden do fire.
window.addEventListener('pagehide', flushPendingSaves);

// render() only fills these when empty, so a new day must clear them or saveNow() writes yesterday's text back.
function clearDayInputs() { ['br-input','dw-name-1','dw-name-2'].forEach(id => { document.getElementById(id).value = ''; }); [1, 2].forEach(labelBlockCheck); }
// What follows any new day (midnight rollover or the Reset button): fresh screen, emptied inputs, re-armed reminders.
function afterNewDay() {
  if (_drawerType === 'winddown') closeDrawer(); // its buttons would act on the new day; closing files last night's text first
  const s = getState();
  persist(s); // saved once, so later reads stop rebuilding the day
  render(s);
  clearDayInputs();
  syncReminders();
}
function resetDay() {
  if (!confirm('Reset today? Your notes will be kept.')) return;
  const s = getState();
  persist(freshDay(s, getToday(), s.habitStreak || 0));
  afterNewDay();
  const f = s.focus;
  if (f && f.status === 'running') reminders.scheduleFocusDone(f.endTime); else reminders.cancelFocusDone();
}

// Habit and deep work cards stay tappable divs (they hold their own buttons and inputs); their ✓ circle is the keyboard/screen-reader checkbox.
function setCardDone(card, done) {
  card.classList.toggle('done', done);
  card.querySelector('.check-circle, .block-dot').setAttribute('aria-checked', String(done));
}
const blockName = (s, n) => (s.dwLabel && s.dwLabel[n]) || 'Block ' + n;
function labelBlockCheck(n) {
  const name = document.getElementById('dw-name-' + n).value.trim() || 'Block ' + n;
  document.querySelector('#dw-' + n + ' .block-dot').setAttribute('aria-label', 'Deep work ' + name);
}
function render(s) {
  document.documentElement.dataset.done = getDoneColor(s);
  // habits
  setCardDone(document.getElementById('hab-sleep'), !!s.habits.sleep);
  setCardDone(document.getElementById('hab-water'), !!s.habits.water);
  document.getElementById('hab-water-sub').textContent = litres(s.water || 0) + ' / ' + litres(getWaterGoalMl(s));  renderCustomHabits(s);
  document.getElementById('streak-count').textContent = s.habitStreak || 0;
  document.getElementById('streak-badge').classList.toggle('zero', !(s.habitStreak > 0));
  // ball roller
  if (s.br && !document.getElementById('br-input').value) document.getElementById('br-input').value = s.br;
  document.getElementById('br-check').classList.toggle('done', !!s.brDone);
  document.getElementById('br-input').classList.toggle('done', !!s.brDone);
  // MIT + tasks 2 & 3: read-only titles of the pinned tasks
  const slotStore = getTaskStore(); // read once per render; filling slots only changes s.todayPins
  fillEmptySlots(s, slotStore);
  SLOT_IDS.forEach((id, i) => {
    const t = pinnedTask(s, i, slotStore);
    const done = !!(t && t.completedAt);
    const titleEl = document.getElementById(id);
    titleEl.textContent = t ? t.title : 'Nothing picked yet';
    titleEl.classList.toggle('empty', !t);
    const check = document.getElementById(SLOT_CHECK_IDS[i]);
    check.disabled = !t;
    check.classList.toggle('done', done);
    (i === 0 ? document.getElementById('mit-row') : titleEl.closest('.task-row')).classList.toggle('done-state', done);
  });
  syncSlotBadges(s, slotStore);
  // deep work — collapse/expand
  const dwDetails = document.getElementById('dw-details');
  if (dwDetails) {
    if (s.dwCollapsed === false) dwDetails.setAttribute('open', '');
    else dwDetails.removeAttribute('open');
  }
  // deep work — block cards
  [1,2].forEach(n => {
    setCardDone(document.getElementById('dw-'+n), !!s.dw[n]);
    const nameEl = document.getElementById('dw-name-'+n);
    if (s.dwLabel && s.dwLabel[n] && !nameEl.value) nameEl.value = s.dwLabel[n];
    labelBlockCheck(n);
    const hasNote = !!(s.dwNotes && s.dwNotes[n] && s.dwNotes[n].trim());
    document.getElementById('dw-note-btn-'+n).classList.toggle('has-note', hasNote);
    document.getElementById('dw-start-'+n).setAttribute('aria-label', 'Start focus timer for ' + blockName(s, n));
  });
  // wind-down — Reset and Empty your head
  const wd = getWindDown(s);
  document.getElementById('wd-row').classList.toggle('done', wd.done);
  const wdSteps = windDownSteps(s).filter(Boolean).length;
  document.getElementById('wd-status').textContent = wd.done ? 'Done' : wdSteps ? wdSteps + ' of 2' : 'Start when ready';
  updateFocusPill(s.focus);
  updateProgress(s, slotStore);
}
function updateProgress(s, store = getTaskStore()) {
  const slots = slotsDoneToday(s, store);
  const checks = [
    ...getStreakHabits(s).map(k => s.habits[k]),
    s.brDone, slots > 0, slots > 1, slots > 2,
    s.dw[1], s.dw[2],
    getWindDown(s).done,
  ];
  const done  = checks.filter(Boolean).length;
  const total = checks.length;
  const progEl = document.getElementById('progress');
  progEl.style.width = Math.round(done / total * 100) + '%';
  progEl.style.background = 'var(' + PROGRESS_COLORS[getProgressColor(s)].token + ')';
  progEl.setAttribute('aria-valuemax', total);
  progEl.setAttribute('aria-valuenow', done);
  progEl.setAttribute('aria-valuetext', done + ' of ' + total + ' done');
}
