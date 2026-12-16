// Morning briefing page, laid out as a newspaper front page, and its Open-Meteo weather.
// Each part is its own function returning '' when it has nothing to show,
// so parts are easy to add, reorder, or give buttons later.
const briefChip = (text, kind) => `<span class="brief-chip brief-chip-${kind}">${escapeHtml(text)}</span>`;
const briefChips = items => items.map(i => briefChip(i.title, i.overdue ? 'overdue' : 'task')).join(' and ');
const capFirst = t => t.charAt(0).toUpperCase() + t.slice(1);
function renderBriefMasthead(s, now = new Date()) {
  return `<div class="brief-dateline"><span>${longDate(now)} ${now.getFullYear()}</span><span>Morning edition</span></div>${renderBriefWeather(s)}`;
}

// The headline is written by fixed templates; the task title is never reworded.
const BRIEF_LATE = ['A day', 'Two days', 'Three days', 'Four days', 'Five days', 'Six days', 'Seven days', 'Eight days', 'Nine days'];
const BRIEF_OPENERS = ['Top story', "Today's lead", 'First up', 'Front page'];
const isoDays = (from, to) => Math.round((new Date(to + 'T00:00') - new Date(from + 'T00:00')) / 864e5);
// Returns { kicker, title, deck }: plain-text kicker; title and deck are HTML, user text already escaped.
function briefHeadline(s, now = new Date()) {
  const mit = getTodayFocus(s).find(i => i.slot === 'mit' && i.title);
  const soon = datesInWindow(getPeopleStore(), now, getPeopleSettings(s).daysBefore).find(e => e.days <= 1);
  if (soon) return { kicker: '', title: escapeHtml(capFirst(peopleLine(soon))),
    deck: mit ? 'Your top task: ' + briefChips([mit]) : 'Nothing else planned yet.' };
  if (!mit) return { kicker: '', title: 'Nothing planned yet', deck: 'Pick your top task on Home.' };
  const t = escapeHtml(mit.title);
  if (mit.done) return { kicker: '', title: 'Done already: ' + t, deck: 'Your top task is ticked off.' };
  if (mit.overdue) {
    const n = mit.dueDate ? isoDays(mit.dueDate, stateIsoDate(s)) : 0;
    const lead = n < 1 ? 'Due earlier today' : (n <= 9 ? BRIEF_LATE[n - 1] : n + ' days') + ' late';
    return { kicker: 'Overdue', title: lead + ': ' + t, deck: 'Do this before anything else today.' };
  }
  if (mit.dueDate === stateIsoDate(s)) return { kicker: '', title: 'Due today: ' + t, deck: 'Get it done before the day fills up.' };
  return { kicker: '', title: BRIEF_OPENERS[now.getDate() % BRIEF_OPENERS.length] + ': ' + t, deck: 'Your most important task today.' };
}
function renderBriefLead(s, now = new Date()) {
  const h = briefHeadline(s, now);
  return `<header class="brief-lead">${h.kicker ? `<p class="brief-kicker">${h.kicker}</p>` : ''}<h2 class="brief-headline">${h.title}</h2><p class="brief-deck">${h.deck}</p></header>`;
}

/* Weather: Open-Meteo (no key). Only a town name / coordinates leave the phone. */
const WET_CODES = c => (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95;
const SNOW_CODES = c => (c >= 71 && c <= 77) || c === 85 || c === 86;
const RAIN_FROM_H = 7, RAIN_HOURS = 16; // the rain bars cover 7am to 10pm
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
  // Chance of rain or snow for each bar hour of the forecast day; a missing hour or field is 0.
  const prob = data.hourly.precipitation_probability || [];
  const rain = Array.from({ length: RAIN_HOURS }, (_, k) => {
    const i = data.hourly.time.findIndex(t => +t.slice(11, 13) === RAIN_FROM_H + k);
    return i >= 0 && prob[i] != null ? prob[i] : 0;
  });
  const day = (data.daily || {}), round = v => (typeof v === 'number' ? Math.round(v) : null);
  return { temp: Math.round(data.current.temperature_2m), text, rain,
    hi: round((day.temperature_2m_max || [])[0]), lo: round((day.temperature_2m_min || [])[0]) };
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
      '&current=temperature_2m,weather_code&hourly=weather_code,precipitation_probability&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto', { signal: AbortSignal.timeout(WEATHER_TIMEOUT_MS) });
    if (!r.ok) return;
    const { temp, text, rain, hi, lo } = briefWeatherSummary(await r.json());
    const s = getState();
    if (s.briefTown !== b.town) return; // the town changed while this was in flight
    s.briefWeather = { fetchedAt: Date.now(), temp, text, rain, hi, lo };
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
  // shortcut: the phone's hour, not the town's; fine while the town is the one you are in
  const nowH = day ? -1 : new Date(now).getHours(); // a forecast for another day has no past or now
  const bars = Array.isArray(w.rain) && w.rain.length === RAIN_HOURS ? renderBriefRain(w.rain, label, nowH) : '';
  const hilo = typeof w.hi === 'number' && typeof w.lo === 'number' ? `<p class="brief-hilo">High ${w.hi}°<br>Low ${w.lo}°</p>` : '';
  return `<div class="brief-weather"><div class="brief-now"><div class="brief-temp">${w.temp}°</div>${hilo}</div><div class="brief-forecast"><p class="brief-sky">${escapeHtml(capFirst(w.text))}${label}</p>${bars}</div></div>`;
}
// One bar per hour from RAIN_FROM_H; height = chance of rain or snow, likely (RAIN_LIKELY+) bars in the accent colour.
// `stale` is the " (fetched …)" note, so an old forecast is not read out as today's.
// Hours before `nowH` are dimmed and `nowH` is marked; -1 marks nothing.
const RAIN_LIKELY = 30;
function renderBriefRain(rain, stale = '', nowH = -1) {
  const max = Math.max(...rain), last = RAIN_FROM_H + RAIN_HOURS - 1;
  const said = max ? `, highest ${max}% at ${hour12(RAIN_FROM_H + rain.indexOf(max))}` : ': dry all day';
  const when = h => nowH < 0 ? '' : h < nowH ? ' past' : h === nowH ? ' now' : '';
  const bars = rain.map((p, k) => `<span class="brief-bar${p >= RAIN_LIKELY ? ' wet' : ''}${when(RAIN_FROM_H + k)}" style="height:${Math.max(6, p)}%"></span>`).join('');
  return `<div class="brief-bars" role="img" aria-label="Chance of rain or snow by hour${stale}${said}">${bars}</div>` +
    `<div class="brief-bar-labels" aria-hidden="true"><span>${hour12(RAIN_FROM_H)}</span><span>${hour12(Math.ceil((RAIN_FROM_H + last) / 2))}</span><span>${hour12(last)}</span></div>`;
}
function renderBriefFocus(s) {
  const then = getTodayFocus(s).filter(i => i.slot !== 'mit' && i.title);
  return then.length ? `<p>After that, ${briefChips(then)}.</p>` : '';
}
function renderBriefWork(s) {
  const today = stateIsoDate(s), store = getTaskStore();
  const part = (label, type) => {
    const ts = workSlotTasks(s, type, store).filter(Boolean).map(t => ({ title: t.title, overdue: isOverdue(t, today) }));
    return ts.length ? `<p>${label}: ${briefChips(ts)}.</p>` : '';
  };
  return part('Deep work', 'deep') + part('Shallow work', 'shallow');
}
function renderBriefHabits(s) {
  const n = s.habitStreak;
  // The streak may count only the habits picked in Settings, so never claim "every habit".
  return n > 0 ? `<p>Habit streak: ${briefChip(n + (n === 1 ? ' day' : ' days') + ' in a row', 'good')}.</p>` : '';
}
function renderBriefComingUp(s, now = new Date()) {
  const [first, ...rest] = datesInWindow(getPeopleStore(), now, getPeopleSettings(s).daysBefore);
  if (!first) return '';
  const on = new Date(now.getFullYear(), now.getMonth(), now.getDate() + first.days);
  const nudge = openGiftCount(first.person) ? '' : '<p class="brief-people-nudge">No gift ideas yet</p>';
  const also = rest.map(e => `<p class="brief-people-also">Also: ${escapeHtml(peopleLine(e))}</p>`).join('');
  // Within a day the headline already says peopleLine(first) (briefHeadline), so name the date here instead.
  const title = first.days <= 1 ? `${first.date.label} · ${first.person.name}` : peopleLine(first);
  return `<section class="brief-people" aria-label="Coming up">` +
    `<div class="brief-tile" aria-hidden="true"><span>${DAYS[on.getDay()].slice(0, 3)}</span><b>${on.getDate()}</b></div>` +
    `<div class="brief-people-text"><h3>${escapeHtml(title)}</h3>${nudge}${also}` +
    `<button type="button" class="brief-people-btn" onclick="openPeoplePage()">Open People</button></div></section>`;
}
function buildBrief(s = getState(), now = new Date()) {
  const story = renderBriefFocus(s) + renderBriefWork(s) + renderBriefHabits(s);
  return renderBriefMasthead(s, now) + renderBriefLead(s, now) + (story ? `<div class="brief-story">${story}</div>` : '') + renderBriefComingUp(s, now);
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
