function toDateStr(dateInput) {
  if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    return dateInput.trim();
  }
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getTodayStr() {
  return toDateStr(new Date());
}

function parseLocalDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || "")) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d, 0, 0, 0, 0);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

/**
 * Enumerates occupied nights for [checkInStr, checkOutStr).
 * Checkout date is exclusive: Dec 25 -> Dec 28 occupies Dec 25, 26, 27.
 */
function enumerateNights(checkInStr, checkOutStr, maxNights = 60) {
  const startStr = toDateStr(checkInStr);
  const endStr = toDateStr(checkOutStr);
  const start = parseLocalDate(startStr);
  const end = parseLocalDate(endStr);
  if (!start || !end || end <= start) return null;

  const nights = [];
  const cur = new Date(start);
  while (cur < end) {
    nights.push(toDateStr(cur));
    cur.setDate(cur.getDate() + 1);
    if (nights.length > maxNights) return null;
  }
  return nights;
}

module.exports = {
  toDateStr,
  getTodayStr,
  parseLocalDate,
  enumerateNights,
};
