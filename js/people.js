// People page data: the people store (own key, like tasks) and the pure date rules.
const PEOPLE_LIMITS = { name: 60, label: 40, gift: 80, notes: 2000, dates: 10, gifts: 30, group: 30, groups: 2 };
const PEOPLE_GROUPS = ['Family', 'Friends', 'Work']; // built-in labels; custom ones come from the people who use them
const sameGroup = (a, b) => a.toLowerCase() === b.toLowerCase();
// Trimmed, capped, no repeats in any case; keeps the first spelling.
function cleanGroups(list, max = PEOPLE_LIMITS.groups) {
  const out = [];
  for (const g of Array.isArray(list) ? list : []) {
    const name = _str(g, PEOPLE_LIMITS.group);
    if (name && out.length < max && !out.some(x => sameGroup(x, name))) out.push(name);
  }
  return out;
}
const _str = (v, max) => (typeof v === 'string' ? v.trim() : '').slice(0, max);
function daysInMonth(month) { return [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]; } // Feb = 29: the most a date may hold

function getPeopleStore() {
  const raw = readKey(PEOPLE_KEY);
  const year = new Date().getFullYear();
  const people = [];
  for (const p of raw && Array.isArray(raw.people) ? raw.people : []) {
    if (!p || typeof p.id !== 'string' || !p.id) continue;
    const name = _str(p.name, PEOPLE_LIMITS.name);
    if (!name) continue;
    const dates = (Array.isArray(p.dates) ? p.dates : []).filter(d => d && typeof d.id === 'string' && d.id
      && Number.isInteger(d.month) && d.month >= 1 && d.month <= 12 && Number.isInteger(d.day) && d.day >= 1 && d.day <= daysInMonth(d.month))
      .slice(0, PEOPLE_LIMITS.dates)
      .map(d => ({ id: d.id, label: _str(d.label, PEOPLE_LIMITS.label), month: d.month, day: d.day, year: intIn(d.year, 1900, year, null) }));
    const gifts = (Array.isArray(p.gifts) ? p.gifts : []).filter(g => g && typeof g.id === 'string' && g.id && _str(g.text, 1))
      .slice(0, PEOPLE_LIMITS.gifts).map(g => ({ id: g.id, text: _str(g.text, PEOPLE_LIMITS.gift), given: g.given === true }));
    const createdAt = typeof p.createdAt === 'string' ? p.createdAt : ''; // no fresh Date here: a changing value would defeat the rebook signature
    people.push({ id: p.id, name, dates, notes: typeof p.notes === 'string' ? p.notes.slice(0, PEOPLE_LIMITS.notes) : '', gifts, groups: cleanGroups(p.groups),
      createdAt, updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : createdAt });
  }
  return { people };
}
function persistPeopleStore(store) {
  writeKey(PEOPLE_KEY, store);
  reminders.schedulePeople({ force: true }).catch(() => {}); // fire-and-forget; a no-op on the web
}
// A day's notification id, 5000–5059, from the calendar date (not the booking day), so a later rebook can leave today's delivered alert alone.
function peopleNotifId(day) { return 5000 + Math.round(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / 86400000) % 60; }
// One notification per day for the next 60 days, each carrying that morning's live text; today's is skipped once its time has passed.
function peopleBookings(store, settings, now) {
  const out = [];
  for (let k = 0; k < 60; k++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + k);
    const entries = datesInWindow(store, day, settings.daysBefore);
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), settings.h, settings.m);
    if (entries.length && at > now) out.push({ id: peopleNotifId(day), body: entries.map(peopleLine).join(' · '), at });
  }
  return out;
}

// Next time a month/day falls on or after `today` (a Date). 29 Feb becomes 28 Feb in non-leap years.
function nextOccurrence(date, today) {
  const at = y => new Date(y, date.month - 1, Math.min(date.day, new Date(y, date.month, 0).getDate()));
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const d = at(t.getFullYear());
  return d >= t ? d : at(t.getFullYear() + 1);
}
// Calendar days between local midnights; round, not floor, so a DST hour can't shift the count.
function daysUntil(date, today) {
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((nextOccurrence(date, today) - t) / 86400000);
}
// Age turned on the next occurrence, only when the year is known and gives 1 or more.
function dateAge(date, today) {
  const age = date.year ? nextOccurrence(date, today).getFullYear() - date.year : null;
  return age >= 1 ? age : null;
}
function datesInWindow(store, today, n) {
  const out = [];
  for (const person of store.people) for (const d of person.dates) {
    const days = daysUntil(d, today);
    if (days > n) continue;
    out.push({ person, date: d, days, age: dateAge(d, today) });
  }
  return out.sort((a, b) => a.days - b.days || a.person.name.localeCompare(b.person.name));
}
function peopleWhen(days) { return days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`; }
const isBirthday = d => d.label.trim().toLowerCase() === 'birthday';
function openGiftCount(p) { return p.gifts.filter(g => !g.given).length; }
function peopleLine(e) {
  if (e.age && isBirthday(e.date)) return `${e.person.name} turns ${e.age} ${peopleWhen(e.days)}`;
  return `${e.date.label} (${e.person.name})${e.age ? ` ${e.age} years` : ''} ${peopleWhen(e.days)}`;
}

// ── People page ──
function openPeoplePage() { goTo('people'); }
function closePeoplePage() { goTo('home'); }
const PEOPLE_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Soonest date first; people without dates last, A to Z.
function peopleSorted(store, today) {
  const soonest = p => p.dates.length ? Math.min(...p.dates.map(d => daysUntil(d, today))) : Infinity;
  return store.people.slice().sort((a, b) => { const x = soonest(a), y = soonest(b); return x === y ? a.name.localeCompare(b.name) : x < y ? -1 : 1; });
}
function personCardHtml(p, today, daysBefore) {
  const open = openGiftCount(p);
  const gift = open ? `<span class="person-gifts" aria-label="${open} gift idea${open === 1 ? '' : 's'}"><i class="ti ti-gift" aria-hidden="true"></i> ${open}</span>` : '';
  const dates = p.dates.map(d => ({ d, days: daysUntil(d, today) })).sort((a, b) => a.days - b.days).map(({ d, days }) => {
    const age = dateAge(d, today);
    const when = days === 0 ? ' · today' : days <= daysBefore ? ` · in ${days}d` : '';
    return `<span class="person-date${days <= daysBefore ? ' soon' : ''}">${escapeHtml(d.label)} · ${d.day} ${PEOPLE_MONTHS[d.month - 1]}${when}${age ? (isBirthday(d) ? ` · turns ${age}` : ` · ${age} years`) : ''}</span>`;
  }).join('');
  return `<button type="button" class="person-card" data-id="${escapeHtml(p.id)}" onclick="openDrawer('person-edit', event, this.dataset.id)"><span class="person-top"><span class="person-name">${escapeHtml(p.name)}</span>${gift}</span>${dates}</button>`;
}
// Every label to offer: the built-ins, then custom labels in use, A to Z. A custom spelling of a built-in folds into it.
function peopleGroupNames(store) {
  const custom = cleanGroups(store.people.flatMap(p => p.groups), Infinity).filter(g => !PEOPLE_GROUPS.some(b => sameGroup(b, g)));
  return PEOPLE_GROUPS.concat(custom.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })));
}
function renderPeoplePage() {
  const list = document.getElementById('people-list');
  const store = getPeopleStore(), today = new Date(), daysBefore = getPeopleSettings().daysBefore;
  const people = peopleSorted(store, today);
  const cards = ps => ps.map(p => personCardHtml(p, today, daysBefore)).join('');
  if (!people.length) {
    list.innerHTML = '<p class="person-empty">No one added yet</p><button type="button" class="person-add-btn" onclick="openDrawer(\'person-add\')">Add person</button>';
    return;
  }
  if (!people.some(p => p.groups.length)) { list.innerHTML = cards(people); return; }
  // A person shows under each of their labels; empty labels are hidden.
  const sections = peopleGroupNames(store).map(g => [g, people.filter(p => p.groups.some(x => sameGroup(x, g)))])
    .concat([['No label', people.filter(p => !p.groups.length)]]);
  list.innerHTML = sections.filter(([, ps]) => ps.length).map(([g, ps]) =>
    `<section class="todo-tier"><h3 class="todo-tier-head"><span class="todo-tier-label">${escapeHtml(g)}</span></h3>${cards(ps)}</section>`).join('');
}

// ── Person sheet (drawer 'person-add' / 'person-edit') ──
let _personSheetId = null, _personGifts = []; // gifts are held here until Save for a new person; an existing person saves them at once
const newPeopleId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
function validatePerson(d) {
  if (!d.name) return 'Add a name';
  const max = new Date().getFullYear();
  for (const x of d.dates) {
    if (!x.label) return 'Each date needs a label';
    if (x.year !== null && !(Number.isInteger(x.year) && x.year >= 1900 && x.year <= max)) return 'Year must be 1900–' + max;
  }
  return '';
}
// The input validatePerson's first error is about, for focus.
function personErrorField(d) {
  if (!d.name) return document.getElementById('ps-name');
  const rows = document.querySelectorAll('.ps-date-row');
  const i = d.dates.findIndex(x => validatePerson({ name: 'x', dates: [x] }));
  return rows[i].querySelector(d.dates[i].label ? '.ps-year' : '.ps-label');
}
function dayOptionsHtml(month, day) {
  let h = '';
  for (let i = 1; i <= daysInMonth(month); i++) h += `<option value="${i}"${i === day ? ' selected' : ''}>${i}</option>`;
  return h;
}
function personDateRowHtml(d) {
  const months = PEOPLE_MONTHS.map((m, i) => `<option value="${i + 1}"${i + 1 === d.month ? ' selected' : ''}>${m}</option>`).join('');
  return `<div class="ps-date-row" data-id="${escapeHtml(d.id)}">
    <input class="sheet-input ps-label" type="text" maxlength="${PEOPLE_LIMITS.label}" placeholder="Birthday" aria-label="Date label" value="${escapeHtml(d.label)}">
    <select class="sheet-input ps-day" aria-label="Day">${dayOptionsHtml(d.month, d.day)}</select>
    <select class="sheet-input ps-month" aria-label="Month" onchange="syncPersonDays(this)">${months}</select>
    <input class="sheet-input ps-year" type="text" inputmode="numeric" maxlength="4" placeholder="Year" aria-label="Year (optional)" value="${d.year || ''}">
    <button type="button" class="ps-x" aria-label="Remove date" onclick="removePersonDateRow(this)"><i class="ti ti-x" aria-hidden="true"></i></button>
  </div>`;
}
function syncPersonDays(monthSel) {
  const daySel = monthSel.parentNode.querySelector('.ps-day');
  daySel.innerHTML = dayOptionsHtml(Number(monthSel.value), Math.min(Number(daySel.value), daysInMonth(Number(monthSel.value))));
}
function syncAddDateBtn() { document.getElementById('ps-add-date').hidden = document.querySelectorAll('.ps-date-row').length >= PEOPLE_LIMITS.dates; }
function addPersonDateRow() {
  if (document.querySelectorAll('.ps-date-row').length >= PEOPLE_LIMITS.dates) return;
  document.getElementById('ps-dates').insertAdjacentHTML('beforeend', personDateRowHtml({ id: newPeopleId('d'), label: '', month: 1, day: 1, year: null }));
  syncAddDateBtn();
}
function removePersonDateRow(btn) { btn.closest('.ps-date-row').remove(); syncAddDateBtn(); }
function giftsHtml() {
  const row = g => `<li class="ps-gift${g.given ? ' given' : ''}"><label><input type="checkbox" ${g.given ? 'checked' : ''} data-id="${escapeHtml(g.id)}" onchange="toggleGift(this.dataset.id)"> <span>${escapeHtml(g.text)}</span></label><button type="button" class="ps-x" aria-label="Remove ${escapeHtml(g.text)}" data-id="${escapeHtml(g.id)}" onclick="removeGift(this.dataset.id)"><i class="ti ti-x" aria-hidden="true"></i></button></li>`;
  return _personGifts.filter(g => !g.given).concat(_personGifts.filter(g => g.given)).map(row).join('');
}
function giftsChanged() {
  document.getElementById('ps-gift-list').innerHTML = giftsHtml();
  if (!_personSheetId) return;
  const store = getPeopleStore(), p = store.people.find(x => x.id === _personSheetId);
  if (p) { p.gifts = _personGifts.map(g => ({ ...g })); p.updatedAt = new Date().toISOString(); persistPeopleStore(store); }
  if (currentPage() === 'people') renderPeoplePage(); // the card's open-gift count
}
function addGiftIdea() {
  const input = document.getElementById('ps-gift-input'), text = input.value.trim().slice(0, PEOPLE_LIMITS.gift);
  if (!text) return;
  if (_personGifts.length >= PEOPLE_LIMITS.gifts) { document.getElementById('ps-error').textContent = `Up to ${PEOPLE_LIMITS.gifts} gift ideas`; return; }
  _personGifts.push({ id: newPeopleId('g'), text, given: false });
  input.value = '';
  giftsChanged();
}
function toggleGift(id) {
  const g = _personGifts.find(x => x.id === id);
  if (!g) return;
  g.given = !g.given;
  giftsChanged();
  const box = [...document.querySelectorAll('#ps-gift-list input')].find(b => b.dataset.id === id); // the list was rebuilt
  if (box) box.focus();
}
function removeGift(id) {
  _personGifts = _personGifts.filter(g => g.id !== id);
  giftsChanged();
  const err = document.getElementById('ps-error');
  if (err.textContent === `Up to ${PEOPLE_LIMITS.gifts} gift ideas`) err.textContent = ''; // the gift limit no longer applies; keep any other message
  document.getElementById('ps-gift-input').focus();
}
function personGroupChipHtml(name, on) {
  return `<button type="button" class="todo-chip" data-value="${escapeHtml(name)}" aria-pressed="${on}" onclick="togglePersonGroup(this)">${escapeHtml(name)}</button>`;
}
const GROUPS_FULL_MSG = `Up to ${PEOPLE_LIMITS.groups} labels`;
// True, with the message shown, when no further label may be pressed; clears the message once there is room.
function personGroupsFull() {
  const full = document.querySelectorAll('#ps-groups .todo-chip[aria-pressed="true"]').length >= PEOPLE_LIMITS.groups;
  const err = document.getElementById('ps-error');
  // The same message again gets a trailing no-break space, so the role="alert" box is read out again.
  if (full) err.textContent = err.textContent === GROUPS_FULL_MSG ? GROUPS_FULL_MSG + ' ' : GROUPS_FULL_MSG;
  else if (err.textContent.startsWith(GROUPS_FULL_MSG)) err.textContent = ''; // keep any save error
  return full;
}
function togglePersonGroup(btn) {
  const on = btn.getAttribute('aria-pressed') !== 'true';
  if (on && personGroupsFull()) return;
  btn.setAttribute('aria-pressed', String(on));
  if (!on) personGroupsFull();
}
// Adds a label from the text box, pressed; a name already offered (any case) presses that chip instead.
// False (text kept) when two labels are already pressed.
function addPersonGroup() {
  const input = document.getElementById('ps-group-input'), name = input.value.trim().slice(0, PEOPLE_LIMITS.group);
  if (!name) return true;
  const box = document.getElementById('ps-groups');
  const chip = [...box.querySelectorAll('.todo-chip')].find(c => sameGroup(c.dataset.value, name));
  if (!(chip && chip.getAttribute('aria-pressed') === 'true') && personGroupsFull()) { input.focus(); return false; }
  if (chip) chip.setAttribute('aria-pressed', 'true');
  else box.insertAdjacentHTML('beforeend', personGroupChipHtml(name, true));
  input.value = '';
  return true;
}
function buildPersonSheet(id) {
  const p = id ? getPeopleStore().people.find(x => x.id === id) : null;
  if (id && !p) return '<p class="todo-empty">That person is gone.</p>';
  _personGifts = p ? p.gifts.map(g => ({ ...g })) : [];
  const groups = peopleGroupNames(getPeopleStore()).map(g => personGroupChipHtml(g, !!p && p.groups.some(x => sameGroup(x, g)))).join('');
  return `<form id="person-sheet" onsubmit="savePersonSheet(); return false;">
    <label class="sheet-label" for="ps-name">Name</label>
    <input class="sheet-input" id="ps-name" type="text" maxlength="${PEOPLE_LIMITS.name}" placeholder="Who is it?" value="${p ? escapeHtml(p.name) : ''}">
    <span class="sheet-label" id="ps-groups-label">Labels</span>
    <div class="todo-chips" id="ps-groups" role="group" aria-labelledby="ps-groups-label">${groups}</div>
    <div class="ps-gift-add"><input class="sheet-input" id="ps-group-input" type="text" maxlength="${PEOPLE_LIMITS.group}" placeholder="New label" aria-label="New label" onkeydown="if (event.key === 'Enter') { event.preventDefault(); addPersonGroup(); }"><button type="button" class="ps-link" onclick="addPersonGroup()">+ Add</button></div>
    <span class="sheet-label">Dates</span>
    <div id="ps-dates">${p ? p.dates.map(personDateRowHtml).join('') : ''}</div>
    <button type="button" class="ps-link" id="ps-add-date" onclick="addPersonDateRow()"${p && p.dates.length >= PEOPLE_LIMITS.dates ? ' hidden' : ''}>+ Add date</button>
    <label class="sheet-label" for="ps-notes">Notes</label>
    <textarea class="sheet-input" id="ps-notes" maxlength="${PEOPLE_LIMITS.notes}">${p ? escapeHtml(p.notes) : ''}</textarea>
    <label class="sheet-label" for="ps-gift-input">Gift ideas</label>
    <div class="ps-gift-add"><input class="sheet-input" id="ps-gift-input" type="text" maxlength="${PEOPLE_LIMITS.gift}" placeholder="An idea" onkeydown="if (event.key === 'Enter') { event.preventDefault(); addGiftIdea(); }"><button type="button" class="ps-link" onclick="addGiftIdea()">Add</button></div>
    <ul class="ps-gifts" id="ps-gift-list">${giftsHtml()}</ul>
    <p id="ps-error" class="ps-error" role="alert"></p>
    <div class="sheet-actions">
      <button type="submit" class="sheet-save">Save</button>
      ${p ? '<button type="button" class="sheet-delete" onclick="deletePersonFromSheet()">Delete</button>' : ''}
    </div>
  </form>`;
}
function savePersonSheet() {
  const dates = [...document.querySelectorAll('.ps-date-row')].map(r => {
    const y = r.querySelector('.ps-year').value.trim();
    return { id: r.dataset.id, label: r.querySelector('.ps-label').value.trim(), month: Number(r.querySelector('.ps-month').value), day: Number(r.querySelector('.ps-day').value), year: y === '' ? null : /^\d+$/.test(y) ? Number(y) : NaN };
  });
  const draft = { name: document.getElementById('ps-name').value.trim(), dates };
  const err = validatePerson(draft);
  document.getElementById('ps-error').textContent = err;
  if (err) { personErrorField(draft).focus(); return; }
  const store = getPeopleStore(), now = new Date().toISOString();
  if (!addPersonGroup()) return; // a label typed but not added still counts; no room → don't save without it
  const groups = cleanGroups([...document.querySelectorAll('#ps-groups .todo-chip[aria-pressed="true"]')].map(c => c.dataset.value));
  const fields = { name: draft.name, dates, groups, notes: document.getElementById('ps-notes').value, gifts: _personGifts.map(g => ({ ...g })), updatedAt: now };
  const p = store.people.find(x => x.id === _personSheetId) || (store.people.push({ id: newPeopleId('p'), createdAt: now }), store.people[store.people.length - 1]);
  Object.assign(p, fields);
  persistPeopleStore(store);
  renderPeoplePage(); // render first so closeDrawer's focus lands on something that still exists
  closeDrawer();
  const card = [...document.querySelectorAll('.person-card')].find(c => c.dataset.id === p.id);
  if (card) card.focus();
}
function deletePersonFromSheet() {
  const store = getPeopleStore(), p = store.people.find(x => x.id === _personSheetId);
  if (!p || !confirm('Delete ' + p.name + '?')) return;
  store.people = store.people.filter(x => x !== p);
  persistPeopleStore(store);
  renderPeoplePage();
  closeDrawer();
}
