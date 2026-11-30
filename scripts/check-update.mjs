// Daily update check for GitHub Actions (node scripts/check-update.mjs).
// Same detection as api/check-update.js: fetch the official sources
// server-side and report whether anything newer than the 27th Amendment
// (snapshot 30 Nov 2026) is mentioned. Writes update-status.json and
// exits 0. The workflow opens a GitHub issue when updateAvailable is true.
import { writeFileSync } from "node:fs";

const KNOWN_LATEST = 27;
const SOURCES = [
  { name: "Pakistan Code", url: "https://pakistancode.gov.pk/" },
  { name: "National Assembly Acts", url: "https://na.gov.pk/" },
];

async function fetchText(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "PakistanLawSearch-update-check/1.0" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

function findAmendmentNumbers(text) {
  const found = new Set();
  for (const m of text.matchAll(/(\d+)(?:st|nd|rd|th)\s+Amendment/gi)) {
    const n = parseInt(m[1], 10);
    if (n >= 1 && n <= 99) found.add(n);
  }
  if (/twenty[\s-]?eighth/i.test(text)) found.add(28);
  if (/twenty[\s-]?seventh/i.test(text)) found.add(27);
  return [...found].sort((a, b) => a - b);
}

const checkedAt = new Date().toISOString();
const newItems = [];
let latestFound = KNOWN_LATEST;
let reached = 0;
const errors = [];

for (const s of SOURCES) {
  try {
    const text = await fetchText(s.url, 10000);
    reached++;
    for (const n of findAmendmentNumbers(text)) if (n > latestFound) latestFound = n;
    if (latestFound > KNOWN_LATEST) newItems.push(`${s.name} mentions the ${latestFound}th Amendment`);
  } catch (e) { errors.push(`${s.name}: ${e.message}`); }
}

const status = {
  ok: reached > 0,
  checkedAt,
  latestAmendmentFound: latestFound,
  updateAvailable: latestFound > KNOWN_LATEST,
  newItems,
  errors,
};
writeFileSync("update-status.json", JSON.stringify(status, null, 2));
console.log(JSON.stringify(status, null, 2));
if (reached === 0) process.exit(2);
