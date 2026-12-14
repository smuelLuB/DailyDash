// Page switching: Home plus full-screen pages, one visible at a time, remembered for the day (s.page).
// The carousel wraps round: Wind-down and Briefing stay in the middle, furthest from Home;
// a new page goes on one side of them, nearer Home (right of Home: before Wind-down; left: after Briefing).
const NAV_PAGES = [
  { id: 'home', label: 'Home', icon: 'ti-home' },
  { id: 'tasks', label: 'Tasks', icon: 'ti-list-check' },
  { id: 'work', label: 'Work', icon: 'ti-pencil' },
  { id: 'habits', label: 'Habits', icon: 'ti-checks' },
  { id: 'winddown', label: 'Wind-down', icon: 'ti-moon' },
  { id: 'brief', label: 'Briefing', icon: 'ti-news' },
  { id: 'people', label: 'People', icon: 'ti-users' },
  { id: 'library', label: 'Library', icon: 'ti-books' },
];
const PAGE_EL = { tasks: 'todo-page', habits: 'habits-page', people: 'people-page', library: 'library-page', work: 'work-page', winddown: 'winddown-page', brief: 'brief' };
const PAGE_LINK = { tasks: 'tasks-title-btn', habits: 'habits-title-btn', work: 'work-title-btn' }; // dashboard section title that opens the page
const _onPageShown = []; // (page) => void hooks, run after every goTo
let _homeOpener = null;
function getPage(s) { return s && NAV_PAGES.some(p => p.id === s.page) ? s.page : 'home'; }
function currentPage() {
  return Object.keys(PAGE_EL).find(p => { const el = document.getElementById(PAGE_EL[p]); return el && !el.hidden; }) || 'home';
}
// History contract: Home is the base entry; leaving it pushes one, so a single back returns Home. The hash is cosmetic.
function navUrl(page) { return page === 'home' ? location.pathname + location.search : '#' + page; }
function navHistory(method, state, url) { try { history[method](state, '', url); } catch (e) {} } // a srcdoc/opaque document refuses URLs: history is best-effort
let _skipPop = 0; // popstates caused by closeDrawer's own history.back(): nothing to do but tidy the URL
function goTo(page, opts = {}) {
  if (!NAV_PAGES.some(p => p.id === page)) page = 'home';
  if (!opts.restore) checkDayRollover(); // a tap can land after midnight: start the new day first (it goes Home)
  const from = currentPage();
  if (from === 'home' && page !== 'home') _homeOpener = document.activeElement;
  if (from === 'work' && page !== 'work') _workSwapId = null;
  if (from === 'winddown' && page !== 'winddown') { flushBrPrompts(); document.getElementById('winddown-body').innerHTML = ''; } // stale fields must not be saved into a later day
  Object.values(PAGE_EL).forEach(id => { const el = document.getElementById(id); if (el) el.hidden = true; });
  const el = document.getElementById(PAGE_EL[page]);
  if (el) el.hidden = false;
  document.querySelector('.app').inert = page !== 'home' || !!_drawerType; // the hidden dashboard must not be reachable
  const s = getState();
  if (page === 'winddown') _wdDay = s.date; // a journal typed past midnight is filed under this day
  if (((readKey(KEY) || {}).page || 'home') !== page) { s.page = page; persist(s); } // compare with storage: a rolled-over day is not saved yet
  let built;
  if (page === 'tasks') renderTodoPage();
  else if (page === 'people') renderPeoplePage();
  else if (page === 'work') renderWorkPage();
  else if (page === 'library') renderLibraryPage();
  else if (page === 'brief') built = showBrief();
  else if (page === 'winddown' && typeof refreshWindDownPage === 'function') refreshWindDownPage();
  else if (page === 'home' && from !== 'home') render(getState()); // the dashboard follows what the page changed
  if (el) { const b = el.querySelector('.todo-icon-btn, .close-btn'); if (b) b.focus(); }
  else if (from !== 'home') {
    let back = _homeOpener && _homeOpener !== document.body && _homeOpener.isConnected ? _homeOpener : document.getElementById(PAGE_LINK[from]);
    // a carousel button too far from Home leaves the arc and hides: keep focus on Home's button instead
    if (back && back.classList.contains('nav-btn') && Math.abs(navCircularOffset(NAV_PAGES.findIndex(p => p.id === back.dataset.page), 0, NAV_PAGES.length)) > NAV_MAX_OFFSET) back = document.querySelector('.nav-btn[data-page="home"]');
    if (back) back.focus();
    _homeOpener = null;
  }
  if (!opts.fromHistory) {
    const was = !!(history.state && history.state.pushed); // is the current entry the one pushed on leaving Home (a drawer entry on top inherits it)?
    if (page === 'home' && was) { _skipPop++; history.back(); } // pop it, so back on Home exits the app
    else if (from === 'home' && page !== 'home') { // a restored page gets a Home base under it, so back goes Home
      if (opts.restore) navHistory('replaceState', { page: 'home', pushed: false }, navUrl('home'));
      navHistory('pushState', { page, pushed: true }, navUrl(page));
    }
    else navHistory('replaceState', { page, pushed: was }, navUrl(page));
  }
  _onPageShown.forEach(fn => fn(page));
  return built;
}
// ── Carousel: arc maths from docs/Future_features/menu-carousel-spec.md (renamed for the shared global scope) ──
const NAV_MAX_VISIBLE = 5;
const NAV_MAX_OFFSET = Math.floor(NAV_MAX_VISIBLE / 2);
const NAV_STEP_ANGLE = 24 * Math.PI / 180;

function navWrapIndex(index, length) {
  return ((index % length) + length) % length;
}

function navCircularOffset(index, selectedIndex, length) {
  let offset = navWrapIndex(index - selectedIndex, length);
  if (offset >= length / 2) offset -= length;
  return offset;
}

function navVisibleSlots(items, selectedIndex, geometry) {
  if (items.length === 0) return [];

  const { centerX, circleCenterY, radius } = geometry;

  return items
    .map((item, index) => {
      const offset = navCircularOffset(index, selectedIndex, items.length);
      const angle = -Math.PI / 2 + offset * NAV_STEP_ANGLE;

      return {
        item,
        index,
        offset,
        selected: index === selectedIndex,
        visible: Math.abs(offset) <= NAV_MAX_OFFSET,
        x: centerX + radius * Math.cos(angle),
        y: circleCenterY + radius * Math.sin(angle)
      };
    })
    .filter((slot) => slot.visible)
    .sort((a, b) => a.offset - b.offset);
}

// ── Carousel controller ──
const NAV_BTN = 44;        // px, matches .nav-btn (tap target)
const NAV_RADIUS = 136;    // px: neighbours 24 degrees apart sit 56 px apart, so 44 px buttons never touch
const NAV_SNAP_MS = 4000;  // browsing without choosing recentres on the current page after this
let _navIndex = 0;         // the browsed centre item
let _navTimer = null;
let _navSwiped = false;    // a swipe just ended: swallow its click

function getNavGeometry() {
  const t = document.querySelector('#nav .nav-track'); // the arc window; #nav also holds the label and safe-area padding
  // the centre button sits at the top of the window, so the circle centre is one radius below it (the window is a slice of the circle's top)
  return { centerX: t.clientWidth / 2, circleCenterY: NAV_BTN / 2 + 2 + NAV_RADIUS, radius: NAV_RADIUS };
}
const NAV_PARK = NAV_MAX_OFFSET + 1.5; // off-arc slot, in steps: below the track's bottom edge, which clips it
const NAV_MOVE_MS = 250;           // matches the .nav-btn transform transition
let _navPainted = null;            // the centre index last painted (null before the first paint)

// Buttons sit at the circle centre and are rotated out to the rim, so a transition follows the circle, not a straight line.
function navPlace(b, offset, animate) {
  const deg = offset * NAV_STEP_ANGLE * 180 / Math.PI;
  if (!animate) b.style.transition = 'none';
  b.style.transform = 'rotate(' + deg + 'deg) translateY(-' + NAV_RADIUS + 'px) rotate(' + (-deg) + 'deg)';
  if (!animate) { void b.offsetWidth; b.style.transition = ''; }
}
function paintNav() {
  const n = NAV_PAGES.length, g = getNavGeometry();
  const prev = _navPainted, turn = prev === null ? null : navCircularOffset(_navIndex, prev, n); // steps the wheel turns, shortest way
  _navPainted = _navIndex;
  document.querySelectorAll('#nav .nav-btn').forEach((b, i) => {
    b.style.left = (g.centerX - NAV_BTN / 2) + 'px';
    b.style.top = (g.circleCenterY - NAV_BTN / 2) + 'px';
    clearTimeout(b._navT);
    const to = navCircularOffset(i, _navIndex, n), on = Math.abs(to) <= NAV_MAX_OFFSET;
    const slot = on ? to : Math.sign(to) * NAV_PARK;
    const from = turn === null ? to : navCircularOffset(i, prev, n); // where it was before this turn
    const moved = from - turn;                   // where turning carries it, unwrapped
    if (turn === null) { navPlace(b, slot, false); b.hidden = !on; }
    else if (moved === to) {                     // stays on its side of the wheel
      if (on && b.hidden) { navPlace(b, Math.sign(to) * NAV_PARK, false); b.hidden = false; }
      navPlace(b, slot, true);
      if (!on) b._navT = setTimeout(() => { b.hidden = true; }, NAV_MOVE_MS);
    } else {                                     // wraps round: off the bottom on one side, back up on the other
      navPlace(b, Math.sign(moved) * NAV_PARK, true);
      b._navT = setTimeout(() => {
        navPlace(b, Math.sign(to) * NAV_PARK, false);
        b.hidden = !on;
        if (on) navPlace(b, slot, true);
      }, NAV_MOVE_MS);
    }
    if (NAV_PAGES[i].id === currentPage()) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  document.getElementById('nav-label').textContent = NAV_PAGES[_navIndex].label;
}
function renderNav() { // on every page change: recentre on the current page
  const track = document.querySelector('#nav .nav-track');
  if (!track.children.length) {
    NAV_PAGES.forEach(p => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'nav-btn'; b.dataset.page = p.id; b.setAttribute('aria-label', p.label);
      b.innerHTML = '<i class="ti ' + p.icon + '" aria-hidden="true"></i>';
      track.appendChild(b);
    });
  }
  clearTimeout(_navTimer);
  _navIndex = Math.max(0, NAV_PAGES.findIndex(p => p.id === currentPage()));
  paintNav();
}
function navSelect(index) { _navIndex = navWrapIndex(index, NAV_PAGES.length); paintNav(); }
function navBrowse(step) {
  navSelect(_navIndex + step);
  clearTimeout(_navTimer);
  _navTimer = setTimeout(renderNav, NAV_SNAP_MS);
}
_onPageShown.push(renderNav);

(function () {
  const nav = document.getElementById('nav');
  let startX = null, wheel = 0;
  nav.addEventListener('click', e => {
    const b = e.target.closest('.nav-btn');
    if (_navSwiped) { _navSwiped = false; return; }
    if (b && b.dataset.page !== currentPage()) goTo(b.dataset.page);
    else if (b) renderNav(); // the current page after browsing away: recentre
  });
  nav.addEventListener('pointerdown', e => { startX = e.clientX; _navSwiped = false; });
  nav.addEventListener('pointerup', e => {
    if (startX === null) return;
    const dx = e.clientX - startX; startX = null;
    if (Math.abs(dx) >= 30) { _navSwiped = true; navBrowse(dx < 0 ? 1 : -1); }
  });
  nav.addEventListener('pointercancel', () => { startX = null; });
  nav.addEventListener('wheel', e => {
    e.preventDefault();
    wheel += e.deltaX || e.deltaY;
    while (Math.abs(wheel) >= 50) { const d = wheel > 0 ? 1 : -1; wheel -= 50 * d; navBrowse(d); }
  }, { passive: false });
  nav.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); navBrowse(e.key === 'ArrowRight' ? 1 : -1); }
  });
  window.addEventListener('resize', paintNav);
})();

window.addEventListener('popstate', () => {
  if (_skipPop) { _skipPop--; const p = currentPage(); navHistory('replaceState', { ...history.state, page: p }, navUrl(p)); return; } // the landed entry keeps its pushed flag
  if (_drawerType) closeDrawer({ fromHistory: true });
  else if (currentPage() !== 'home') goTo('home', { fromHistory: true });
});

document.addEventListener('keydown', e => { if (e.key === 'Escape' && currentPage() === 'brief') goTo('home'); });
