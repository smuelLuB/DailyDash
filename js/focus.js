// Focus timer: drawer, top-bar pill and the time-absolute tick.
// MM:SS countdown text, shared by the focus drawer, the top-bar pill and the tick.
function formatFocusTime(ms) {
  const min = Math.floor(ms / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  return String(min).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
}

// Top-bar pill: shown only while a session is running. Hidden for idle, paused, done or no state.
function updateFocusPill(f) {
  const pill = document.getElementById('focus-pill');
  if (!pill) return;
  const running = !!f && f.status === 'running';
  pill.hidden = !running;
  if (!running) return;
  const mmss = formatFocusTime(Math.max(0, f.endTime - Date.now()));
  pill.querySelector('.focus-pill-time').textContent = mmss;
}

const idleFocus = (preset, breakPreset) => ({ preset, breakPreset, endTime: null, remaining: null, status: 'idle' });
const getFocus = s => s.focus || idleFocus(25, 5);
function stopFocusTick() { clearInterval(_focusInterval); _focusInterval = null; }

function buildFocus() {
  const s = getState();
  const f = getFocus(s);

  const presets = [
    { focus: 25, break: 5 },
    { focus: 50, break: 10 },
    { focus: 90, break: 20 },
  ];

  const presetHtml = presets.map(p => {
    const active = f.preset === p.focus ? ' active' : '';
    const disabled = (f.status === 'running' || f.status === 'paused') ? ' disabled' : '';
    return `<button class="focus-preset${active}"${disabled}
              onclick="selectFocusPreset(${p.focus}, ${p.break})"
              aria-pressed="${f.preset === p.focus}"
              aria-label="${p.focus} min focus, ${p.break} min break">
              ${p.focus} / ${p.break}
            </button>`;
  }).join('');

  let remainingMs = f.preset * 60000;
  if (f.status === 'done') remainingMs = 0;
  else if (f.status === 'running') remainingMs = Math.max(0, f.endTime - Date.now());
  else if (f.status === 'paused' && f.remaining !== null) remainingMs = f.remaining;

  const mmss = formatFocusTime(remainingMs);

  let toggleLabel, toggleIcon;
  if (f.status === 'done') {
    toggleLabel = 'Done';
    toggleIcon = 'ti-check';
  } else if (f.status === 'running') {
    toggleLabel = 'Pause';
    toggleIcon = 'ti-player-pause';
  } else if (f.status === 'paused') {
    toggleLabel = 'Resume';
    toggleIcon = 'ti-player-play';
  } else {
    toggleLabel = 'Start';
    toggleIcon = 'ti-player-play';
  }

  const showReset = f.status === 'running' || f.status === 'paused';

  return `
    <div class="focus-presets">${presetHtml}</div>
    <div class="focus-display" id="focus-display">${mmss}</div>
    <button class="focus-toggle" id="focus-toggle" onclick="toggleFocus()">
      <i class="ti ${toggleIcon}"></i> ${toggleLabel}
    </button>
    ${showReset ? `<button class="focus-reset" onclick="resetFocus()">Reset</button>` : ''}
  `;
}

function selectFocusPreset(p, bp) {
  const s = getState();
  const f = getFocus(s);
  if (f.status !== 'idle' && f.status !== 'done') return;
  s.focus = idleFocus(p, bp);
  persist(s);
  setDrawerBody(buildFocus());
}
function toggleFocus() {
  const s = getState();
  const f = getFocus(s);

  switch (f.status) {
    case 'done':
      // Tapping Done dismisses the finished session back to idle. A second tap starts a new one.
      Object.assign(f, idleFocus(f.preset, f.breakPreset));
      reminders.cancelFocusDone();
      break;
    case 'idle':
      f.status = 'running';
      f.endTime = Date.now() + f.preset * 60 * 1000;
      f.remaining = null;
      startFocusTick();
      reminders.scheduleFocusDone(f.endTime);
      askNotifPermissionIfNeeded();
      break;
    case 'running':
      f.status = 'paused';
      f.remaining = Math.max(0, f.endTime - Date.now());
      f.endTime = null;
      stopFocusTick();
      reminders.cancelFocusDone();
      break;
    case 'paused':
      f.status = 'running';
      f.endTime = Date.now() + f.remaining;
      f.remaining = null;
      startFocusTick();
      reminders.scheduleFocusDone(f.endTime);
      askNotifPermissionIfNeeded();
      break;
  }

  s.focus = f;
  persist(s);
  setDrawerBody(buildFocus());
  updateFocusPill(f);
}

// Start button on a deep work block. Never toggles the block; a live session is shown, not restarted.
function startFocusFromBlock(e) {
  if (e) e.stopPropagation();
  const f = getState().focus;
  if (f && (f.status === 'running' || f.status === 'paused')) { openDrawer('focus'); return; }
  if (f && f.status === 'done') toggleFocus(); // done -> idle
  toggleFocus(); // idle -> running
}

// Fire-and-forget: the timer starts whatever the answer, and a denial just means no done alarm.
function askNotifPermissionIfNeeded() {
  // Native: the cached permission starts as 'granted' until the first sync, so ask the OS directly (a no-op when granted).
  if (isNative() || !('Notification' in window) || Notification.permission !== 'granted') ensureNotificationPermission();
}

// Single entry point for starting the tick. No-op if one is already live, so
// the drawer, toggleFocus and page load can all call it without duplicating.
function startFocusTick() {
  if (_focusInterval) return;
  _focusInterval = setInterval(tickFocus, 500);
}

function tickFocus() {
  const s = getState();
  const f = s.focus;
  if (!f || f.status !== 'running') {
    stopFocusTick();
    return;
  }

  const remaining = Math.max(0, f.endTime - Date.now());

  // Update the display without full re-render for performance
  const display = document.getElementById('focus-display');
  if (display) display.textContent = formatFocusTime(remaining);

  if (remaining <= 0) {
    stopFocusTick();
    f.status = 'done';
    f.endTime = null;
    f.remaining = null;
    persist(s);
    if (!isNative()) fireFocusDoneNotification();
    if (document.getElementById('focus-toggle')) setDrawerBody(buildFocus());
  }
  updateFocusPill(f);
}

function resetFocus() {
  stopFocusTick();
  const s = getState();
  const f = getFocus(s);
  s.focus = idleFocus(f.preset, f.breakPreset);
  persist(s);
  reminders.cancelFocusDone();
  setDrawerBody(buildFocus());
  updateFocusPill(s.focus);
}
let _focusInterval = null;
