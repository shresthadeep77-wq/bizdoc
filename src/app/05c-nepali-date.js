// ==================== NEPALI DATES (B.S.) AND FISCAL YEARS ====================
// Bikram Sambat month lengths, B.S. 2075–2088 (14 Apr 2018 – 13 Apr 2032),
// from the open-source nepali-date library (sharingapples/nepali-date,
// src/config.js). Checked against the known New Year dates 2076–2083 and
// Shrawan 1 of 2082 and 2083. Years from 2084 are the published projection and
// may move by a day once the official calendars are out. Outside this range the
// app falls back to the A.D. date rather than guess.
const BS_MONTH_DAYS = {
  2075: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2076: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2077: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2078: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2079: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2081: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2082: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2083: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2084: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2085: [31, 32, 31, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2086: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2087: [31, 31, 32, 31, 31, 31, 30, 30, 29, 30, 30, 30],
  2088: [30, 31, 32, 32, 30, 31, 30, 30, 29, 30, 30, 30],
};
const BS_FIRST_YEAR = 2075;
const BS_EPOCH_UTC = Date.UTC(2018, 3, 14); // 1 Baisakh 2075
const BS_MONTH_NAMES = ["Baisakh", "Jestha", "Asar", "Shrawan", "Bhadra", "Asoj", "Kartik", "Mangsir", "Poush", "Magh", "Falgun", "Chaitra"];

// "2026-11-28" (A.D.) → { y: 2083, m: 8, d: 12 }, or null outside the table.
const adToBs = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!m) return null;
  let days = Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - BS_EPOCH_UTC) / 86400000);
  if (days < 0) return null;
  for (let y = BS_FIRST_YEAR; BS_MONTH_DAYS[y]; y++) {
    const months = BS_MONTH_DAYS[y];
    const len = months.reduce((a, b) => a + b, 0);
    if (days >= len) { days -= len; continue; }
    for (let i = 0; i < 12; i++) {
      if (days < months[i]) return { y, m: i + 1, d: days + 1 };
      days -= months[i];
    }
  }
  return null;
};
const pad2 = (n) => String(n).padStart(2, "0");
const bsIso = (bs) => bs ? `${bs.y}-${pad2(bs.m)}-${pad2(bs.d)}` : "";

// The Nepali fiscal year a date falls in: it starts on 1 Shrawan.
// "2026-11-28" → "83/84" (or with full: "2083/84"). Null outside the table.
const fiscalYearOf = (iso, full = false) => {
  const bs = adToBs(iso);
  if (!bs) return null;
  const start = bs.m >= 4 ? bs.y : bs.y - 1;
  return `${full ? start : String(start).slice(-2)}/${String(start + 1).slice(-2)}`;
};

// A date as a document prints it, by the business's choice:
// "ad" 2026-11-28 · "bs" 2083-08-12 B.S. · "both" 2026-11-28 (2083-08-12 B.S.)
const docDate = (iso, biz) => {
  if (!iso) return "";
  const style = (biz && biz.dateStyle) || "ad";
  if (style === "ad") return iso;
  const bs = bsIso(adToBs(iso));
  if (!bs) return iso; // outside the table: never print a guessed date
  return style === "bs" ? `${bs} B.S.` : `${iso} (${bs} B.S.)`;
};

// { y: 2083, m: 4, d: 1 } (B.S.) → "2026-07-17" (A.D.), or "" outside the table.
const bsToAd = (y, m, d) => {
  if (!BS_MONTH_DAYS[y] || m < 1 || m > 12 || d < 1 || d > BS_MONTH_DAYS[y][m - 1]) return "";
  let days = 0;
  for (let yy = BS_FIRST_YEAR; yy < y; yy++) days += BS_MONTH_DAYS[yy].reduce((a, b) => a + b, 0);
  for (let mm = 1; mm < m; mm++) days += BS_MONTH_DAYS[y][mm - 1];
  days += d - 1;
  return new Date(BS_EPOCH_UTC + days * 86400000).toISOString().slice(0, 10);
};
// The A.D. first and last day of a B.S. month.
const bsMonthRange = (y, m) => ({ from: bsToAd(y, m, 1), to: bsToAd(y, m, BS_MONTH_DAYS[y] ? BS_MONTH_DAYS[y][m - 1] : 1) });
