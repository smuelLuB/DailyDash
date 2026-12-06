// Small shared helpers: dates and clock times, HTML escaping, debounce, file download, platform check.
function getToday() { return new Date().toDateString(); }
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/; // a real 24-hour clock time
const hhmm = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const intIn = (v, lo, hi, def) => Number.isInteger(v) && v >= lo && v <= hi ? v : def;
const litres = ml => +(ml / 1000).toFixed(2) + 'L';
const keyOf = (map, k, def) => Object.prototype.hasOwnProperty.call(map, k) ? k : def;
// formatClock: "21:00" → "9pm", "20:30" → "8:30pm", "09:00" → "9am"
function formatClock(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm');
}
// Same format for a Date, e.g. 00:30 → "12:30am" (toLocaleTimeString gave "0:30" in some locales).
function formatDateClock(d) {
  return formatClock(hhmm(d));
}
// Local 'YYYY-MM-DD' (never UTC, so late-evening dates don't slip a day).
function isoDate(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
const cmpStr = (a, b) => a < b ? -1 : a > b ? 1 : 0;
function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, c =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}

function debounce(fn, delay) {
  let timer;
  function debounced(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  }
  debounced.clear = () => clearTimeout(timer);
  return debounced;
}

// Kept trivially dumb so tests can stub it — all logic lives in exportJournal.
function downloadFile(name, text, mime) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// True inside the Capacitor Android app (reminders then use LocalNotifications, not sw.js).
function isNative() {
  return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
}

const DAYS   = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const longDate = d => DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()]; // "Wednesday 2 December"
