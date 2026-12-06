// Brain reset journal: prompts, mood, the permanent log and its export.
// {date, <non-empty prompt fields>} from a prompts object — null if nothing to keep.
// Readers everywhere treat absent fields as empty (entry[key] || '').
function promptsToEntry(prompts, date) {
  if (!date) return null;
  const entry = { date };
  let hasText = false;
  BRAIN_PROMPTS.forEach(p => {
    const v = ((prompts && prompts[p.key]) || '').trim();
    if (v) { entry[p.key] = prompts[p.key]; hasText = true; }
  });
  // Mood is not in BRAIN_PROMPTS — handle separately
  if (prompts && prompts.mood) {
    entry.mood = prompts.mood;
    hasText = true;
  }
  return hasText ? entry : null;
}

// Snapshot prompts into the log under their written date. Replaces any
// existing entry for that date, so repeated calls before the daily state
// is persisted stay idempotent.
function archiveBrPrompts(prompts, date) {
  const entry = promptsToEntry(prompts, date);
  if (!entry) return;
  const log = getBrLog();
  log.entries = log.entries.filter(e => e.date !== date);
  log.entries.push(entry);
  persistBrLog(log);
}

const saveBrPrompt = debounce(() => flushBrPrompts(), 300);
function flushBrPrompts() {
  const s = getState();
  // Sheet opened before midnight: its text belongs to that night's archive entry, not to the new day.
  const late = _wdDay && _wdDay !== s.date;
  const prompts = late ? { ...getBrLog().entries.find(e => e.date === _wdDay) } : s.brPrompts;
  let changed = false;
  BRAIN_PROMPTS.forEach(p => {
    const el = document.getElementById('bp-'+p.key);
    if (el && prompts[p.key] !== el.value) {
      prompts[p.key] = el.value;
      changed = true;
    }
  });
  // Mood chip — read from DOM
  const moodChips = document.getElementById('mood-chips');
  if (moodChips) {
    const moodVal = moodChips.dataset.mood || null;
    // Normalize: treat undefined (initial state) and null (explicit clear)
    // the same to avoid a spurious persist on first drawer-open.
    if ((prompts.mood || null) !== moodVal) {
      prompts.mood = moodVal;
      changed = true;
    }
  }
  if (!changed) return;
  if (late) { archiveBrPrompts(prompts, _wdDay); persist(s); return; } // saving the new day stops getState re-archiving over this
  s.brPromptDate = getToday();
  persist(s);
}
function setMood(value) {
  const container = document.getElementById('mood-chips');
  if (!container) return;
  const current = container.querySelector('.mood-chip.selected');
  if (current && current.dataset.mood === value) {
    // Toggle off — deselect
    current.classList.remove('selected');
    container.dataset.mood = '';
  } else {
    // Select the new chip, deselect previous
    if (current) current.classList.remove('selected');
    const target = container.querySelector(`.mood-chip[data-mood="${value}"]`);
    if (target) {
      target.classList.add('selected');
      container.dataset.mood = value;
    }
  }
  saveBrPrompt(); // trigger debounced flush
}

// Everything worth backing up: the whole archive plus today's live,
// not-yet-expired prompts — so an export taken at any moment is complete.
function exportEntries() {
  const s = getState();
  const entries = getBrLog().entries.slice();
  const live = promptsToEntry(s.brPrompts, s.brPromptDate);
  if (live) {
    const i = entries.findIndex(e => e.date === live.date);
    if (i >= 0) entries[i] = live; else entries.push(live);
  }
  return entries;
}
function buildJournalMd(entries) {
  const days = entries.slice().reverse().map(e => {
    const fields = BRAIN_PROMPTS.filter(p => e[p.key])
      .map(p => `**${p.label}**\n${e[p.key]}`).join('\n\n');
    const moodLine = e.mood ? `**Mood:** ${e.mood}` : '';
    const body = [fields, moodLine].filter(Boolean).join('\n\n');
    return `## ${e.date}\n\n${body}`;
  });
  return `# Brain Reset Journal\n\n${days.join('\n\n')}\n`;
}
function buildJournalJson(entries) {
  return JSON.stringify({ entries }, null, 2);
}
function exportJournal(fmt) {
  const entries = exportEntries();
  const stamp = new Date().toISOString().slice(0, 10);
  if (fmt === 'md') downloadFile(`brain-reset-journal-${stamp}.md`, buildJournalMd(entries), 'text/markdown');
  else              downloadFile(`brain-reset-journal-${stamp}.json`, buildJournalJson(entries), 'application/json');
  const log = getBrLog();
  log.lastExport = getToday();
  persistBrLog(log);
  const hint = document.getElementById('export-hint');
  if (hint) hint.textContent = formatLastExport(log.lastExport);
}
function formatLastExport(dateStr) {
  if (!dateStr) return 'Last backup: never';
  const days = Math.round((new Date(getToday()) - new Date(dateStr)) / 86400000);
  if (days <= 0) return 'Last backup: today';
  return `Last backup: ${days} day${days === 1 ? '' : 's'} ago`;
}

const BRAIN_PROMPTS = [
  { key:'loops', icon:'ti-infinity',     label:'Open loops',      placeholder:'What\'s still unfinished or nagging at you?',       hint:'Get it out of your head and onto the page.' },
  { key:'worry', icon:'ti-alert-circle', label:'Worries',         placeholder:'Anything you\'re anxious about forgetting?',        hint:'Writing it down means your brain can let go.' },
  { key:'wins',  icon:'ti-trophy',       label:'Wins today',      placeholder:'What did you actually get done?',                   hint:'Even small things count.' },
  // retired: no longer asked (the Dash Order picks the MIT); kept so past entries still show and export with their label.
  { key:'tmit',  icon:'ti-bolt',         label:'Tomorrow\'s MIT', retired: true },
  { key:'other', icon:'ti-brain',        label:'Anything else',   placeholder:'Stray thoughts, ideas, things to remember…',       hint:'Clear the buffer.' },
];
// Read-only "Past entries" list: last 7 archived days, newest first.
// Native <details> keeps it collapsed + keyboard accessible with zero JS.
function buildBrHistory() {
  const entries = getBrLog().entries;
  if (!entries.length) return '';
  const items = entries.slice(-7).reverse().map(e => `
    <details class="history-entry">
      <summary class="history-date">${escapeHtml(e.date)}</summary>
      ${e.mood ? `
        <div class="history-mood">
          <span class="history-mood-dot ${e.mood}"></span>
          ${e.mood}
        </div>` : ''}
      ${BRAIN_PROMPTS.filter(p => e[p.key]).map(p => `
        <div class="history-field">
          <div class="history-label"><i class="ti ${p.icon}"></i> ${p.label}</div>
          <div class="history-text">${escapeHtml(e[p.key])}</div>
        </div>`).join('')}
    </details>`).join('');
  return `
    <div class="history-section">
      <div class="drawer-section-title">Past entries</div>
      ${items}
    </div>`;
}
function buildMoodStrip() {
  const entries = getBrLog().entries;
  if (!entries.length) return '';

  const moodMap = {};
  entries.forEach(e => { moodMap[e.date] = e.mood || null; });

  const today = new Date();
  const days = [];
  for (let i = 7; i >= 1; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    days.push(d);
  }

  const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const dots = days.map(d => {
    const dateStr = d.toDateString();
    const mood = moodMap[dateStr];
    const dotClass = mood ? `mood-dot ${mood}` : 'mood-dot empty';
    const label = DAY_LABELS[d.getDay()];
    return `<div class="mood-day">
      <span class="${dotClass}"></span>
      <span class="mood-day-label">${label}</span>
    </div>`;
  }).join('');

  return `
    <div class="mood-strip">
      <div class="mood-strip-label">This week</div>
      <div class="mood-dots">${dots}</div>
    </div>`;
}
function buildBrainReset() {
  const s = getState();
  const done = getWindDown(s).done;
  const rows = BRAIN_PROMPTS.filter(p => !p.retired).map(p => `
    <div class="prompt-block">
      <div class="prompt-label"><i class="ti ${p.icon}"></i> ${p.label}</div>
      <textarea class="prompt-ta" id="bp-${p.key}" placeholder="${p.placeholder}"${done ? ' readonly' : ''} oninput="saveBrPrompt('${p.key}')">${escapeHtml(s.brPrompts[p.key]||'')}</textarea>
      <div class="prompt-hint">${p.hint}</div>
    </div>`).join('');
  const mood = s.brPrompts.mood || '';
  const moodSection = `
    <div class="mood-section${done ? ' dimmed' : ''}">
      <div class="mood-label">How did you feel your day was?</div>
      <div class="mood-chips" id="mood-chips" data-mood="${mood}">
        <button class="mood-chip rough${mood === 'rough' ? ' selected' : ''}" data-mood="rough" onclick="setMood('rough')"${done ? ' disabled' : ''}>😤 Rough</button>
        <button class="mood-chip okay${mood === 'okay' ? ' selected' : ''}"   data-mood="okay"  onclick="setMood('okay')"${done ? ' disabled' : ''}>😐 Okay</button>
        <button class="mood-chip great${mood === 'great' ? ' selected' : ''}" data-mood="great" onclick="setMood('great')"${done ? ' disabled' : ''}>😊 Great</button>
      </div>
    </div>`;
  return rows + moodSection + buildMoodStrip() + buildBrHistory() + `
    <div class="export-row">
      <button class="export-btn" onclick="exportJournal('md')"><i class="ti ti-file-text"></i> Export .md</button>
      <button class="export-btn" onclick="exportJournal('json')"><i class="ti ti-database-export"></i> Backup .json</button>
    </div>
    <div class="export-hint" id="export-hint">${formatLastExport(getBrLog().lastExport)}</div>`;
}
