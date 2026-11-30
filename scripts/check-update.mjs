// Daily update check for GitHub Actions (node scripts/check-update.mjs).
// Same detection as api/check-update.js: fetch the official sources
// server-side and report whether anything newer than the 27th Amendment
// (snapshot 30 Nov 2026) is mentioned. Writes update-status.json.
// Direct fetches from datacenter IPs get an empty reply from .gov.pk hosts
// (verified 30 Nov 2026), so each source is tried direct (twice) and then
// via the Jina reader (https://r.jina.ai/), which returns the page as text.
import { writeFileSync } from "node:fs";

const KNOWN_LATEST = 27;
const SOURCES = [
  { name: "Pakistan Code", url: "https://pakistancode.gov.pk/" },
  { name: "National Assembly Acts", url: "https://na.gov.pk/" },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchOnce(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0 PakistanLawSearch-update-check/1.0" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

async function fetchSource(source) {
  const attempts = [
    { label: "direct", url: source.url },
    { label: "direct-retry", url: source.url },
    { label: "jina-reader", url: "https://r.jina.ai/" + source.url },
  ];
  const errors = [];
  for (const a of attempts) {
    try {
      const text = await fetchOnce(a.url, 15000);
      if (text && text.length > 200) return { text, via: a.label };
      throw new Error("empty body");
    } catch (e) {
      errors.push(`${a.label}: ${e.message}`);
      await sleep(1000);
    }
  }
  throw new Error(errors.join(" | "));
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
const via = {};

for (const s of SOURCES) {
  try {
    const { text, via: v } = await fetchSource(s);
    via[s.name] = v;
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
  fetchedVia: via,
  errors,
};
writeFileSync("update-status.json", JSON.stringify(status, null, 2));
console.log(JSON.stringify(status, null, 2));
if (reached === 0) process.exit(2);
