// Water tracker drawer and the water settings.
// Quick-add stops at the daily goal; a typed amount may go past it, up to WATER_MAX_ML.
const WATER_MAX_ML = 5000;
function waterView(ml, goal) {
  return { pct: Math.min(100, Math.round(ml / goal * 100)), disp: ml >= 1000 ? (ml / 1000).toFixed(1) + 'L' : ml + 'ml', full: ml >= goal };
}
function saveWater(s, ml) {
  s.water = ml;
  s.habits.water = ml >= getWaterGoalMl(s);
  persist(s); render(s); refreshWater(s);
}
function buildWater() {
  const s   = getState();
  const ml  = s.water || 0;
  const { pct, disp, full } = waterView(ml, getWaterGoalMl(s));
  const quickMl = getWaterQuickMl(s);
  return `
    <div class="drawer-section-title">Today\'s intake</div>
    <div class="water-display">
      <span class="water-num" id="w-num">${disp}</span>
      <span class="water-goal">of ${litres(getWaterGoalMl(s))} goal</span>
    </div>
    <div class="water-prog"><div class="water-prog-fill" id="w-bar" style="width:${pct}%"></div></div>
    <div class="water-quick">
      <button class="quick-add-btn${full?' full':''}" id="w-quick-btn" onclick="quickAddWater(getWaterQuickMl())" ${full?'disabled':''}>
        <i class="ti ti-glass-full"></i> <span id="w-quick-label">+${quickMl}ml</span>
      </button>
    </div>
    <div class="water-actions">
      <input type="number" id="w-in" placeholder="Add ml…" min="1" max="${WATER_MAX_ML}" inputmode="numeric" />
      <button onclick="addWater()">Add</button>
      <button onclick="setWater(0)">Reset</button>
    </div>`;
}
function setWater(ml) { saveWater(getState(), ml); }
function quickAddWater(ml) {
  const s = getState();
  saveWater(s, Math.min(getWaterGoalMl(s), (s.water || 0) + ml));
}
// Settings input: valid integers 50–1000 are stored; anything else is ignored and the input is reset in place.
// No Settings body rebuild here: it would replace the element under the finger on the next tap.
function setWaterQuickMl(raw) {
  const v = Number(raw);
  const inp = document.getElementById('water-quick-input');
  if (getWaterQuickMl({ waterQuickMl: v }) === v) {
    const s = getState();
    s.waterQuickMl = v;
    persist(s); render(s); refreshWater(s);
    if (isNative()) registerWaterAction();
  }
  if (inp) inp.value = getWaterQuickMl(getState());
}
// Same in-place pattern as setWaterQuickMl; saving re-checks today's water habit against the new goal.
function setWaterGoalMl(raw) {
  const v = Number(raw);
  const inp = document.getElementById('water-goal-input');
  if (getWaterGoalMl({ waterGoalMl: v }) === v) {
    const s = getState();
    s.waterGoalMl = v;
    saveWater(s, s.water || 0);
  }
  if (inp) inp.value = getWaterGoalMl(getState());
}
function addWater() {
  const inp = document.getElementById('w-in');
  const v   = parseInt(inp.value);
  if (!v || v <= 0) return;
  const s = getState();
  inp.value = '';
  saveWater(s, Math.min(WATER_MAX_ML, (s.water || 0) + v));
}
function refreshWater(s) {
  const ml   = s.water || 0;
  const { pct, disp, full } = waterView(ml, getWaterGoalMl(s));
  const numEl  = document.getElementById('w-num');
  const barEl  = document.getElementById('w-bar');
  const btnEl  = document.getElementById('w-quick-btn');
  const labelEl = document.getElementById('w-quick-label');
  if (labelEl) labelEl.textContent = '+' + getWaterQuickMl(s) + 'ml';
  if (numEl)  numEl.textContent  = disp;
  if (barEl)  barEl.style.width  = pct + '%';
  if (btnEl) {
    btnEl.className = 'quick-add-btn' + (full ? ' full' : '');
    btnEl.disabled  = full;
  }
}
