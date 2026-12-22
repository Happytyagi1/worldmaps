// Shared Wikidata SPARQL helper for the data scripts (generic User-Agent, retries with back-off).
const ENDPOINT = 'https://query.wikidata.org/sparql';
const UA = 'companies-map-build/1.0 (open-source data build script)';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const qid = (uri) => uri.slice(uri.lastIndexOf('/') + 1);

export async function sparql(query, attempt = 1) {
  let res, text;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ query }),
      signal: AbortSignal.timeout(120000)
    });
    if (res.ok) text = await res.text();
  } catch (err) {
    if (attempt < 6) { console.warn(`  network error (${err.cause?.code || err.name}), retrying`); await sleep(attempt * 10000); return sparql(query, attempt + 1); }
    throw err;
  }
  if (!res.ok) {
    if (attempt < 5 && (res.status === 429 || res.status >= 500)) {
      const wait = Number(res.headers.get('retry-after')) * 1000 || attempt * 15000;
      console.warn(`  HTTP ${res.status}, retrying in ${wait / 1000}s`);
      await sleep(wait);
      return sparql(query, attempt + 1);
    }
    throw new Error(`SPARQL HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  try {
    return JSON.parse(text).results.bindings;
  } catch {
    if (attempt < 5) { console.warn('  truncated response (query timeout), retrying'); await sleep(attempt * 10000); return sparql(query, attempt + 1); }
    throw new Error('Wikidata query keeps timing out');
  }
}

// Names: the English label, else the language-neutral "mul" label (Wikidata now stores many
// well-known names only there, e.g. "Avatar"). Fills item.name where missing; returns the count.
export async function fillNames(items) {
  const missing = items.filter((x) => !x.name || /^Q\d+$/.test(x.name));
  for (let i = 0; i < missing.length; i += 300) {
    const batch = missing.slice(i, i + 300);
    const rows = await sparql(`SELECT ?x ?l WHERE { VALUES ?x { ${batch.map((x) => `wd:${x.id}`).join(' ')} } ?x rdfs:label ?l . FILTER(LANG(?l) = "mul" || LANG(?l) = "en") }`);
    const by = new Map(batch.map((x) => [x.id, x]));
    for (const b of rows) {
      const x = by.get(qid(b.x.value));
      if (x && (b.l['xml:lang'] === 'en' || !x.name)) x.name = b.l.value;
    }
    await sleep(500);
  }
  return missing.filter((x) => x.name).length;
}
