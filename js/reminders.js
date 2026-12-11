// Notifications: permission, the web (sw.js) and native (Capacitor) adapters, daily reminder scheduling.
/**
 * Check or request notification permission. Returns true if granted (either
 * already or just now), false if denied or unsupported. Prompts the browser
 * permission dialog only when the current state is 'default'.
 */
const permState = display => display === 'granted' || display === 'denied' ? display : 'default';
async function ensureNotificationPermission() {
  if (isNative()) {
    try {
      const { display } = await nativeLN().requestPermissions();
      nativeNotifPermission = permState(display);
      if (display !== 'granted') return false;
      await refreshExactAlarmStatus(); // denied exact alarms still schedule (inexact); Settings shows a note
      return true;
    } catch { return false; }
  }
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;

  // Permission is 'default' — request it
  try {
    const result = await Notification.requestPermission();
    return result === 'granted';
  } catch { return false; }
}

const notifOpts = (tag, body, vibrate) => ({ body, vibrate, requireInteraction: true, icon: './icon-192.png', tag });
const WATER_NOTIFICATION_OPTS = notifOpts('water-reminder', 'Time to hydrate! 💧', [300, 150, 300]);
const FOCUS_NOTIFICATION_OPTS = notifOpts('focus-done', 'Focus session complete', [2000]);
const WIND_DOWN_NOTIFICATION_OPTS = notifOpts('wind-down-reminder', 'Time to wind down — reset and empty your head 🌙', [200, 200, 200, 200]);

/* ── REMINDERS-WEB ───────────────────────────────────────────────── */
function swPost(msg) {
  return navigator.serviceWorker.ready
    .then(reg => { reg.active && reg.active.postMessage(msg); })
    .catch(() => {});
}

// SW notification first; if there is no SW, the page's own Notification (which takes no tag). Best-effort.
async function showDashNotification(opts) {
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification('DailyDash', opts);
  } catch {
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        const { tag, ...fallbackOpts } = opts;
        new Notification('DailyDash', fallbackOpts);
      }
    } catch { /* silent — notification delivery is best-effort */ }
  }
}
function fireFocusDoneNotification() { return showDashNotification(FOCUS_NOTIFICATION_OPTS); }

function swScheduleDaily(kind, type, notificationOpts) {
  const s = getState();
  if (!s[DAILY_REMINDERS[kind].next]) return;
  return swPost({ type, fireTimes: weekOfFireTimes(kind, s), notificationOpts });
}

const webReminders = {
  // The page owns the timing rules: it sends the fire times and sw.js just walks the list.
  scheduleWater: () => swScheduleDaily('water', 'schedule-water', WATER_NOTIFICATION_OPTS),
  cancelWater: () => swPost({ type: 'cancel-water' }),
  scheduleWindDown: () => swScheduleDaily('windDown', 'schedule-wind-down', WIND_DOWN_NOTIFICATION_OPTS),
  cancelWindDown: () => swPost({ type: 'cancel-wind-down' }),
  // The morning briefing notification is native-only (web timers are unreliable); the page itself works on the web.
  scheduleBrief: async () => {},
  cancelBrief: async () => {},
  schedulePeople: async () => {},
  cancelPeople: async () => {},
  // The in-page focus tick fires fireFocusDoneNotification on the web, so nothing to schedule.
  scheduleFocusDone: async () => {},
  cancelFocusDone: async () => {},
};
/* ── END REMINDERS-WEB ───────────────────────────────────────────── */

/* ── REMINDERS-NATIVE ── Capacitor LocalNotifications (alarm-backed, survive app close and reboot) */
const NATIVE_CHANNEL_ID = 'dailydash-reminders';
// IDs: water 1000 + slot (one repeating alarm per daily slot, max 48), wind-down 2000, focus 3000.
// WATER_IDS also covers the old 7-day one-shot ids, so an upgrade clears them.
const WATER_IDS = Array.from({ length: 700 }, (_, i) => ({ id: 1000 + i }));
// Signature of what this process last scheduled, so a resume within the same process with unchanged
// settings leaves the tray alone. In memory only: a cold start (always after a force-stop) re-arms once.
let _nativeSig = { water: null, windDown: null, people: null };
// People: one one-shot per day with dates coming up, 60 days booked ahead; ids 5000–5059 from the calendar day (peopleNotifId).
const PEOPLE_IDS = Array.from({ length: 60 }, (_, i) => ({ id: 5000 + i }));
let exactAlarmsDenied = false; // transient: recomputed on every permission check / sync
let nativeNotifPermission = 'granted'; // from the OS; refreshed on sync, permission request and Settings open
let _nativeChannel = null;
// Serialises native calls so an overlapping schedule/cancel cannot interleave with another.
let _nativeQueue = Promise.resolve();
function nativeSerial(fn) {
  const p = _nativeQueue.then(fn, fn);
  _nativeQueue = p.catch(() => {});
  return p;
}

const BRIEF_BODY = 'Your morning briefing is ready';
const BRIEF_ALL_IDS = [4000, 4001, 4002, 4003, 4004, 4005, 4006, 4007];
const briefIds = weekends => weekends ? [4000] : [4002, 4003, 4004, 4005, 4006];
const nativeLN = () => window.Capacitor.Plugins.LocalNotifications;

// True only when the OS confirms every id is pending. Missing or failing getPending counts as unverified.
async function nativePendingHas(ids) {
  try {
    const { notifications } = await nativeLN().getPending();
    const have = new Set((notifications || []).map(n => n.id));
    return ids.every(id => have.has(id));
  } catch { return false; }
}

async function nativeSchedule(notifications) {
  const LN = nativeLN();
  if (!_nativeChannel) _nativeChannel = LN.createChannel({ id: NATIVE_CHANNEL_ID, name: 'Reminders', importance: 5, vibration: true }).catch(() => {});
  await _nativeChannel;
  await LN.schedule({ notifications: notifications.map(n => ({
    title: 'DailyDash', channelId: NATIVE_CHANNEL_ID, ...n, schedule: { ...n.schedule, allowWhileIdle: true },
  })) });
}
const nativeCancel = notifications => nativeLN().cancel({ notifications });
// "+250ml" button on water notifications. Android builds the buttons when an alarm fires, so
// re-registering after a quick-add change updates alarms already scheduled.
async function registerWaterAction() {
  try {
    await nativeLN().registerActionTypes({ types: [{ id: 'water', actions: [{ id: 'add-water', title: '+' + getWaterQuickMl() + 'ml' }] }] });
  } catch {}
}

async function refreshExactAlarmStatus() {
  try { exactAlarmsDenied = (await nativeLN().checkExactNotificationSetting()).exact_alarm !== 'granted'; } catch {}
}

async function refreshNativePermission() {
  try { const { display } = await nativeLN().checkPermissions(); nativeNotifPermission = permState(display); } catch {}
}

async function allowExactAlarms() {
  try { await nativeLN().changeExactNotificationSetting(); } catch {}
  await refreshExactAlarmStatus();
  refreshSettingsIfOpen();
}

const nativeReminders = {
  scheduleWater: () => nativeSerial(async () => {
    await registerWaterAction();
    const pre = getReminderSettings();
    const preIds = waterDailyTimes(pre.intervalMin, pre.windDownTime).map((_, i) => 1000 + i);
    // Already set up (this process) for these settings and the OS still has every slot: nothing to do.
    if (getState().waterReminderEnabled && _nativeSig.water === `${pre.intervalMin}|${pre.windDownTime}|${exactAlarmsDenied}` && await nativePendingHas(preIds)) return;
    _nativeSig.water = null;
    // Drop only ids this set no longer uses; slots that stay are replaced in place by schedule(), so a
    // delivered notification in the tray is not cleared.
    await nativeCancel(WATER_IDS.filter(n => !preIds.includes(n.id)));
    const s = getState(); // read after the cancel, so changes made during it are used
    if (!s.waterReminderEnabled) { await nativeCancel(preIds.map(id => ({ id }))); return; }
    const r = getReminderSettings(s);
    const times = waterDailyTimes(r.intervalMin, r.windDownTime);
    const newIds = times.map((_, i) => 1000 + i);
    const stale = preIds.filter(id => !newIds.includes(id));
    if (stale.length) await nativeCancel(stale.map(id => ({ id })));
    // One repeating alarm per daily slot; hour may be >= 24 for after-midnight slots.
    await nativeSchedule(times.map((t, i) => ({
      id: 1000 + i, body: WATER_NOTIFICATION_OPTS.body, actionTypeId: 'water',
      schedule: { on: { hour: Math.floor(t / 60) % 24, minute: t % 60 } },
    })));
    _nativeSig.water = `${r.intervalMin}|${r.windDownTime}|${exactAlarmsDenied}`;
  }),
  cancelWater: () => nativeSerial(async () => {
    await nativeCancel(WATER_IDS);
    _nativeSig.water = null;
  }),
  scheduleWindDown: () => nativeSerial(async () => {
    const pre = getReminderSettings();
    if (getState().windDownReminderEnabled && _nativeSig.windDown === `${pre.windDownTime}|${exactAlarmsDenied}` && await nativePendingHas([2000])) return;
    _nativeSig.windDown = null;
    const s = getState();
    if (!s.windDownReminderEnabled) { await nativeCancel([{ id: 2000 }]); return; }
    const r = getReminderSettings(s);
    await nativeSchedule([{ id: 2000, body: WIND_DOWN_NOTIFICATION_OPTS.body, schedule: { on: { hour: r.windDownH, minute: r.windDownM } } }]);
    _nativeSig.windDown = `${r.windDownTime}|${exactAlarmsDenied}`;
  }),
  cancelWindDown: () => nativeSerial(async () => {
    await nativeCancel([{ id: 2000 }]);
    _nativeSig.windDown = null;
  }),
  // Briefing: id 4000 = one daily alarm; weekends off = 4000 + weekday (2..6 = Mon..Fri, Capacitor weekday 1 = Sunday).
  scheduleBrief: () => nativeSerial(async () => {
    const b = getBriefSettings();
    const want = b.enabled ? briefIds(b.weekends) : [];
    await nativeCancel(BRIEF_ALL_IDS.filter(id => !want.includes(id)).map(id => ({ id })));
    if (!want.length) return;
    await nativeSchedule(want.map(id => ({
      id, body: BRIEF_BODY,
      schedule: { on: id === 4000 ? { hour: b.h, minute: b.m } : { weekday: id - 4000, hour: b.h, minute: b.m } },
    })));
  }),
  cancelBrief: () => nativeSerial(() => nativeCancel(BRIEF_ALL_IDS.map(id => ({ id })))),
  // People: the text is built now (the countdown is live) and booked for the next 60 days; reopening the app rebooks.
  schedulePeople: (opts = {}) => nativeSerial(async () => {
    const s = getPeopleSettings(), store = getPeopleStore(), now = new Date();
    const bookings = s.enabled ? peopleBookings(store, s, now) : [];
    const sig = [isoDate(now), s.enabled, s.time, s.daysBefore, store.people.length, store.people.reduce((m, p) => p.updatedAt > m ? p.updatedAt : m, ''), exactAlarmsDenied].join('|');
    if (!opts.force && _nativeSig.people === sig && await nativePendingHas(bookings.map(b => b.id))) return;
    _nativeSig.people = null;
    // Cancelling also removes a notification already showing, so once today's time has passed today's id (its alert) is left alone.
    const todayPassed = new Date(now.getFullYear(), now.getMonth(), now.getDate(), s.h, s.m) <= now;
    const todayId = peopleNotifId(now);
    await nativeCancel(todayPassed ? PEOPLE_IDS.filter(x => x.id !== todayId) : PEOPLE_IDS);
    if (bookings.length) await nativeSchedule(bookings.map(b => ({ id: b.id, title: 'People', body: b.body, schedule: { at: b.at } })));
    _nativeSig.people = sig;
  }),
  cancelPeople: () => nativeSerial(async () => { await nativeCancel(PEOPLE_IDS); _nativeSig.people = null; }),
  scheduleFocusDone: endTime => nativeSerial(async () => {
    await nativeCancel([{ id: 3000 }]);
    await nativeSchedule([{ id: 3000, body: FOCUS_NOTIFICATION_OPTS.body, schedule: { at: new Date(endTime) } }]);
  }),
  cancelFocusDone: () => nativeSerial(() => nativeCancel([{ id: 3000 }])),
};

// Each water slot has its own id, so fired reminders stack in the tray; opening the app clears them.
// Wind-down, briefing and focus stay until the user taps or swipes them.
async function clearDeliveredWater() {
  try {
    const LN = nativeLN();
    const { notifications } = await LN.getDeliveredNotifications();
    const water = (notifications || []).filter(n => n.id >= 1000 && n.id < 1000 + WATER_IDS.length);
    if (water.length) await LN.removeDeliveredNotifications({ notifications: water });
  } catch {}
}

// Called at startup and whenever the app comes back to the foreground.
async function syncNativeReminders() {
  await clearDeliveredWater();
  await refreshNativePermission();
  await refreshExactAlarmStatus();
  await syncDailyReminders();
  await reminders.scheduleBrief();
  await reminders.schedulePeople();
  const f = getState().focus;
  // A past endTime means the alarm already fired: re-scheduling would cancel it out of the tray.
  if (f && f.status === 'running' && f.endTime > Date.now()) await reminders.scheduleFocusDone(f.endTime);
}
/* ── END REMINDERS-NATIVE ── */

// Re-arms every reminder for the current settings: the native path also refreshes permissions, briefing and focus.
function syncReminders() {
  return isNative() ? syncNativeReminders() : syncDailyReminders();
}

const REMINDER_METHODS = ['scheduleWater', 'cancelWater', 'scheduleWindDown', 'cancelWindDown', 'scheduleBrief', 'cancelBrief', 'schedulePeople', 'cancelPeople', 'scheduleFocusDone', 'cancelFocusDone'];
const reminders = window.reminders = { web: webReminders, native: nativeReminders };
REMINDER_METHODS.forEach(k => { reminders[k] = (...args) => (isNative() ? reminders.native : reminders.web)[k](...args); });

/**
 * Next water reminder after `from` (exclusive).
 *
 * Slots are 09:00 + k·interval (waterDailyTimes), kept only while strictly before the
 * wind-down time, so water never nags during wind-down (the 21:00 default makes
 * 19:30 the last slot at 90 min). Overnight rule: a wind-down
 * at or before 09:00 is "after midnight", so the window that starts at 09:00
 * on day D ends at that time on day D+1 (wind-down 00:30 at 90 min runs
 * 09:00 … 22:30, then 00:00). We check yesterday's, today's and tomorrow's
 * windows and return the first slot strictly after `from`, so a slot is
 * always found. Local setHours keeps this DST-safe; minute overflow (1440+)
 * rolls into the next day.
 */
function calculateNextFire(from, intervalMin = DEFAULT_WATER_INTERVAL, windDownTime = DEFAULT_WIND_DOWN_TIME) {
  const r = getReminderSettings({ waterIntervalMin: intervalMin, windDownTime });
  const times = waterDailyTimes(r.intervalMin, r.windDownTime);
  const d = new Date(from);
  for (let dayOffset = -1; dayOffset <= 1; dayOffset++) {
    const base = new Date(d); base.setDate(base.getDate() + dayOffset); base.setHours(0, 0, 0, 0);
    for (const t of times) {
      const slot = new Date(base); slot.setHours(0, t, 0, 0);
      if (slot > d) return slot;
    }
  }
}

function calculateWindDownNextFire(from, windDownTime = DEFAULT_WIND_DOWN_TIME) {
  const { windDownH, windDownM } = getReminderSettings({ windDownTime });
  const next = new Date(from); next.setHours(windDownH, windDownM, 0, 0);
  // At or past today's wind-down time — schedule for tomorrow
  if (next <= new Date(from)) next.setDate(next.getDate() + 1);
  return next;
}

const DAILY_REMINDERS = {
  water: { on: 'waterReminderEnabled', next: 'waterReminderNext',
    nextFire: (r, from = new Date()) => calculateNextFire(from, r.intervalMin, r.windDownTime),
    schedule: () => reminders.scheduleWater(), cancel: () => reminders.cancelWater() },
  windDown: { on: 'windDownReminderEnabled', next: 'windDownReminderNext',
    nextFire: (r, from = new Date()) => calculateWindDownNextFire(from, r.windDownTime),
    schedule: () => reminders.scheduleWindDown(), cancel: () => reminders.cancelWindDown() },
};

// Stores the next fire time from the current settings, then hands it to the adapter.
async function rescheduleReminder(kind, s) {
  const d = DAILY_REMINDERS[kind];
  s[d.next] = d.nextFire(getReminderSettings(s)).toISOString();
  persist(s);
  await d.schedule();
}

// A week of ISO fire times from the stored next fire. The web SW walks this list;
// the page re-sends it whenever it opens, so the SW only runs dry after a week unopened.
function weekOfFireTimes(kind, s = getState()) {
  const d = DAILY_REMINDERS[kind], r = getReminderSettings(s);
  const first = new Date(s[d.next]), end = first.getTime() + 7 * 864e5;
  const out = [first];
  for (let n = d.nextFire(r, first); n < end; n = d.nextFire(r, n)) out.push(n);
  return out.map(x => x.toISOString());
}

async function toggleReminder(kind) {
  const d = DAILY_REMINDERS[kind];
  clearSettingsToast();
  const s = getState();
  if (s[d.on]) {
    s[d.on] = false;
    s[d.next] = null;
    persist(s);
    setDrawerBody(buildSettings());
    await d.cancel();
    return;
  }
  if (!await ensureNotificationPermission()) { setDrawerBody(buildSettings()); return; }
  const now = getState(); // re-read: the state may have changed while the dialog was open
  now[d.on] = true;
  const sync = rescheduleReminder(kind, now); // persists synchronously, schedules async
  scheduleSettingsRefresh(4000);
  setDrawerBody(buildSettings());
  await sync;
}

async function syncReminder(kind) {
  const d = DAILY_REMINDERS[kind];
  const s = getState();
  if (!s[d.on]) return;
  await rescheduleReminder(kind, s);
  refreshSettingsIfOpen(); // keeps the Settings sub-text current
}

function toggleWaterReminder() { return toggleReminder('water'); }
function toggleWindDownReminder() { return toggleReminder('windDown'); }
async function syncDailyReminders() { await syncReminder('water'); await syncReminder('windDown'); }
