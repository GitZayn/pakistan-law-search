// Vercel serverless function: GET /api/check-update
// Server-side check of the official sources (no CORS in server-to-server
// fetches). Returns JSON the front page understands:
//   { ok, checkedAt, latestAmendmentFound, updateAvailable, newItems, sources }
// On any fetch failure it returns HTTP 503 so the page falls back honestly
// to its built-in snapshot instead of claiming "up to date".
// Known snapshot baked into the page: 27th Amendment, in force 13 Nov 2025.
const KNOWN_LATEST = 27;

const SOURCES = [
  { name: "Pakistan Code", url: "https://pakistancode.gov.pk/" },
  { name: "National Assembly Acts", url: "https://na.gov.pk/" },
];

async function fetchText(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "PakistanLawSearch-update-check/1.0 (+https://pakistan-law-search.vercel.app)" },
      redirect: "follow",
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

function findAmendmentNumbers(text) {
  const found = new Set();
  const re = /(\d+)(?:st|nd|rd|th)\s+Amendment/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const n = parseInt(m[1], 10);
    if (n >= 1 && n <= 99) found.add(n);
  }
  if (/twenty[\s-]?eighth/i.test(text)) found.add(28);
  if (/twenty[\s-]?seventh/i.test(text)) found.add(27);
  return [...found].sort((a, b) => a - b);
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const checkedAt = new Date().toISOString();
  const newItems = [];
  let latestFound = KNOWN_LATEST;
  let reached = 0;
  const errors = [];

  for (const s of SOURCES) {
    try {
      const text = await fetchText(s.url, 10000);
      reached++;
      for (const n of findAmendmentNumbers(text)) {
        if (n > latestFound) latestFound = n;
      }
      if (latestFound > KNOWN_LATEST) {
        newItems.push(
          `${s.name} mentions the ${latestFound}th Amendment — newer than this page's snapshot (27th Amendment)`
        );
      }
    } catch (e) {
      errors.push(`${s.name}: ${e.message}`);
    }
  }

  if (reached === 0) {
    return res.status(503).json({
      ok: false,
      checkedAt,
      latestAmendmentFound: KNOWN_LATEST,
      updateAvailable: false,
      newItems: [],
      error: "Could not reach the official sources: " + errors.join("; "),
    });
  }

  return res.status(200).json({
    ok: true,
    checkedAt,
    latestAmendmentFound: latestFound,
    updateAvailable: latestFound > KNOWN_LATEST,
    newItems,
    sources: SOURCES.map((s) => s.url),
    note:
      latestFound > KNOWN_LATEST
        ? "A newer amendment is mentioned on an official source. The page snapshot still needs a human to read the official text and update the Constitution data — this check only detects, it does not rewrite the law."
        : "Nothing newer than the 27th Amendment found on the official sources.",
  });
};
