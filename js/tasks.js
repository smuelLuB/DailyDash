// The to-do task store, the Dash Order (what comes first) and the three dashboard slots.
const TASK_STATUSES = ['in_progress', 'next', 'waiting', 'later'];
const TASK_TAGS = ['work', 'personal'];
const WORK_TYPES = ['deep', 'shallow'];
function makeTask(f = {}) {
  return {
    id: f.id || 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    title: String(f.title ?? ''),
    createdAt: f.createdAt || new Date().toISOString(),
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(f.dueDate) ? f.dueDate : null, // storage is a trust boundary: only well-formed values reach the DOM
    dueTime: /^\d{4}-\d{2}-\d{2}$/.test(f.dueDate) && HHMM_RE.test(f.dueTime) ? f.dueTime : null,
    importance: [1, 2, 3].includes(f.importance) ? f.importance : 0,
    tag: TASK_TAGS.includes(f.tag) ? f.tag : 'personal',
    workType: f.tag === 'work' && WORK_TYPES.includes(f.workType) ? f.workType : null, // deep/shallow, Work tasks only
    status: TASK_STATUSES.includes(f.status) ? f.status : 'later',
    reminders: Array.isArray(f.reminders) ? f.reminders : [],
    repeat: f.repeat || null,
    completedAt: f.completedAt || null,
    notes: typeof f.notes === 'string' ? f.notes : '',
  };
}
function getTaskStore() {
  const raw = readKey(TASKS_KEY) || {};
  const list = Array.isArray(raw.tasks) ? raw.tasks : [];
  return { tasks: list.filter(t => t && typeof t.id === 'string' && typeof t.title === 'string' && t.title.trim()).map(makeTask) };
}
function persistTaskStore(store) { writeKey(TASKS_KEY, store); }
function addTask(fields) {
  const store = getTaskStore();
  const t = makeTask(fields);
  store.tasks.push(t);
  persistTaskStore(store);
  return t;
}
function updateTask(id, patch) {
  const store = getTaskStore();
  const i = store.tasks.findIndex(t => t.id === id);
  if (i < 0) return null;
  store.tasks[i] = makeTask({ ...store.tasks[i], ...patch, id });
  persistTaskStore(store);
  return store.tasks[i];
}
function deleteTask(id) {
  const store = getTaskStore();
  const next = store.tasks.filter(t => t.id !== id);
  if (next.length === store.tasks.length) return false;
  store.tasks = next;
  persistTaskStore(store);
  return true;
}
const findTask = (id, store = getTaskStore()) => (id && store.tasks.find(t => t.id === id)) || null;
// The task pinned in dashboard slot i (0 = MIT), or null.
const pinnedTask = (s, i, store) => findTask((s.todayPins || [])[i], store);
function setTaskDone(id, done) {
  return updateTask(id, { completedAt: done ? new Date().toISOString() : null });
}
// The state's day (s.date is a toDateString() value) as 'YYYY-MM-DD'.
function stateIsoDate(s) { return isoDate(new Date(s.date)); }

// What comes first on a given day. Pure functions; the dashboard slots, Wind-down and briefing all read through them.
const DASH_TIERS = [{ n: 1, label: 'Overdue' }, { n: 2, label: 'Due soon' }, { n: 3, label: 'Important' }, { n: 4, label: 'Backlog' }];
function dashTier(t, planDate) {
  if (t.dueDate) {
    if (t.dueDate < planDate) return 1;
    const [y, m, d] = planDate.split('-').map(Number);
    if (t.dueDate <= isoDate(new Date(y, m - 1, d + 1))) return 2;
  }
  return t.importance > 0 ? 3 : 4;
}
// Late and not ticked off. The one rule behind every overdue mark (to-do page, dashboard slots, briefing).
// A task due today with a time that has already passed is late too; `now` is 'HH:MM' (omit to ignore times).
function isOverdue(t, today, now = nowHHMM()) {
  if (!t || !t.dueDate || t.completedAt) return false;
  return t.dueDate < today || (t.dueDate === today && !!t.dueTime && !!now && t.dueTime < now);
}
function nowHHMM() { return hhmm(new Date()); }
// Slot badges only; cheap enough to run every minute and when the app is reopened.
function syncSlotBadges(s, store = getTaskStore()) {
  const today = stateIsoDate(s);
  SLOT_IDS.forEach((id, i) => { document.getElementById(id + '-od').hidden = !isOverdue(pinnedTask(s, i, store), today); });
}
const OVERDUE_BADGE = '<span class="overdue-badge"><i class="ti ti-clock-exclamation" aria-hidden="true"></i>Overdue</span>';
const dueKey = t => t.dueDate ? t.dueDate + ' ' + (t.dueTime || '23:59') : null;
const cmpDue = (a, b) => { const x = dueKey(a), y = dueKey(b); return x && y ? cmpStr(x, y) : x ? -1 : y ? 1 : 0; }; // undated last
const importanceRank = t => t.importance || 4; // 1<2<3<off
function cmpDash(planDate) {
  return (a, b) => {
    const ta = dashTier(a, planDate), tb = dashTier(b, planDate);
    let c = ta - tb;
    if (!c && ta <= 2) c = cmpDue(a, b) || importanceRank(a) - importanceRank(b);
    else if (!c && ta === 3) c = importanceRank(a) - importanceRank(b) || cmpDue(a, b) || cmpStr(a.createdAt, b.createdAt);
    else if (!c) c = cmpDue(a, b) || cmpStr(a.createdAt, b.createdAt);
    return c || cmpStr(a.createdAt, b.createdAt) || cmpStr(a.id, b.id);
  };
}
function dashOrder(tasks, planDate) {
  return tasks.filter(t => !t.completedAt).sort(cmpDash(planDate));
}
function pickThree(tasks, planDate, excludeIds = []) {
  return dashOrder(tasks, planDate).filter(t => !t.workType && t.status !== 'waiting' && !excludeIds.includes(t.id)).slice(0, 3);
}

// A slot is done when its pinned task exists and is completed.
function slotDone(s, i, store = getTaskStore()) {
  const t = pinnedTask(s, i, store);
  return !!(t && t.completedAt);
}

// Today's three: fill any empty or dangling slot from the Dash Order. Filled slots are never replaced.
function fillEmptySlots(s, store = getTaskStore()) {
  const pins = [0, 1, 2].map(i => (Array.isArray(s.todayPins) && s.todayPins[i]) || null);
  const keep = pins.map(id => (id && store.tasks.some(t => t.id === id && !t.workType)) ? id : null);
  if (keep.includes(null)) {
    const picks = pickThree(store.tasks, stateIsoDate(s), keep.filter(Boolean));
    keep.forEach((id, i) => { if (!id && picks.length) keep[i] = picks.shift().id; });
  }
  if (!Array.isArray(s.todayPins) || keep.some((id, i) => id !== s.todayPins[i])) { s.todayPins = keep; if (!_nativeRestore) persist(s); return true; } // mid-restore: show it, but write nothing
  return false;
}
// Button: refill all three slots from Dash Order now (done ones are replaced too). Otherwise slots only re-pick at midnight.
function confirmRepick() {
  if (confirm("Replace today's three with a fresh pick? Ticks you've earned stay in your progress.")) repickSlots();
}
function repickSlots() {
  if (_nativeRestore) return; // a tap mid-restore must not write a fresh empty state over the backup
  const s = getState();
  s.slotCredit = slotsDoneToday(s); // ticks already earned stay in the progress bar
  s.todayPins = [null, null, null];
  persist(s);
  render(s);
}
const SLOT_IDS = ['mit', 't2', 't3'], SLOT_CHECK_IDS = ['mit-check', 't2c', 't3c'];
// Ticking a slot completes the task itself, so the list and the dashboard never disagree.
function toggleSlot(i) {
  const s = getState();
  const t = pinnedTask(s, i);
  if (!t) return;
  setTaskDone(t.id, !t.completedAt);
  render(s);
  if (!t.completedAt) pulseCheck(document.getElementById(SLOT_CHECK_IDS[i]));
}
// Morning briefing's data source: today's three, read-only.
function getTodayFocus(s = getState()) {
  const store = getTaskStore();
  return SLOT_IDS.map((slot, i) => {
    const t = pinnedTask(s, i, store);
    return { slot, title: t ? t.title : null, done: !!(t && t.completedAt), overdue: isOverdue(t, stateIsoDate(s)), dueDate: t ? t.dueDate || null : null };
  });
}

// Slot ticks earned today: banked by repickSlots plus the current ones, never more than the three slots.
function slotsDoneToday(s, store = getTaskStore()) {
  return Math.min(3, (s.slotCredit || 0) + [0, 1, 2].filter(i => slotDone(s, i, store)).length);
}
