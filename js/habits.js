// Habits page and the editable habit cards.
function toggleNested(obj, key) { const s=getState(); s[obj][key]=!s[obj][key]; persist(s); render(s); if (s[obj][key]) pulseCheck(document.querySelector({habits:'#hab-'+key+' .check-circle',dw:'#dw-'+key+' .block-dot'}[obj])); }
function openHabitsPage() { openPage('habits-page'); }
function closeHabitsPage() { closePage('habits-page', 'all-habits-btn'); }

// Custom habit cards sit before the "+" card; the "+" card hides once the cap is reached.
function renderCustomHabits(s) {
  const grid = document.getElementById('habits');
  const addCard = document.getElementById('hab-add');
  const list = getCustomHabits(s);
  const a = document.activeElement; // the rebuild would drop keyboard focus from a custom habit's ✓
  const refocusId = a && a.matches('.habit-custom .check-circle') && a.parentElement.id;
  grid.querySelectorAll('.habit-custom').forEach(el => el.remove());
  list.forEach(h => {
    const card = document.createElement('div');
    card.className = 'habit-card habit-custom';
    card.id = 'hab-' + h.id;

    const icon = document.createElement('i');
    icon.className = 'ti ti-star habit-icon';
    const name = document.createElement('div');
    name.className = 'habit-name';
    name.textContent = h.name;
    const sub = document.createElement('div'); // blank sub line keeps the name level with Sleep and Exercise
    sub.className = 'habit-sub'; sub.setAttribute('aria-hidden', 'true'); sub.textContent = ' ';
    const check = document.createElement('button');
    check.type = 'button'; check.className = 'check-circle';
    check.setAttribute('role', 'checkbox'); check.setAttribute('aria-label', h.name);
    check.textContent = '✓';
    const remove = document.createElement('button');
    remove.className = 'habit-remove';
    remove.setAttribute('aria-label', 'Remove habit ' + h.name);
    remove.innerHTML = '<i class="ti ti-x"></i>';
    remove.addEventListener('click', e => { e.stopPropagation(); removeCustomHabit(h.id); });
    card.addEventListener('click', () => toggleNested('habits', h.id));
    card.append(icon, name, sub, check, remove);
    setCardDone(card, !!s.habits[h.id]);
    grid.insertBefore(card, addCard);
  });
  addCard.hidden = list.length + 2 >= MAX_HABITS;
  const back = refocusId && document.querySelector('#' + refocusId + ' .check-circle');
  if (back) back.focus();
}
function startAddHabit() {
  const input = document.getElementById('hab-add-input');
  document.getElementById('hab-add-btn').hidden = true;
  input.value = '';
  input.hidden = false;
  input.focus();
}
// Escape, a commit and blur all end here. Hiding the input can fire blur again, which the hidden check ignores.
function cancelAddHabit() {
  const input = document.getElementById('hab-add-input');
  if (input.hidden) return;
  input.value = '';
  input.hidden = true;
  document.getElementById('hab-add-btn').hidden = false;
}
function habitAddKey(e) {
  if (e.key === 'Enter') commitAddHabit();
  else if (e.key === 'Escape') cancelAddHabit();
}
function commitAddHabit() {
  const input = document.getElementById('hab-add-input');
  if (input.hidden) return;
  const name = input.value.trim().slice(0, CUSTOM_HABIT_NAME_MAX);
  cancelAddHabit();
  if (!name) return;
  const s = getState();
  const list = getCustomHabits(s);
  if (list.length >= MAX_HABITS - 2) return;
  s.customHabits = [...list, { id: 'c' + Date.now(), name }];
  persist(s); render(s);
}
function removeCustomHabit(id) {
  const s = getState();
  const h = getCustomHabits(s).find(x => x.id === id);
  if (!h || !confirm('Remove "' + h.name + '"?')) return;
  s.customHabits = getCustomHabits(s).filter(x => x.id !== id);
  if (Array.isArray(s.streakHabits)) s.streakHabits = s.streakHabits.filter(k => k !== id);
  delete s.habits[id];
  persist(s); render(s);
}
