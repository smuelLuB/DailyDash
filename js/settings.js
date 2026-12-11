// Settings drawer and the setters behind its controls.
// Both colour pickers: store a known key, re-render, and update the swatches in place.
function setColorSetting(field, map, cls, attr, key) {
  if (!Object.prototype.hasOwnProperty.call(map, key)) return;
  const s = getState();
  s[field] = key;
  persist(s); render(s);
  document.querySelectorAll('.' + cls).forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute(attr) === key)));
}
function setProgressColor(key) { setColorSetting('progressColor', PROGRESS_COLORS, 'prog-swatch', 'data-progress-color', key); }
function setDoneColor(key) { setColorSetting('doneColor', DONE_COLORS, 'done-swatch', 'data-done-color', key); }
// Habit streak (Settings). Checkboxes and Select all update in place: no Settings rebuild, so a tap is never lost.
function isAllHabits(list) {
  const all = allHabitIds(getState());
  return list.length === all.length && all.every(k => list.includes(k));
}
function streakHabitOptions(s = getState()) {
  return [
    { id: 'sleep', label: 'Sleep' },
    { id: 'water', label: `Water (ticks itself at ${litres(getWaterGoalMl(s))})` },
    ...getCustomHabits(s).map(h => ({ id: h.id, label: h.name })),
  ];
}
function setStreakHabit(input) {
  const s = getState();
  const picked = new Set(getStreakHabits(s));
  if (input.checked) picked.add(input.value);
  else picked.delete(input.value);
  const next = streakHabitOptions(s).map(o => o.id).filter(id => picked.has(id));
  s.streakHabits = isAllHabits(next) ? null : next;
  persist(s);
  updateStreakSettings(s);
}
function toggleAllStreakHabits(checked) {
  const s = getState();
  s.streakHabits = checked ? null : [];
  persist(s);
  document.querySelectorAll('[data-streak-habit]').forEach(b => { b.checked = checked; });
  updateStreakSettings(s);
}
function updateStreakSettings(s = getState()) {
  const list = getStreakHabits(s);
  const all = document.getElementById('streak-all');
  if (all) all.checked = isAllHabits(list);
  const empty = document.getElementById('streak-empty-note');
  if (empty) empty.hidden = list.length > 0;
}
let _settingsToastUntil = 0;      // timestamp — green confirmation banners hide after this
let _settingsToastTimer = null;   // setTimeout id for auto-refresh

function scheduleSettingsRefresh(delayMs) {
  _settingsToastUntil = Date.now() + delayMs;
  if (_settingsToastTimer) clearTimeout(_settingsToastTimer);
  _settingsToastTimer = setTimeout(() => {
    refreshSettingsIfOpen();
  }, delayMs);
}

function clearSettingsToast() {
  _settingsToastUntil = 0;
  if (_settingsToastTimer) {
    clearTimeout(_settingsToastTimer);
    _settingsToastTimer = null;
  }
}

const settingsNote = (kind, icon, text, extra = '', id = '') =>
  `<div class="settings-note ${kind}"${id ? ` id="${id}"` : ''}><i class="ti ${icon}"></i><span>${text}</span>${extra}</div>`;
function buildSettings() {
  const s = getState();
  const perm = isNative() ? nativeNotifPermission : ('Notification' in window ? Notification.permission : 'unsupported');
  const waterEnabled = !!(s.waterReminderEnabled);
  const windDownEnabled = !!(s.windDownReminderEnabled);
  const toastActive = Date.now() < _settingsToastUntil;
  const r = getReminderSettings(s);
  const windDownClock = formatClock(r.windDownTime);
  const b = getBriefSettings(s), pp = getPeopleSettings(s);

  let note = '';
  if (perm === 'denied') {
    note = settingsNote('warn', 'ti-alert-circle', `Notifications are blocked for this app. To re-enable them, go to your device's system settings → Apps → Daily Dashboard → Notifications, then toggle "Show notifications" on.`);
  } else if (perm === 'unsupported') {
    note = settingsNote('warn', 'ti-alert-circle', 'Notifications are not supported in this browser.');
  } else if (perm === 'granted') {
    const notes = [];
    if (waterEnabled && toastActive) {
      notes.push(settingsNote('ok', 'ti-bell-ringing', `Water reminders are scheduled every ${r.intervalMin} minutes, 9am–${windDownClock}.`));
    }
    if (windDownEnabled && toastActive) {
      notes.push(settingsNote('ok', 'ti-moon', `Wind-down reminder set for ${windDownClock} daily.`));
    }
    if (isNative() && exactAlarmsDenied && (waterEnabled || windDownEnabled)) {
      notes.push(settingsNote('warn', 'ti-alert-circle', 'Reminders may arrive a few minutes late. Allow exact alarms for on-time reminders.', '<button class="settings-note-btn" onclick="allowExactAlarms()">Allow</button>', 'exact-alarm-note'));
    }
    note = notes.join('');
  }

  // Reminder sub-text: the next fire time while on ("tomorrow at" when it isn't today), else the rule.
  const nextSub = (on, iso, rule) => {
    if (!on || !iso) return rule;
    const next = new Date(iso);
    return 'Next reminder ' + (next.toDateString() !== new Date().toDateString() ? 'tomorrow ' : '') + 'at ' + formatDateClock(next);
  };
  const waterSub = nextSub(waterEnabled, s.waterReminderNext, `Every ${r.intervalMin} min, 9am–${windDownClock}`);
  const windDownSub = nextSub(windDownEnabled, s.windDownReminderNext, `Daily at ${windDownClock}`);

  // Open state survives body rebuilds (reminder toggles call buildSettings again).
  const section = (id, title, body) => `
    <details class="settings-section" data-section="${id}"${_settingsOpen.has(id) ? ' open' : ''}>
      <summary class="settings-summary"><span>${title}</span><i class="ti ti-chevron-down settings-chevron"></i></summary>
      <div class="settings-group">${body}</div>
    </details>`;

  return section('notifications', 'Notifications', `
    <div class="settings-row">
      <div class="settings-info">
        <div class="settings-label">Drink water reminder</div>
        <div class="settings-sub" id="water-reminder-sub">${waterSub}</div>
        ${waterEnabled ? `<label class="settings-control">Remind every
          <select id="water-interval-select" onchange="setWaterInterval(+this.value)" aria-label="Water reminder interval">
            ${WATER_INTERVAL_OPTIONS.map(m => `<option value="${m}"${m === r.intervalMin ? ' selected' : ''}>${m} min</option>`).join('')}
          </select></label>` : ''}
      </div>
      <button type="button" class="toggle${waterEnabled ? ' on' : ''}" id="water-reminder-toggle"
           onclick="toggleWaterReminder()" role="switch" aria-checked="${waterEnabled}"
           aria-label="Drink water reminder toggle"></button>
    </div>
    <div class="settings-row">
      <div class="settings-info">
        <div class="settings-label">Wind-down reminder</div>
        <div class="settings-sub" id="wind-down-reminder-sub">${windDownSub}</div>
        ${windDownEnabled ? `<label class="settings-control">Wind-down time
          <input type="time" id="wind-down-time-input" value="${r.windDownTime}" onchange="setWindDownTime(this.value)" aria-label="Wind-down time">
          </label>` : ''}
      </div>
      <button type="button" class="toggle${windDownEnabled ? ' on' : ''}" id="wind-down-reminder-toggle"
           onclick="toggleWindDownReminder()" role="switch" aria-checked="${windDownEnabled}"
           aria-label="Wind-down reminder toggle"></button>
    </div>
    <div class="settings-row">
      <div class="settings-info">
        <div class="settings-label">Morning briefing</div>
        <div class="settings-sub" id="brief-sub">${isNative() ? `Daily at ${formatClock(b.time)}${b.weekends ? '' : ', weekdays only'}` : 'The notification works in the Android app. You can still open the briefing from the top bar.'}</div>
        ${b.enabled ? `<label class="settings-control">Briefing time
          <input type="time" id="brief-time-input" value="${b.time}" onchange="setBriefTime(this.value)" aria-label="Morning briefing time">
          </label>
          <label class="settings-check"><input type="checkbox" id="brief-weekends-input"${b.weekends ? ' checked' : ''} onchange="setBriefWeekends(this.checked)"><span>Weekends too</span></label>` : ''}
      </div>
      <button type="button" class="toggle${b.enabled ? ' on' : ''}" id="brief-toggle"
           onclick="toggleBrief()" role="switch" aria-checked="${b.enabled}"
           aria-label="Morning briefing toggle"></button>
    </div>
    <div class="settings-row">
      <div class="settings-info">
        <div class="settings-label">Weather town</div>
        <div class="settings-sub">Only the town name is sent to Open-Meteo to get the forecast.</div>
        ${b.town && !b.geo ? `<div class="settings-sub">${_briefTownOffline ? "Couldn't reach the weather service. It will try again when you open the briefing." : "Couldn't find that town"}</div>` : ''}
        <label class="settings-control">Town
          <input type="text" id="brief-town-input" value="${escapeHtml(b.town)}" onchange="setBriefTown(this.value)" aria-label="Weather town" autocomplete="off">
        </label>
      </div>
    </div>
    ${note}`) + section('people', 'People', `
    <div class="settings-row">
      <div class="settings-info">
        <div class="settings-label">Upcoming dates reminder</div>
        <div class="settings-sub" id="people-sub">${!isNative() ? 'The notification works in the Android app.' : pp.enabled ? `Daily at ${formatClock(pp.time)} while a date is ${pp.daysBefore} days away or less` : 'Off. Days before also sets the Briefing and the People card highlight.'}</div>
        <label class="settings-control">Days before
          <input type="number" id="people-days-input" value="${pp.daysBefore}" min="1" max="60" inputmode="numeric" onchange="setPeopleDaysBefore(this.value)" aria-label="Days before">
          </label>
        ${pp.enabled ? `<label class="settings-control">Time
          <input type="time" id="people-time-input" value="${pp.time}" onchange="setPeopleTime(this.value)" aria-label="People reminder time">
          </label>` : ''}
      </div>
      <button type="button" class="toggle${pp.enabled ? ' on' : ''}" id="people-toggle"
           onclick="togglePeopleReminder()" role="switch" aria-checked="${pp.enabled}"
           aria-label="People reminder toggle"></button>
    </div>
    ${isNative() && pp.enabled && perm !== 'granted' ? note : ''}`) + section('habits', 'Habits', `
    <div class="settings-row">
      <div class="settings-info">
        <div class="settings-sub">Your streak goes up by one each day that every habit ticked below is done. Only habits count — tasks, deep work and wind-down don't. Miss a day and it starts again from 0. Unticked habits also drop out of the progress bar.</div>
        <div class="settings-label">Habits that count (max ${MAX_HABITS})</div>
        <label class="settings-check"><input type="checkbox" id="streak-all"${isAllHabits(getStreakHabits(s)) ? ' checked' : ''} onchange="toggleAllStreakHabits(this.checked)"><span>Select all</span></label>
        <div class="streak-habits" role="group" aria-label="Habits that count towards the streak">
          ${streakHabitOptions(s).map(o => `<label class="settings-check"><input type="checkbox" value="${o.id}" data-streak-habit="${o.id}"${getStreakHabits(s).includes(o.id) ? ' checked' : ''} onchange="setStreakHabit(this)"><span>${escapeHtml(o.label)}</span></label>`).join('')}
        </div>
        <div class="settings-note warn" id="streak-empty-note"${getStreakHabits(s).length ? ' hidden' : ''}>
          <i class="ti ti-alert-circle"></i>
          <span>No habits selected, so there's no streak.</span>
        </div>
      </div>
    </div>`) + section('water', 'Water', `
    <div class="settings-row">
      <div class="settings-info">
        <div class="settings-label">Daily goal</div>
        <div class="settings-sub">The water habit ticks itself when you reach it</div>
        <label class="settings-control">Goal
          <input type="number" id="water-goal-input" value="${getWaterGoalMl(s)}" min="500" max="${WATER_MAX_ML}" inputmode="numeric" onchange="setWaterGoalMl(this.value)" aria-label="Daily water goal in ml"> ml
        </label>
      </div>
    </div>
    <div class="settings-row">
      <div class="settings-info">
        <div class="settings-label">Water quick-add</div>
        <div class="settings-sub">Amount for the quick-add button in the water tab</div>
        <label class="settings-control">Amount
          <input type="number" id="water-quick-input" value="${getWaterQuickMl(s)}" min="50" max="1000" inputmode="numeric" onchange="setWaterQuickMl(this.value)" aria-label="Water quick-add amount in ml"> ml
        </label>
      </div>
    </div>`) + section('appearance', 'Appearance', `
    <div class="settings-row">
      <div class="settings-info">
        <div class="settings-label">Progress bar colour</div>
        <div class="settings-sub">Colour of today's progress bar</div>
        <div class="prog-swatches" role="group" aria-label="Progress bar colour">
          ${swatches(PROGRESS_COLORS, 'prog-swatch', 'data-progress-color', getProgressColor(s), 'setProgressColor')}
        </div>
      </div>
    </div>
    <div class="settings-row">
      <div class="settings-info">
        <div class="settings-label">Done colour</div>
        <div class="settings-sub">Colour for everything you tick off</div>
        <div class="done-swatches" role="group" aria-label="Done colour">
          ${swatches(DONE_COLORS, 'done-swatch', 'data-done-color', getDoneColor(s), 'setDoneColor')}
        </div>
      </div>
    </div>`);
}

const swatches = (map, cls, attr, cur, fn) => Object.entries(map).map(([key, c]) =>
  `<button type="button" class="${cls}" ${attr}="${key}" style="background:var(${c.token})" aria-label="${c.name}" aria-pressed="${key === cur}" onclick="${fn}('${key}')"></button>`).join('');
// Settings section ids the user has opened this app session (not persisted).
const _settingsOpen = new Set();
document.addEventListener('toggle', e => {
  if (!e.target.classList || !e.target.classList.contains('settings-section')) return;
  const id = e.target.dataset.section;
  if (e.target.open) _settingsOpen.add(id); else _settingsOpen.delete(id);
}, true);

function refreshSettingsIfOpen() {
  if (_drawerType === 'settings') setDrawerBody(buildSettings());
}

async function setWaterInterval(min) {
  if (getReminderSettings({ waterIntervalMin: min }).intervalMin !== min) return;
  const s = getState();
  s.waterIntervalMin = min;
  persist(s);
  if (s.waterReminderEnabled) await rescheduleReminder('water', s);
  refreshSettingsIfOpen();
}

// Changing the wind-down time also moves the end of the water window.
async function setWindDownTime(hhmm) {
  if (getReminderSettings({ windDownTime: hhmm }).windDownTime !== hhmm) return;
  const s = getState();
  s.windDownTime = hhmm;
  persist(s);
  if (s.windDownReminderEnabled) await rescheduleReminder('windDown', s);
  if (s.waterReminderEnabled) await rescheduleReminder('water', s);
  refreshSettingsIfOpen();
}

async function toggleBrief() {
  clearSettingsToast();
  const s = getState();
  if (s.briefEnabled) {
    s.briefEnabled = false;
    persist(s);
    setDrawerBody(buildSettings());
    await reminders.scheduleBrief();
    return;
  }
  // Only the Android app sends this notification, so the web build has nothing to ask permission for.
  if (isNative() && !await ensureNotificationPermission()) { setDrawerBody(buildSettings()); return; }
  const now = getState(); // re-read: the state may have changed while the dialog was open
  now.briefEnabled = true;
  persist(now);
  setDrawerBody(buildSettings());
  await reminders.scheduleBrief();
}

async function setBriefTime(hhmm) {
  if (getBriefSettings({ briefTime: hhmm }).time !== hhmm) return;
  const s = getState();
  s.briefTime = hhmm;
  persist(s);
  await reminders.scheduleBrief();
  refreshSettingsIfOpen();
}

async function setBriefWeekends(on) {
  const s = getState();
  s.briefWeekends = !!on;
  persist(s);
  await reminders.scheduleBrief();
  refreshSettingsIfOpen();
}
async function setBriefTown(v) {
  const town = String(v || '').trim();
  const s = getState();
  s.briefTown = town; s.briefGeo = null; s.briefWeather = null;
  persist(s);
  await resolveBriefTown(town);
  refreshSettingsIfOpen();
}

// People reminder (Settings → People): the booking itself is reminders.schedulePeople.
async function togglePeopleReminder() {
  clearSettingsToast();
  const s = getState();
  if (!s.peopleEnabled && isNative() && !await ensureNotificationPermission()) { setDrawerBody(buildSettings()); return; }
  const now = getState(); // re-read: the state may have changed while the dialog was open
  now.peopleEnabled = !s.peopleEnabled;
  persist(now);
  setDrawerBody(buildSettings());
  await reminders.schedulePeople({ force: true });
}
async function setPeopleDaysBefore(n) {
  n = Number(n);
  if (!Number.isInteger(n) || n < 1 || n > 60) { refreshSettingsIfOpen(); return; } // put the old value back
  const s = getState();
  s.peopleDaysBefore = n;
  persist(s);
  if (currentPage() === 'people') renderPeoplePage(); // the "soon" highlight uses it
  await reminders.schedulePeople({ force: true });
  refreshSettingsIfOpen();
}
async function setPeopleTime(hhmm) {
  if (getPeopleSettings({ peopleTime: hhmm }).time !== hhmm) { refreshSettingsIfOpen(); return; }
  const s = getState();
  s.peopleTime = hhmm;
  persist(s);
  await reminders.schedulePeople({ force: true });
  refreshSettingsIfOpen();
}
