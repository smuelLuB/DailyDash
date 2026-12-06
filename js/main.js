// Startup: date label, day rollover, visibility handling, first render, service worker. Loads last.
function updateDateLabel() {
  document.getElementById('date-label').textContent = longDate(new Date());
}
updateDateLabel();

// Re-render if the day changed while the page was open (common for
// PWAs kept on the home screen past midnight).
// The day on screen. Any save after midnight moves the stored date first, so the stored date alone can miss the new day.
let _shownDay = getToday();
// True when a new day began (afterNewDay has then synced the reminders already).
function checkDayRollover() {
  updateDateLabel();
  let rolled = false;
  try {
    const raw = storedRaw(KEY);
    const stored = raw && JSON.parse(raw).date;
    if (_shownDay !== getToday() || (stored && stored !== getToday())) { _shownDay = getToday(); afterNewDay(); rolled = true; }
  } catch {}
  syncSlotBadges(getState());
  refreshTodoOverdue();
  return rolled;
}
// Fire when the user switches back to this tab / PWA.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushPendingSaves();
  if (!document.hidden) {
    if (!checkDayRollover()) syncReminders();
    const s = getState();
    if (s.focus && s.focus.status === 'running') { startFocusTick(); tickFocus(); }
  }
});
// Also poll gently — catches midnight while the page is open & visible.
setInterval(checkDayRollover, 60_000);

// Persist deep work collapse state on toggle
document.getElementById('dw-details').addEventListener('toggle', () => {
  const s = getState();
  const details = document.getElementById('dw-details');
  s.dwCollapsed = !details.open;
  persist(s);
});

// Resume a focus session that was running when the page was last open
// Native: decide on a restore before anything else can write fresh state (synchronous check, async fill).
// The notification tap handler waits for the restore, so a "+250ml" tap that cold-starts the app lands on the restored day.
if (isNative()) restoreFromNativeBackup().then(r => { registerBriefTap(); if (r) { render(getState()); goTo(getPage(getState()), { restore: true }); syncNativeReminders(); } });
if (getState().focus && getState().focus.status === 'running') startFocusTick();
render(getState());
goTo(getPage(getState()), { restore: true });
if (isNative()) syncNativeReminders();
// Native builds bundle the assets and use native notifications, so no SW there.
if (!isNative() && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
