// Library: books to read, being read and read. Own store (LIBRARY_KEY), page and drawer sheets.
const BOOK_STATUSES = ['want', 'reading', 'finished'];
const BOOK_LIMITS = { title: 120, author: 120, recommendedBy: 80, review: 5000 };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Real calendar dates only (2026-02-30 fails the round trip).
const bookDate = v => DATE_RE.test(v) && isoDate(new Date(v.slice(0, 4), v.slice(5, 7) - 1, v.slice(8))) === v ? v : null;
const bookStr = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : '';
function makeBook(f = {}) {
  const pages = Number(f.pages), stars = Number(f.stars), now = new Date().toISOString();
  return {
    id: f.id || 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    title: bookStr(f.title, BOOK_LIMITS.title),
    author: bookStr(f.author, BOOK_LIMITS.author),
    recommendedBy: bookStr(f.recommendedBy, BOOK_LIMITS.recommendedBy),
    pages: Number.isInteger(pages) && pages >= 1 && pages <= 9999 ? pages : null,
    status: BOOK_STATUSES.includes(f.status) ? f.status : 'want',
    started: bookDate(f.started), // storage is a trust boundary: only real dates reach the DOM
    finished: bookDate(f.finished),
    stars: Number.isInteger(stars) && stars >= 1 && stars <= 5 ? stars : null,
    review: typeof f.review === 'string' ? f.review.trim().slice(0, BOOK_LIMITS.review) : '',
    createdAt: typeof f.createdAt === 'string' ? f.createdAt : now,
    updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : now,
  };
}
function getLibraryStore() {
  const raw = readKey(LIBRARY_KEY) || {};
  const list = Array.isArray(raw.books) ? raw.books : [];
  return { books: list.filter(b => b && typeof b.id === 'string' && b.id && typeof b.title === 'string' && b.title.trim()).map(makeBook) };
}
function persistLibraryStore(store) { writeKey(LIBRARY_KEY, store); }
function addBook(fields) {
  const store = getLibraryStore(), b = makeBook({ ...fields, status: 'want', started: null, finished: null, stars: null });
  store.books.push(b);
  persistLibraryStore(store);
  return b.id;
}
// Patch one book (re-validated through makeBook, so a bad field can't get in).
function updateBook(id, patch) {
  const store = getLibraryStore(), i = store.books.findIndex(b => b.id === id);
  if (i < 0) return null;
  store.books[i] = makeBook({ ...store.books[i], ...patch, id, updatedAt: new Date().toISOString() });
  persistLibraryStore(store);
  return store.books[i];
}
function deleteBook(id) {
  const store = getLibraryStore(), books = store.books.filter(b => b.id !== id);
  if (books.length === store.books.length) return false;
  persistLibraryStore({ books });
  return true;
}
function startBook(id, today = new Date()) { return updateBook(id, { status: 'reading', started: isoDate(today) }); }
function finishBook(id, { stars = null, review = '', finished } = {}) {
  const b = getLibraryStore().books.find(x => x.id === id);
  return b ? updateBook(id, { ...statusPatch({ ...b, finished: finished || null }, 'finished', isoDate(new Date())), stars, review }) : null;
}
// The one move-back rule set: Reading → Want clears started; Finished → Reading clears finished, keeps stars and review;
// to Finished without dates uses today (a blank start = the finished date). b holds the current started/finished.
function statusPatch(b, status, today) {
  if (status === 'want') return { status, started: null, finished: null };
  if (status === 'reading') return { status, started: b.started || today, finished: null };
  const finished = b.finished || today;
  return { status, started: b.started || finished, finished };
}
function setBookStatus(id, status) {
  const b = getLibraryStore().books.find(x => x.id === id);
  return b ? updateBook(id, statusPatch(b, status, isoDate(new Date()))) : null;
}
// '' when the draft can be saved, else the message naming the field.
function validateBook(b, today = new Date()) {
  const t = isoDate(today);
  if (!String(b.title || '').trim()) return 'Add a title';
  if (b.pages !== null && b.pages !== undefined && !(Number.isInteger(b.pages) && b.pages >= 1 && b.pages <= 9999)) return 'Pages must be 1–9999';
  if ((b.status === 'reading' || b.status === 'finished') && !b.started) return 'Add a start date';
  if (b.status === 'finished' && !b.finished) return 'Add an end date';
  if (b.started && b.started > t) return "Start date can't be in the future";
  if (b.finished && b.finished > t) return "End date can't be in the future";
  if (b.started && b.finished && b.finished < b.started) return "End date can't be before the start date";
  return '';
}

// ── Page ──
function openLibraryPage() { goTo('library'); }
function closeLibraryPage() { goTo('home'); }
// Reading by started, Want to read oldest first, Finished newest first.
function librarySections(store = getLibraryStore()) {
  const of = st => store.books.filter(b => b.status === st);
  const by = (key, dir) => (a, b) => dir * (cmpStr(a[key] || a.createdAt, b[key] || b.createdAt) || cmpStr(a.createdAt, b.createdAt));
  return { reading: of('reading').sort(by('started', 1)), want: of('want').sort(by('createdAt', 1)), finished: of('finished').sort(by('finished', -1)) };
}
function bookDay(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }
function bookStars(n) { return n ? `<span class="book-stars" role="img" aria-label="${n} of 5 stars">${'★'.repeat(n)}</span>` : ''; }
function bookRow(b) {
  const id = escapeHtml(b.id), title = escapeHtml(b.title);
  const author = b.author ? `<span class="todo-meta book-author">${escapeHtml(b.author)}</span>` : '';
  const meta = b.status === 'reading' && b.started ? `<span class="todo-meta">started ${bookDay(b.started)}</span>`
    : b.status === 'finished' ? `<span class="todo-meta">${bookStars(b.stars)}${b.review ? `<span class="book-review">${escapeHtml(b.review.split('\n')[0])}</span>` : ''}</span>` : '';
  const act = b.status === 'want' ? `<button type="button" class="book-act" data-id="${id}" aria-label="Start ${title}" onclick="startBookFromPage(this.dataset.id)">Start</button>`
    : b.status === 'reading' ? `<button type="button" class="book-act" data-id="${id}" aria-label="Finished ${title}" onclick="openDrawer('book-finish', event, this.dataset.id)">Finished</button>` : '';
  return `<div class="todo-row book-row"><button type="button" class="todo-main" data-id="${id}" onclick="openDrawer('book-edit', null, this.dataset.id)"><span class="todo-title-text">${title}</span>${author}${meta}</button>${act}</div>`;
}
function buildLibraryPage() {
  const s = librarySections();
  if (!s.reading.length && !s.want.length && !s.finished.length) return `<p class="todo-empty">No books yet</p><button type="button" class="sheet-save" onclick="openDrawer('book-add', event)">Add book</button>`;
  const sec = (key, label, list, count) => list.length ? `<section class="todo-tier" data-lib="${key}"><h3 class="todo-tier-head"><span class="todo-tier-label">${label}${count ? ` (${list.length})` : ''}</span></h3>${list.map(bookRow).join('')}</section>` : '';
  return sec('reading', 'Reading', s.reading, false) + sec('want', 'Want to read', s.want, true) + sec('finished', 'Finished', s.finished, true);
}
function renderLibraryPage() {
  if (document.getElementById('library-page').hidden) return;
  document.getElementById('library-body').innerHTML = buildLibraryPage();
}
function startBookFromPage(id) {
  startBook(id);
  renderLibraryPage();
  const again = [...document.querySelectorAll('#library-body .todo-main')].find(e => e.dataset.id === id);
  if (again) again.focus({ preventScroll: true }); // the Start button just moved away
}

// ── Sheets (drawer types book-add, book-edit, book-finish) ──
let _bookSheetId = null, _bookSheetMode = 'add', _sheetStars = null; // _sheetStars: the star chosen in the open sheet (null = none)
function bookStarButtons() {
  return [1, 2, 3, 4, 5].map(n => `<button type="button" class="book-star" role="radio" tabindex="${_sheetStars === n || (!_sheetStars && n === 1) ? 0 : -1}" aria-checked="${_sheetStars === n}" aria-label="${n} star${n > 1 ? 's' : ''}" data-n="${n}" onclick="setSheetStars(${n})">${_sheetStars >= n ? '★' : '☆'}</button>`).join('');
}
function setSheetStars(n, set) {
  _sheetStars = !set && _sheetStars === n ? null : n; // the chosen star again clears it (taps only; keys select)
  document.querySelectorAll('#bs-stars .book-star').forEach(b => { const k = Number(b.dataset.n); b.setAttribute('aria-checked', String(_sheetStars === k)); b.tabIndex = _sheetStars === k || (!_sheetStars && k === 1) ? 0 : -1; b.textContent = _sheetStars >= k ? '★' : '☆'; });
}
function starKey(e) {
  const n = Number(e.target.dataset.n), to = { ArrowRight: n % 5 + 1, ArrowUp: n % 5 + 1, ArrowLeft: (n + 3) % 5 + 1, ArrowDown: (n + 3) % 5 + 1, Home: 1, End: 5 }[e.key];
  if (!to) return; // Space/Enter keep the button's click (toggle)
  e.preventDefault();
  setSheetStars(to, true);
  document.querySelector('#bs-stars .book-star[data-n="' + to + '"]').focus();
}
function buildBookSheet(mode, id) {
  const b = id ? getLibraryStore().books.find(x => x.id === id) : null;
  if (mode !== 'add' && !b) return '<p class="todo-empty">That book is gone.</p>';
  const v = b || makeBook({ title: '' }), today = isoDate(new Date());
  _sheetStars = v.stars;
  const field = (fid, label, val, extra = '') => `<label class="sheet-label" for="${fid}">${label}</label><input class="sheet-input" id="${fid}" type="text" value="${escapeHtml(val)}" ${extra}>`;
  const stars = `<span class="sheet-label" id="bs-stars-label">Stars</span><div class="book-stars-pick" id="bs-stars" role="radiogroup" aria-labelledby="bs-stars-label" onkeydown="starKey(event)">${bookStarButtons()}</div>`;
  const review = `<label class="sheet-label" for="bs-review">Review</label><textarea class="sheet-input" id="bs-review" maxlength="${BOOK_LIMITS.review}">${escapeHtml(v.review)}</textarea>`;
  const date = (fid, label, val, hide) => `<div id="${fid}-box" ${hide ? 'hidden' : ''}><label class="sheet-label" for="${fid}">${label}</label><input class="sheet-input" id="${fid}" type="date" max="${today}" value="${val || ''}"></div>`;
  let html = '';
  if (mode === 'finish') {
    html = `${stars}${review}${date('bs-finished', 'Finished on', today, false)}`;
  } else {
    html = field('bs-title', 'Title', v.title, `maxlength="${BOOK_LIMITS.title}" placeholder="What are you reading?"`)
      + field('bs-author', 'Author', v.author, `maxlength="${BOOK_LIMITS.author}"`)
      + field('bs-rec', 'Recommended by', v.recommendedBy, `maxlength="${BOOK_LIMITS.recommendedBy}" placeholder="A person, article, video…"`)
      + `<label class="sheet-label" for="bs-pages">Pages</label><input class="sheet-input" id="bs-pages" type="text" inputmode="numeric" maxlength="4" value="${v.pages || ''}">`;
    if (mode === 'edit') {
      html += `<label class="sheet-label" for="bs-status">Status</label><select class="sheet-input" id="bs-status" onchange="syncBookStatus()">${[['want', 'Want to read'], ['reading', 'Reading'], ['finished', 'Finished']].map(([k, t]) => `<option value="${k}"${v.status === k ? ' selected' : ''}>${t}</option>`).join('')}</select>`
        + `<div class="sheet-row">${date('bs-started', 'Started', v.started, v.status === 'want')}${date('bs-finished', 'Finished', v.finished, v.status !== 'finished')}</div><div id="bs-sr-box" ${v.status !== 'finished' ? 'hidden' : ''}>${stars}${review}</div>`;
    }
  }
  return `<form id="book-sheet" onsubmit="saveBookSheet(); return false;">${html}
    <div id="bs-error" class="sheet-error" role="alert"></div>
    <div class="sheet-actions"><button type="submit" class="sheet-save">Save</button>${mode === 'edit' ? '<button type="button" class="sheet-delete" onclick="deleteBookFromSheet()">Delete</button>' : ''}</div>
  </form>`;
}
function syncBookStatus() {
  const st = document.getElementById('bs-status').value, today = isoDate(new Date());
  document.getElementById('bs-started-box').hidden = st === 'want';
  document.getElementById('bs-finished-box').hidden = st !== 'finished';
  document.getElementById('bs-sr-box').hidden = st !== 'finished';
  // a date that comes into view starts at today, shown, so save never fills one in unseen
  ['bs-started', 'bs-finished'].forEach(fid => { const el = document.getElementById(fid); if (!document.getElementById(fid + '-box').hidden && !el.value) el.value = today; });
}
function saveBookSheet() {
  const val = id => { const el = document.getElementById(id); return el ? el.value : ''; };
  const today = isoDate(new Date()), old = _bookSheetId ? getLibraryStore().books.find(x => x.id === _bookSheetId) : null;
  let draft, apply;
  if (_bookSheetMode === 'finish') {
    if (!old) return;
    draft = { title: old.title, pages: old.pages, started: old.started, finished: val('bs-finished') || today };
    apply = () => finishBook(old.id, { stars: _sheetStars, review: val('bs-review'), finished: draft.finished });
  } else {
    const pages = val('bs-pages').trim();
    draft = { title: val('bs-title'), pages: pages === '' ? null : Number(pages) };
    const fields = { title: draft.title, author: val('bs-author'), recommendedBy: val('bs-rec'), pages: draft.pages };
    if (_bookSheetMode === 'edit') {
      if (!old) return;
      const status = val('bs-status'), dates = { started: val('bs-started') || null, finished: val('bs-finished') || null };
      Object.assign(fields, { stars: _sheetStars, review: val('bs-review') }, statusPatch(dates, status, today));
      Object.assign(draft, { status }, status === 'want' ? {} : { started: dates.started }, status === 'finished' ? { finished: dates.finished } : {});
      apply = () => updateBook(old.id, fields);
    } else apply = () => addBook(fields);
  }
  let err = validateBook(draft, new Date());
  // the finish sheet has no Started field, so name the date it clashes with
  if (_bookSheetMode === 'finish' && err.endsWith('the start date')) err += ` (${bookDay(draft.started)})`;
  const errEl = document.getElementById('bs-error');
  errEl.textContent = err && errEl.textContent === err ? err + '\u00a0' : err; // same text again: change it so role="alert" is read out again
  if (err) return;
  const id = apply(); // addBook returns the id, the others the book
  renderLibraryPage();
  closeDrawer(); // rebuild first: closeDrawer's focus fallback needs the page's final DOM
  const bid = id && id.id || id, row = [...document.querySelectorAll('#library-body .todo-main')].find(e => e.dataset.id === bid);
  if (row) row.focus({ preventScroll: true });
}
function deleteBookFromSheet() {
  const b = getLibraryStore().books.find(x => x.id === _bookSheetId);
  if (!b || !confirm('Delete "' + b.title + '"?')) return;
  deleteBook(b.id);
  renderLibraryPage();
  closeDrawer();
}
