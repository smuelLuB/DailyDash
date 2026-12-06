// Daily state in localStorage: keys, validated settings getters, the new-day builder, save-failure handling and the native backup.
const KEY   = 'adhd_dashboard_v1';

/* Reminder settings (user-adjustable in Settings) */
const WATER_INTERVAL_OPTIONS = [30, 45, 60, 90, 120];
const DEFAULT_WATER_INTERVAL = 90;
const DEFAULT_WIND_DOWN_TIME = '21:00';
const WATER_START_HOUR = 9;
// Validated settings: anything missing or malformed falls back to the defaults.
function getReminderSettings(s = getState()) {
  const intervalMin = WATER_INTERVAL_OPTIONS.includes(s.waterIntervalMin) ? s.waterIntervalMin : DEFAULT_WATER_INTERVAL;
  const windDownTime = HHMM_RE.test(s.windDownTime) ? s.windDownTime : DEFAULT_WIND_DOWN_TIME;
  const [windDownH, windDownM] = windDownTime.split(':').map(Number);
  return { intervalMin, windDownTime, windDownH, windDownM };
}
/* Morning briefing settings (Settings → Notifications). Kept through rollover and resetDay via briefKeep. */
const DEFAULT_BRIEF_TIME = '07:30';
function getBriefSettings(s = getState()) {
  const time = HHMM_RE.test(s.briefTime) ? s.briefTime : DEFAULT_BRIEF_TIME;
  const [h, m] = time.split(':').map(Number);
  const g = s.briefGeo;
  const geo = g && typeof g.lat === 'number' && typeof g.lon === 'number' ? g : null;
  return { enabled: !!s.briefEnabled, time, h, m, weekends: s.briefWeekends !== false, town: typeof s.briefTown === 'string' ? s.briefTown : '', geo };
}
function briefKeep(s) {
  const b = getBriefSettings(s);
  return { briefEnabled: b.enabled, briefTime: b.time, briefWeekends: b.weekends, briefTown: b.town, briefGeo: b.geo, briefWeather: s.briefWeather || null };
}
// Water quick-add amount (Settings → Water quick-add): integer 50–1000 ml, else the default.
const DEFAULT_WATER_QUICK_ML = 250;
function getWaterQuickMl(s = getState()) { return intIn(s.waterQuickMl, 50, 1000, DEFAULT_WATER_QUICK_ML); }
// Daily water goal (Settings → Water): integer 500–5000 ml (5000 = WATER_MAX_ML, declared later), else 2000.
const DEFAULT_WATER_GOAL_ML = 2000;
function getWaterGoalMl(s = getState()) { return intIn(s.waterGoalMl, 500, 5000, DEFAULT_WATER_GOAL_ML); }
// Habits: Sleep and Water are fixed; up to MAX_HABITS - 2 more are editable (s.customHabits), Exercise being the shipped example.
const MAX_HABITS = 8;
const CUSTOM_HABIT_NAME_MAX = 30;
// Drops invalid entries and caps the list. Ids are "c" + digits or "exercise", so they can never clash with sleep/water.
function getCustomHabits(s = getState()) {
  const list = Array.isArray(s.customHabits) ? s.customHabits : [];
  return list
    .filter(h => h && typeof h === 'object' && typeof h.id === 'string' && /^(c\d+|exercise)$/.test(h.id)
      && typeof h.name === 'string' && h.name.trim() && h.name.trim().length <= CUSTOM_HABIT_NAME_MAX)
    .map(h => ({ id: h.id, name: h.name.trim() }))
    .slice(0, MAX_HABITS - 2);
}
// One-time move of Exercise from a fixed card to an editable habit. habitsV2 stops it coming back once deleted.
function migrateHabitsV2(s) {
  if (s.habitsV2) return;
  const list = Array.isArray(s.customHabits) ? s.customHabits : [];
  s.customHabits = list.some(h => h && h.id === 'exercise') ? list : [{ id: 'exercise', name: 'Exercise' }, ...list];
  s.habitsV2 = true;
}
const allHabitIds = s => ['sleep', 'water', ...getCustomHabits(s).map(h => h.id)];
// Habit streak: the habits that must all be done for the streak to grow. null = every habit; else the user's picks.
function getStreakHabits(s = getState()) {
  if (!Array.isArray(s.streakHabits)) return allHabitIds(s);
  const known = new Set(allHabitIds(s));
  return [...new Set(s.streakHabits)].filter(k => known.has(k));
}
// Progress bar colour (Settings → Progress bar colour): a key from PROGRESS_COLORS, else accent.
const PROGRESS_COLORS = {
  accent:  { name: 'Blue',   token: '--accent' },
  success: { name: 'Green',  token: '--success' },
  warning: { name: 'Amber',  token: '--warning' },
  purple:  { name: 'Purple', token: '--prog-purple' },
  coral:   { name: 'Coral',  token: '--prog-coral' },
  teal:    { name: 'Teal',   token: '--prog-teal' },
};
function getProgressColor(s = getState()) { return keyOf(PROGRESS_COLORS, s.progressColor, 'accent'); }
// Done colour (Settings → Appearance): one colour for every completed state. Applied as data-done on <html>; CSS does the rest.
const DONE_COLORS = {
  green:  { name: 'Green',  token: '--success' },
  blue:   { name: 'Blue',   token: '--accent' },
  amber:  { name: 'Amber',  token: '--warning' },
  purple: { name: 'Purple', token: '--prog-purple' },
  coral:  { name: 'Coral',  token: '--prog-coral' },
  teal:   { name: 'Teal',   token: '--prog-teal' },
};
function getDoneColor(s = getState()) { return keyOf(DONE_COLORS, s.doneColor, 'green'); }
// Water slots for one day's window, as minutes after midnight of the window's start day.
// A wind-down at or before 09:00 (00:00–09:00) means "after midnight": the window ends
// on the NEXT day, so its end is shifted by 1440 and slots can reach 1440+ (e.g. 1440 = 00:00).
function waterDailyTimes(intervalMin, windDownTime) {
  const r = getReminderSettings({ waterIntervalMin: intervalMin, windDownTime });
  let windowEnd = r.windDownH * 60 + r.windDownM;
  if (windowEnd <= WATER_START_HOUR * 60) windowEnd += 1440;
  const times = [];
  for (let t = WATER_START_HOUR * 60; t < windowEnd; t += r.intervalMin) times.push(t);
  return times;
}

// A new day's state: daily fields wiped, notes, journal, lists and settings carried over from s.
// The one builder for midnight rollover, resetDay and the unreadable-state fallback (freshDay({}, …)).
function freshDay(s, today, habitStreak) {
  migrateHabitsV2(s);
  // Journal prompts expire at midnight: a previous day's are archived before the wipe, so nothing is silently lost.
  const promptDate = s.brPromptDate || s.date || today;
  const keepPrompts = promptDate === today;
  if (!keepPrompts) archiveBrPrompts(s.brPrompts, promptDate);
  return { date: today, habits:{}, br:'', brDone:false, todayPins: [null, null, null], dw:{}, dwLabel:{}, dwNotes:{}, windDown: {}, water:0, notes: s.notes || '', brPrompts: keepPrompts ? s.brPrompts || {} : {}, brPromptDate: today, habitStreak, dwCollapsed: s.dwCollapsed, waterReminderEnabled: s.waterReminderEnabled || false, waterReminderNext: null, windDownReminderEnabled: s.windDownReminderEnabled || false, windDownReminderNext: null, waterIntervalMin: getReminderSettings(s).intervalMin, windDownTime: getReminderSettings(s).windDownTime, waterQuickMl: getWaterQuickMl(s), waterGoalMl: getWaterGoalMl(s), customHabits: getCustomHabits(s), habitsV2: true, resetItems: getResetItems(s), streakHabits: Array.isArray(s.streakHabits) ? getStreakHabits(s) : null, progressColor: getProgressColor(s), doneColor: getDoneColor(s), focus: s.focus, ...briefKeep(s) };
}

// Writes the browser refused (storage full or blocked), by key, so "Try again" and "Export" can still reach them.
const _unsaved = {};
// Reads see an unsaved write first, so a second failed save builds on the first instead of on stale storage.
function storedRaw(key) { return key in _unsaved ? _unsaved[key] : localStorage.getItem(key); }

function getState() {
  try {
    const today = getToday();
    const s = JSON.parse(storedRaw(KEY) || '{}');
    migrateHabitsV2(s); // before the rollover below reads customHabits
    if (s.date !== today || !Array.isArray(s.todayPins)) {
      // New day, OR a stale pre-update schema from earlier today: freshDay rebuilds it.
      // Pins start empty; fillEmptySlots refills them from the to-do list's Dash Order at render.

      // Habit streak: increments only on a genuine day rollover (s.date !== today), never on the
      // same-day schema path. Requires every habit in getStreakHabits done on the day that just
      // ended, AND no gap (s.date exactly yesterday). A skipped day can't be verified, so it resets to 0.
      let habitStreak = s.habitStreak || 0;
      if (s.date && s.date !== today) {
        const y = new Date(); y.setDate(y.getDate() - 1);
        const noGap = s.date === y.toDateString();
        const streakKeys = getStreakHabits(s);
        const allHabitsDone = streakKeys.length > 0 && streakKeys.every(k => !!(s.habits && s.habits[k]));
        habitStreak = (noGap && allHabitsDone) ? habitStreak + 1 : 0;
      }
      return freshDay(s, today, habitStreak);
    }
    if (!Array.isArray(s.customHabits)) s.customHabits = [];
    return s;
  } catch {
    return freshDay({}, getToday(), 0);
  }
}
// Every stored key goes through these two: one parse guard, one write + native mirror.
function readKey(key) {
  try { return JSON.parse(storedRaw(key) || '{}') || {}; } catch { return null; } // null = unreadable
}
function storeRaw(key, value) {
  try { localStorage.setItem(key, value); delete _unsaved[key]; } catch { _unsaved[key] = value; }
  const bar = document.getElementById('save-error');
  if (bar) bar.hidden = !Object.keys(_unsaved).length;
}
function writeKey(key, obj) {
  const value = JSON.stringify(obj);
  storeRaw(key, value);
  backupToNative(key, value);
}
function retrySave() { for (const [k, v] of Object.entries(_unsaved)) storeRaw(k, v); }
function exportUnsaved() {
  const data = Object.fromEntries(Object.entries(_unsaved).map(([k, v]) => [k, JSON.parse(v)]));
  downloadFile(`dailydash-unsaved-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json');
}
function persist(s) { writeKey(KEY, s); }

// Separate key on purpose: the daily state object is rebuilt from scratch
// in three places (midnight rollover, resetDay, corrupt-JSON fallback) —
// a permanent log must not ride along with any of them.
const BRLOG_KEY = 'adhd_dashboard_brlog_v1';
function getBrLog() {
  const log = readKey(BRLOG_KEY) || {};
  return { entries: Array.isArray(log.entries) ? log.entries : [], lastExport: log.lastExport || null };
}
function persistBrLog(log) { writeKey(BRLOG_KEY, log); }

// The to-do list. Own key (like the journal log) so daily-state rebuilds never touch it.
const TASKS_KEY = 'adhd_dashboard_tasks_v1';

const STORE_KEYS = [KEY, BRLOG_KEY, TASKS_KEY];
let _nativeRestore = null; // while a restore is pending, backups pause so a fresh empty state can't overwrite the saved copy
function backupToNative(key, value) {
  if (!isNative()) return;
  if (_nativeRestore) return;
  try { Promise.resolve(window.Capacitor.Plugins.Preferences.set({ key, value })).catch(() => {}); } catch {}
}
// Restores all keys only when localStorage has none of them (e.g. WebView storage was wiped). True if anything came back.
async function restoreFromNativeBackup() {
  if (!isNative()) return false;
  // An unreadable tasks key is treated as missing, so the backup can refill it instead of being overwritten by the next add.
  const tasksBad = readKey(TASKS_KEY) === null;
  if (!tasksBad && STORE_KEYS.some(k => localStorage.getItem(k) !== null)) return false;
  if (tasksBad) localStorage.removeItem(TASKS_KEY);
  _nativeRestore = (async () => {
    const P = window.Capacitor.Plugins.Preferences;
    const backups = {};
    let restored = false;
    for (const key of STORE_KEYS) {
      const { value } = await P.get({ key });
      backups[key] = value;
      // Only fill a key still empty: anything the user wrote while we waited is kept.
      if (value != null && storedRaw(key) === null) { storeRaw(key, value); restored = true; }
    }
    // Writes made during the restore were not mirrored (backups pause), so mirror them now.
    for (const key of STORE_KEYS) {
      const cur = storedRaw(key);
      if (cur !== null && cur !== backups[key]) { try { await P.set({ key, value: cur }); } catch { /* backup is best-effort */ } }
    }
    return restored;
  })();
  try { return await _nativeRestore; } catch { return false; } finally { _nativeRestore = null; }
}
