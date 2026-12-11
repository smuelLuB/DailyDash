// Morning briefing page and its Open-Meteo weather.
// Each section is its own function returning '' when it has nothing to show (focus shows "No plan"),
// so sections are easy to add, reorder, or give buttons later.
const briefSec = (title, inner) => `<section class="brief-sec"><h3>${title}</h3>${inner}</section>`;
function renderBriefMasthead(s, now = new Date()) {
  const date = longDate(now).toUpperCase();
  return `<div class="brief-masthead"><div class="brief-date">${date}</div>${renderBriefWeather(s)}</div>`;
}

/* Weather: Open-Meteo (no key). Only a town name / coordinates leave the phone. */
const WET_CODES = c => (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95;
const SNOW_CODES = c => (c >= 71 && c <= 77) || c === 85 || c === 86;
const hour12 = h => (h % 12 || 12) + (h < 12 ? 'am' : 'pm');
function briefWeatherSummary(data, now = new Date()) {
  const code = data.current.weather_code;
  const sky = c => WET_CODES(c) ? 'rain' : SNOW_CODES(c) ? 'snow' : c <= 2 ? 'clear' : c === 45 || c === 48 ? 'fog' : 'cloudy';
  let text = sky(code);
  if (text !== 'rain' && text !== 'snow') {
    // shortcut: only today's remaining hours (forecast_days=1), so late-night opens see no look-ahead
    const { time, weather_code } = data.hourly;
    const nowH = data.current.time ? +data.current.time.slice(11, 13) : now.getHours(); // the town's hour, not the phone's
    const i = time.findIndex((t, k) => +t.slice(11, 13) > nowH && (WET_CODES(weather_code[k]) || SNOW_CODES(weather_code[k])));
    if (i >= 0) text = sky(weather_code[i]) + ' from ' + hour12(+time[i].slice(11, 13));
  }
  return { temp: Math.round(data.current.temperature_2m), text };
}
const WEATHER_TIMEOUT_MS = 8000;
let _briefTownOffline = false; // last geocode failed on the network (not "no such town"); fetchBriefWeather retries
// Resolves to coordinates, or null when no town matches. A network failure throws, so it is not mistaken for "no match".
async function geocodeTown(name) {
  const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(name) + '&count=1', { signal: AbortSignal.timeout(WEATHER_TIMEOUT_MS) });
  if (!r.ok) throw new Error('geocode ' + r.status);
  const hit = ((await r.json()).results || [])[0];
  return hit ? { lat: hit.latitude, lon: hit.longitude, name: hit.name } : null;
}
async function resolveBriefTown(town) {
  let geo = null;
  try { geo = town ? await geocodeTown(town) : null; _briefTownOffline = false; } catch { _briefTownOffline = true; }
  const s = getState();
  if (s.briefTown === town) { s.briefGeo = geo; persist(s); } // ignore a stale answer if the town changed meanwhile
  return geo;
}
async function fetchBriefWeather() {
  const b = getBriefSettings();
  const geo = b.geo || (b.town ? await resolveBriefTown(b.town) : null);
  if (!geo) return;
  try {
    const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=' + geo.lat + '&longitude=' + geo.lon +
      '&current=temperature_2m,weather_code&hourly=weather_code&forecast_days=1&timezone=auto', { signal: AbortSignal.timeout(WEATHER_TIMEOUT_MS) });
    if (!r.ok) return;
    const { temp, text } = briefWeatherSummary(await r.json());
    const s = getState();
    if (s.briefTown !== b.town) return; // the town changed while this was in flight
    s.briefWeather = { fetchedAt: Date.now(), temp, text };
    persist(s);
  } catch { /* offline: keep the last forecast */ }
}
function renderBriefWeather(s, now = Date.now()) {
  const w = s.briefWeather;
  if (!w || !getBriefSettings(s).geo) return '';
  const stale = now - w.fetchedAt > 3600e3;
  const when = new Date(w.fetchedAt);
  const day = when.toDateString() === new Date(now).toDateString() ? '' : DAYS[when.getDay()] + ' ';
  const label = stale ? ` (fetched ${day}${hhmm(when)})` : '';
  return `<div class="brief-weather"><i class="ti ti-cloud" aria-hidden="true"></i> ${w.temp}°, ${escapeHtml(w.text)}${label}</div>`;
}
function renderBriefFocus(s) {
  const items = getTodayFocus(s).filter(i => i.title);
  if (!items.length) return briefSec("Today's focus", '<p class="muted">No plan</p>');
  const line = (label, list) => list.length ? `<p>${label}: ${list.map(i => escapeHtml(i.title) + (i.overdue ? ' (overdue)' : '')).join(' · ')}</p>` : '';
  return briefSec("Today's focus",
    line('MIT', items.filter(i => i.slot === 'mit')) +
    line('Then', items.filter(i => i.slot !== 'mit')));
}
function renderBriefWork(s) {
  const today = stateIsoDate(s), store = getTaskStore();
  const line = (label, type) => {
    const ts = workSlotTasks(s, type, store).filter(Boolean);
    return ts.length ? `<p>${label}: ${ts.map(t => escapeHtml(t.title) + (isOverdue(t, today) ? ' (overdue)' : '')).join(' · ')}</p>` : '';
  };
  const html = line('Deep', 'deep') + line('Shallow', 'shallow');
  return html ? briefSec('Work', html) : '';
}
function renderBriefHabits(s) {
  return s.habitStreak > 0 ? briefSec('Habits', `<p>🔥 ${s.habitStreak}-day streak</p>`) : '';
}
function renderBriefComingUp(s, now = new Date()) {
  const items = datesInWindow(getPeopleStore(), now, getPeopleSettings(s).daysBefore);
  return items.length ? briefSec('Coming up', items.map(e => `<p>${escapeHtml(peopleLine(e))}</p>`).join('')) : '';
}
function buildBrief(s = getState(), now = new Date()) {
  return renderBriefMasthead(s, now) + renderBriefFocus(s) + renderBriefComingUp(s, now) + renderBriefWork(s) + renderBriefHabits(s);
}
// goTo('brief') runs this: render the page, then swap in the forecast once it arrives.
async function showBrief() {
  const body = document.getElementById('brief-body'), el = document.getElementById('brief');
  const s = getState();
  if (fillEmptySlots(s) | fillWorkSlots(s)) render(s); // both fill (no short-circuit); slots emptied since the last render (e.g. by the refresh button)
  body.innerHTML = buildBrief(s);
  await fetchBriefWeather();
  if (!el.hidden) body.innerHTML = buildBrief(); // pick up the fresh forecast
}
function openBrief() { return goTo('brief'); }
function closeBrief() { goTo('home'); }
// Tapping the briefing notification (ids 4000–4007) opens the page; the "+250ml" button on a
// water notification adds the quick-add amount (the plugin opens the app to run this).
function registerBriefTap() {
  try {
    nativeLN().addListener('localNotificationActionPerformed', ev => {
      const id = ev && ev.notification && ev.notification.id;
      const people = id >= 5000 && id < 5060;
      if (BRIEF_ALL_IDS.includes(id) || id === 2000 || people) { if (_drawerType) closeDrawer(); }
      if (BRIEF_ALL_IDS.includes(id)) openBrief();
      else if (id === 2000) goTo('winddown');
      else if (people) goTo('people');
      else if (ev.actionId === 'add-water') quickAddWater(getWaterQuickMl());
    });
  } catch {}
}
