// Search engines and AI assistants: what they need to find and understand World Maps.
//   headFor*()  canonical address, social-share tags and JSON-LD for the home page and each map
//   writeSite() static, text-only pages that crawlers can read (the maps themselves are a canvas):
//               per map a list page, one page per type and one per country; plus sitemap.xml,
//               robots.txt, llms.txt, privacy.html, 404.html and (with AdSense set) ads.txt.
//               Written to site/ (not in git: rebuilt on deploy).
// Everything comes from the built data, so the same data always gives the same files.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { adsMeta, adsTxt } from './ads.mjs';
import { textPageAnalytics } from './analytics.mjs';

export const SITE = 'https://worldmaps.site';
export const SITE_NAME = 'World Maps';
export const OUT_DIR = 'site';
const TOP = 100; // rows on a list page
// A country or type gets its own page from this many (ranked) items: fewer is a thin page.
const MIN_COUNTRY = 10;
const MIN_TYPE = 10;
// Money figures (net worth, market value) are ranked only when they are recent: older figures
// are not put beside new ones. A figure dated only by its year counts as of the end of that year.
export const FRESH_MONTHS = 18;
export const freshYear = (date) => { const d = new Date(`${date || new Date().toISOString().slice(0, 10)}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - FRESH_MONTHS); return d.getUTCFullYear(); };
const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/';
const CREDITS = 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth';

/* ---------- Small helpers ---------- */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const sha = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const fmt = new Intl.NumberFormat('en-US');
// JSON inside <script>: no way to close the element early.
const ldJson = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
export const slug = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
export const pathOf = (page) => `/${page.out.replace(/\.html$/, '')}`;
const abs = (p) => SITE + p;
const listPath = (page) => `${pathOf(page)}/list`;
const typePath = (page, t) => `${pathOf(page)}/type/${slug(t.name)}`;
const countryPath = (page, country) => `${pathOf(page)}/country/${slug(country)}`;
const THE = /^(United |Netherlands$|Philippines$|Czech Republic$|Bahamas$|Maldives$|Gambia$|Central African|Dominican Republic$|Democratic Republic|Republic of |Solomon Islands$|Marshall Islands$|Comoros$|Cayman Islands$|British Virgin|Faroe Islands$|Seychelles$|Vatican|Isle of Man$|Falkland)/;
export const theCountry = (c) => (THE.test(c) ? `the ${c}` : c);
// Town and country (maps from src/maps/ call the town "place"); never the country twice.
const place = (c) => {
  if (Array.isArray(c.countries) && c.countries.length > 1) return andList(c.countries);
  const town = typeof c.city === 'string' ? c.city : typeof c.place === 'string' ? c.place : '';
  if (!town || town === c.country) return c.country || '';
  return !c.country || town.endsWith(c.country) ? town : `${town}, ${c.country}`;
};
// US$ amounts as the maps show them: US$3.9 trillion, US$250 billion, US$12 million.
export function money(v) {
  for (const [u, w] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']]) {
    if (v >= u) { const x = v / u; return `US$${x >= 100 ? Math.round(x) : x.toPrecision(2).replace(/\.0$/, '')} ${w}`; }
  }
  return `US$${fmt.format(Math.round(v / 1000) * 1000)}`;
}
// "A, B and C"
const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
// The item's own page elsewhere: its English Wikipedia article, else its Wikidata entry.
function sourceUrl(c) {
  if (typeof c.wiki === 'string' && /^[^\s?#\\/][^\s?#\\]*$/.test(c.wiki)) return `https://en.wikipedia.org/wiki/${c.wiki}`;
  if (typeof c.id === 'string' && /^Q\d+$/.test(c.id)) return `https://www.wikidata.org/wiki/${c.id}`;
  return null;
}
// Every country an item is in (a lake on a border is in two).
const countriesOf = (c) => (Array.isArray(c.countries) && c.countries.length ? c.countries : c.country ? [c.country] : []);
// "22 December 2026"
const longDate = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
// Country populations from data/countries.json (scripts/fetch-countries.mjs), for per-person facts.
let POPULATION = null;
const populations = (root) => {
  if (POPULATION) return POPULATION;
  try { POPULATION = new Map(JSON.parse(readFileSync(path.join(root, 'data/countries.json'), 'utf8')).countries.map((c) => [c.name, c.population])); } catch { POPULATION = new Map(); }
  return POPULATION;
};
const dataDate = (page, root) => {
  try { const j = JSON.parse(readFileSync(path.join(root, page.data), 'utf8')); return j.generated || j.fetched || null; } catch { return null; }
};

/* ---------- What each map's list pages say ----------
   Each cell is [text, note]: the note (e.g. "estimate") is shown small after the text. The last
   column is the one phones keep (with the name), so it should be the key figure.
   Maps without an entry here get name, type and place, ranked as on the map, with no value
   printed (their value may not be money); a page can add seo: { value(c) → [text, note], valueLabel }. */
const KINDS = {
  companies: {
    typeTitle: (t) => `${t.name} companies`,
    countryTitle: (c) => `Companies headquartered in ${theCountry(c)}`,
    allTitle: 'The world’s largest companies',
    countryVerb: 'are headquartered in',
    rank: 'Ranked by value: market value for listed companies, otherwise net worth (total equity), otherwise an estimate, which is marked as one. Only figures from the last 18 months are ranked.',
    ranked: (c, year) => c.valueYear != null && c.valueYear >= year,
    columns: [
      ['Industry', (c) => [c.industry || '']],
      ['Headquarters', (c) => [place(c)]],
      ['Value', (c) => {
        if (!(c.value > 0)) return ['Unknown'];
        const est = String(c.valueKind || '').startsWith('est');
        const how = { market: 'market value', equity: 'net worth' }[c.valueKind];
        return [`≈ ${money(c.value)}`, est ? 'estimate' : `${how || 'value'}${c.valueYear ? `, ${c.valueYear}` : ''}`];
      }]
    ]
  },
  movies: {
    typeTitle: (t) => `${t.name} films`,
    countryTitle: (c) => `Films from ${theCountry(c)}`,
    allTitle: 'The world’s biggest films',
    countryVerb: 'are from',
    rank: 'Ranked as on the map: by box office, or, where the box office isn’t known, by an estimate from how widely the film is covered on Wikipedia.',
    columns: [
      ['Year', (c) => [c.status === 'upcoming' ? 'Upcoming' : c.year ? String(c.year) : (c.date || '').slice(0, 4)]],
      ['Directed by', (c) => [c.directors || '']],
      ['Country', (c) => [c.countries || c.country || '']],
      ['Box office', (c) => (c.valueKind === 'box-office' && c.value > 0 ? [`≈ ${money(c.value)}`, c.boxOfficeYear ? String(c.boxOfficeYear) : null]
        : [c.status === 'upcoming' ? 'Not released yet' : 'Unknown'])]
    ]
  },
  people: {
    typeTitle: (t) => `Billionaires in ${t.name.replace(/^./, (x) => x.toLowerCase())}`,
    countryTitle: (c) => `Billionaires in ${theCountry(c)}`,
    allTitle: 'The world’s richest people',
    countryVerb: 'are placed in',
    rank: 'Ranked by net worth as reported on Wikidata (often from published rich lists). Only figures from the last 18 months are ranked. Placed where they live, else where they were born, at city level.',
    ranked: (c, year) => c.valueYear != null && c.valueYear >= year,
    columns: [
      ['Wealth from', (c) => [(c.sources || '').split(', ').slice(0, 3).join(', ')]],
      ['Place', (c) => [place(c), { birthplace: 'birthplace', citizenship: 'country' }[c.placeKind] || null]],
      ['Net worth', (c) => [`≈ ${money(c.value)}`, `reported${c.valueYear ? `, ${c.valueYear}` : ''}`]]
    ]
  }
};
function kindOf(page) {
  if (KINDS[page.key]) return KINDS[page.key];
  const noun = page.noun || page.navName.toLowerCase();
  const Noun = noun.replace(/^./, (x) => x.toUpperCase());
  const value = page.seo?.value ? [[page.seo.valueLabel || 'Size', page.seo.value]] : [];
  return {
    typeTitle: (t) => `${page.navName}: ${t.name}`,
    countryTitle: (c) => `${Noun} in ${theCountry(c)}`,
    allTitle: `${page.navName} of the world`,
    countryVerb: 'are in',
    rank: page.seo?.rank || (page.seo?.value ? `Ranked by ${page.seo.valueLabel.toLowerCase()}, as on the map.` : 'Ranked as on the map: the biggest bubbles first.'),
    columns: [['Place', (c) => [place(c)]], ...value],
    hasValue: Boolean(page.seo?.value)
  };
}

/* ---------- <head> tags for the home page and the maps ---------- */
const ogImage = (root, key) => (existsSync(path.join(root, 'assets/og', `${key}.png`)) ? `${SITE}/og/${key}.png` : null);
function socialTags({ title, description, url, image, type = 'website' }) {
  return [
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:site_name" content="${SITE_NAME}">`,
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    image ? `<meta property="og:image" content="${esc(image)}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">` : '',
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`
  ].filter(Boolean).join('\n');
}
const breadcrumbs = (trail) => ({
  '@type': 'BreadcrumbList',
  itemListElement: trail.map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(p) }))
});

// description: the home page's meta description, already HTML-escaped.
// ads: from adsConfig() in scripts/ads.mjs (adds the AdSense site tag once a client is set).
const withAds = (ads, head) => (ads && adsMeta(ads) ? `${adsMeta(ads)}\n${head}` : head);
export function headForHome({ built, description: html, root, ads }) {
  const description = html.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const url = `${SITE}/`;
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${url}#site`, name: SITE_NAME, url, description, inLanguage: 'en' },
      {
        '@type': 'ItemList', name: 'The maps', numberOfItems: built.length,
        itemListElement: built.map(({ page }, i) => ({ '@type': 'ListItem', position: i + 1, name: page.text.TITLE, url: abs(pathOf(page)) }))
      }
    ]
  };
  return withAds(ads, `${socialTags({ title: `${SITE_NAME}: interactive 3D globes of the world`, description, url, image: ogImage(root, 'home') })}\n${ldJson(ld)}`);
}

export function headForMap({ page, items, root, ads }) {
  const url = abs(pathOf(page));
  const countries = new Set(items.map((c) => c.country).filter(Boolean)).size;
  const date = dataDate(page, root);
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Dataset', name: page.text.TITLE, url,
        description: `${page.text.DESCRIPTION} ${fmt.format(items.length)} ${page.noun}${countries ? ` in ${countries} countries` : ''}, from Wikidata. ${findings(page, items, rankedOf(page, items, root), root).summary}`.trim(),
        license: CC0, isAccessibleForFree: true, isBasedOn: 'https://www.wikidata.org/',
        creator: { '@type': 'Organization', name: SITE_NAME, url: `${SITE}/` },
        spatialCoverage: { '@type': 'Place', name: 'World' },
        keywords: page.types.map((t) => t.name),
        ...(date ? { dateModified: date } : {})
      },
      breadcrumbs([[SITE_NAME, '/'], [page.navName, pathOf(page)]])
    ]
  };
  return withAds(ads, `${socialTags({ title: page.text.TITLE, description: page.text.DESCRIPTION, url, image: ogImage(root, page.key) || ogImage(root, 'home') })}\n${ldJson(ld)}`);
}

// Links from the home page to each map's list page (crawlers follow them; people can browse).
export const listLinks = (built) => built.map(({ page }) => `<a href="${listPath(page)}">${esc(page.navName)}</a>`).join(' · ');

/* ---------- The text pages ---------- */
const CSS = `
:root{color-scheme:dark;--ink:#e5e7eb;--muted:#94a3b8;--line:rgba(148,163,184,.22);--accent:#38bdf8}
*{box-sizing:border-box}
body{margin:0;background:#000;color:var(--ink);font:16px/1.55 "Segoe UI",system-ui,-apple-system,Roboto,"Helvetica Neue",Arial,sans-serif}
main{max-width:1100px;margin:0 auto;padding:40px 24px 64px}
a{color:var(--accent)}
.crumbs{font-size:14px;color:var(--muted);margin:0 0 18px}
.crumbs a{color:var(--muted)}
h1{margin:0 0 12px;font-weight:300;font-size:42px;line-height:1.1;color:#fff}
h2{margin:36px 0 12px;font-size:20px;font-weight:600;color:#fff}
.lead{margin:0 0 16px;font-size:18px;color:#cbd5e1;max-width:780px}
.note{margin:12px 0 0;font-size:13px;color:var(--muted);max-width:780px}
.open{display:inline-block;margin:4px 0 8px;padding:10px 18px;border-radius:999px;background:var(--accent);color:#04121c;font-weight:600;text-decoration:none}
.open:hover{background:#7dd3fc}
.wrap{overflow-x:auto;margin-top:22px;border:1px solid var(--line);border-radius:12px}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{padding:9px 12px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.04em;background:rgba(15,18,28,.9)}
tr:last-child td{border-bottom:0}
td.n{color:var(--muted);width:3em;text-align:right}
td.name a{color:#fff;font-weight:600;text-decoration:none}
td.name a:hover{text-decoration:underline}
small{color:var(--muted);font-size:12px}
small.est{color:#fbbf24}
.links{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.links a,.links span{display:inline-block;padding:5px 12px;border:1px solid var(--line);border-radius:999px;text-decoration:none;color:var(--ink);font-size:14px}
.links a:hover{border-color:rgba(255,255,255,.4)}
.links small{margin-left:4px}
footer{margin-top:48px;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:12px}
.v{white-space:nowrap}
.facts{margin:0;padding-left:1.2em;max-width:780px}.facts li{margin:6px 0}
.faq{margin:0;max-width:780px}.faq dt{margin:16px 0 4px;font-weight:600;color:#fff}.faq dd{margin:0;color:#cbd5e1}
@media (max-width:640px){main{padding:28px 14px 48px}h1{font-size:30px}.lead{font-size:16px}th,td{padding:8px}td.n{width:2.2em}.hide-s{display:none}td small{display:block}}
`.trim();
// Cloudflare Web Analytics on the text pages (set by writeSite): the beacon tag and what it may reach.
let ANALYTICS = null;
const csp = () => { const a = textPageAnalytics(ANALYTICS); return ["default-src 'none'", ...(a.script.length ? [`script-src ${a.script.join(' ')}`, `connect-src ${a.connect.join(' ')}`] : []), `style-src ${sha(CSS)}`, "img-src 'none'", "base-uri 'none'", "form-action 'none'", "object-src 'none'"].join('; '); };

function shell({ title, description, url, crumbs, body, ld, noindex = false, updated = null }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp()}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="color-scheme" content="dark">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">' : socialTags({ title, description, url })}
${ld ? ldJson(ld) : ''}
<style>${CSS}</style>
${textPageAnalytics(ANALYTICS).tag}
</head>
<body>
<main>
${crumbs ? `<nav class="crumbs" aria-label="Breadcrumb">${crumbs.map(([n, p], i) => (i < crumbs.length - 1 ? `<a href="${p}">${esc(n)}</a>` : `<span aria-current="page">${esc(n)}</span>`)).join(' › ')}</nav>` : ''}
${body}
<footer><p>${updated ? `Data updated ${esc(longDate(updated))}. ` : ''}${esc(CREDITS)}. Free to reuse (CC0). <a href="/">${SITE_NAME}</a> · <a href="/method">How the maps are made</a> · <a href="/privacy">Privacy</a></p></footer>
</main>
</body>
</html>
`;
}

// The table of the top items. showType: add a Type column (not on a type's own page).
function table(page, rows, typeOf, showType) {
  const kind = kindOf(page);
  const cols = [...(showType ? [['Type', (c) => [typeOf(c)?.short || '']]] : []), ...kind.columns];
  const cell = ([text, note]) => `<span class="v">${esc(text)}</span>${note ? ` <small${note === 'estimate' ? ' class="est"' : ''}>${esc(note)}</small>` : ''}`;
  const head = `<tr><th scope="col">#</th><th scope="col">Name</th>${cols.map(([h], i) => `<th scope="col"${i < cols.length - 1 ? ' class="hide-s"' : ''}>${esc(h)}</th>`).join('')}</tr>`;
  const body = rows.map((c, i) => {
    const url = sourceUrl(c);
    const name = url ? `<a href="${esc(url)}">${esc(c.name)}</a>` : esc(c.name);
    return `<tr><td class="n">${i + 1}</td><td class="name">${name}</td>${cols.map(([, f], j) => `<td${j < cols.length - 1 ? ' class="hide-s"' : ''}>${cell(f(c))}</td>`).join('')}</tr>`;
  }).join('\n');
  return `<div class="wrap"><table>\n<thead>${head}</thead>\n<tbody>\n${body}\n</tbody>\n</table></div>`;
}
const itemListLd = (title, url, rows) => ({
  '@type': 'ItemList', name: title, url, numberOfItems: rows.length,
  itemListElement: rows.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, ...(sourceUrl(c) ? { url: sourceUrl(c) } : {}) }))
});
const pills = (entries) => `<ul class="links">${entries.map(([label, n, href]) => `<li>${href ? `<a href="${href}">` : '<span>'}${esc(label)} <small>${fmt.format(n)}</small>${href ? '</a>' : '</span>'}</li>`).join('')}</ul>`;
// Keep a description to what search results show (about 155 characters).
function describe(first, names) {
  let out = first;
  for (let k = Math.min(5, names.length); k > 0; k--) {
    const s = `${first} Top: ${andList(names.slice(0, k))}.`;
    if (s.length <= 158) { out = s; break; }
  }
  return out;
}

// What the data shows, in plain sentences: the key facts and the questions under each list.
// ranked: the items in ranking order. Returns { facts: [sentence], faq: [[question, answer]], summary }.
export function findings(page, items, ranked, root) {
  const kind = kindOf(page);
  const noun = page.noun;
  const total = items.length;
  const tally = new Map();
  for (const c of items) for (const k of countriesOf(c)) tally.set(k, (tally.get(k) || 0) + 1);
  const countries = [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const pct = (n) => { const x = (100 * n) / total; return x >= 10 ? `${Math.round(x)}%` : `${x.toFixed(1).replace(/\.0$/, '')}%`; };
  const facts = [], faq = [];
  if (countries.length) {
    const [[c1, n1], ...rest] = countries;
    const next = rest.slice(0, 2).map(([c, n]) => `${theCountry(c)} (${fmt.format(n)})`);
    facts.push(`${theCountry(c1).replace(/^./, (x) => x.toUpperCase())} has the most ${noun}: ${fmt.format(n1)} of ${fmt.format(total)} (${pct(n1)})${next.length ? `, ahead of ${andList(next)}` : ''}.`);
    faq.push([`Which country has the most ${noun}?`, `${theCountry(c1).replace(/^./, (x) => x.toUpperCase())}, with ${fmt.format(n1)} of the ${fmt.format(total)} ${noun} on the map (${pct(n1)})${next.length ? `, followed by ${andList(next)}` : ''}.`]);
    // Per person: countries of a million people or more with at least 3 (else one item in a
    // small country tops the list).
    const pop = populations(root);
    const per = countries.filter(([c, n]) => n >= 3 && pop.get(c) >= 1e6).map(([c, n]) => [c, n, (n / pop.get(c)) * 1e6]).sort((a, b) => b[2] - a[2]);
    if (per.length >= 3) {
      const show = (x) => (x >= 10 ? fmt.format(Math.round(x)) : x >= 1 ? x.toFixed(1).replace(/\.0$/, '') : x.toPrecision(2));
      const [c, n, x] = per[0];
      const second = per[1];
      const detail = `${show(x)} per million people (${fmt.format(n)} in all), then ${theCountry(second[0])} with ${show(second[2])}`;
      facts.push(`Per person, ${theCountry(c)} has the most ${noun}: ${detail}.`);
      faq.push([`Which country has the most ${noun} per person?`, `Among countries of a million people or more, ${theCountry(c)}: ${detail}. Populations from Wikidata.`]);
    }
    facts.push(`The map covers ${countries.length} ${countries.length === 1 ? 'country' : 'countries'}${countries.length > 1 ? `; the top 5 hold ${pct(countries.slice(0, 5).reduce((t, [, n]) => t + n, 0))} of all ${noun}` : ''}.`);
  }
  const first = ranked[0];
  if (first) {
    const last = kind.columns.at(-1);
    const value = kind.hasValue || KINDS[page.key] ? last[1](first) : null;
    const v = value && value[0] && value[0] !== 'Unknown' ? `, ${value[0]}${value[1] ? ` (${value[1]})` : ''}` : '';
    const where = place(first);
    const answer = `${first.name}${where ? `, ${where}` : ''}${v}.`;
    facts.push(`First in the ranking: ${answer}`);
    faq.push([`Which ranks first on the ${page.navName} map?`, `${answer} ${kind.rank}`]);
  }
  if (page.types.length > 1) {
    const byType = new Map();
    for (const c of items) byType.set(c.sector, (byType.get(c.sector) || 0) + 1);
    const top = page.types.filter((t) => t.key !== 'other' && byType.get(t.key)).sort((a, b) => byType.get(b.key) - byType.get(a.key))[0];
    if (top && byType.size > 1) facts.push(`The largest group is “${top.name}”: ${fmt.format(byType.get(top.key))} ${noun} (${pct(byType.get(top.key))}).`);
  }
  faq.push([`How many ${noun} are on the map?`, `${fmt.format(total)}${countries.length ? `, in ${countries.length} ${countries.length === 1 ? 'country' : 'countries'}` : ''}.`]);
  return { facts, faq, summary: facts.slice(0, 2).join(' ') };
}

// The items in ranking order: by value, and (net worth, market value) only recent figures.
function rankedOf(page, items, root) {
  const kind = kindOf(page), year = freshYear(dataDate(page, root));
  return items.filter((c) => !kind.ranked || kind.ranked(c, year)).sort((a, b) => (b.value || 0) - (a.value || 0) || String(a.name).localeCompare(String(b.name)));
}

function mapPages(page, items, root) {
  const kind = kindOf(page);
  const mapPath = pathOf(page);
  const date = dataDate(page, root);
  // Ranked: the items whose figure is recent enough (all of them on most maps).
  const year = freshYear(date);
  const isRanked = kind.ranked ? (c) => kind.ranked(c, year) : () => true;
  const byValue = items.filter(isRanked).sort((a, b) => (b.value || 0) - (a.value || 0) || String(a.name).localeCompare(String(b.name)));
  const unranked = (list) => {
    const n = list.filter((c) => !isRanked(c)).length;
    return n ? `<p class="note">${fmt.format(n)} more ${n === 1 ? 'is' : 'are'} on the map but not ranked here: ${n === 1 ? 'its' : 'their'} latest figure is from before ${year}, too old to compare with recent ones.</p>` : '';
  };
  const typeOf = new Map(page.types.map((t) => [t.key, t]));
  const typeOfItem = (c) => typeOf.get(c.sector);
  const total = items.length;
  const count = (list, key) => { const m = new Map(); for (const c of list) for (const k of [].concat(key(c))) if (k) m.set(k, (m.get(k) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); };
  const countries = count(items, countriesOf);
  const rankedIn = new Map(count(byValue, countriesOf));
  const countryPages = new Set(countries.filter(([c]) => (rankedIn.get(c) || 0) >= MIN_COUNTRY).map(([c]) => c));
  const typeCounts = new Map(count(items, (c) => c.sector));
  const rankedTypes = new Map(count(byValue, (c) => c.sector));
  const typePages = page.types.length > 1 ? page.types.filter((t) => t.key !== 'other' && (rankedTypes.get(t.key) || 0) >= MIN_TYPE) : [];
  const crumbsTo = (name, p) => [[SITE_NAME, '/'], [page.navName, listPath(page)], [name, p]];
  const openMap = (hash, label) => `<p><a class="open" href="${mapPath}${hash ? `#${hash}` : ''}">${esc(label)} →</a></p>`;
  const typePills = (list) => pills(page.types.map((t) => [t.name, list ? list.get(t.key) || 0 : typeCounts.get(t.key) || 0, typePages.includes(t) ? typePath(page, t) : null]).filter(([, n]) => n > 0));
  const countryPills = (rows) => pills(rows.map(([c, n]) => [c, n, countryPages.has(c) ? countryPath(page, c) : null]));
  const source = `<p class="note">Source: ${esc(page.text.CREDITS.split(' · ')[0].replace(/^Data: /, ''))}. Data updated ${esc(longDate(date))}. <a href="/method">How the maps are made</a>.</p>`;
  const out = [];

  // 1. The list page: what the map shows, the key facts, questions, the top items, and every type and country page.
  {
    const p = listPath(page), rows = byValue.slice(0, TOP);
    const title = `${kind.allTitle}: top ${rows.length} on a 3D map`;
    const first = `${fmt.format(total)} ${page.noun}${countries.length ? ` from ${countries.length} countries` : ''} on an interactive 3D globe, from Wikidata.`;
    const { facts, faq } = findings(page, items, byValue, root);
    const body = `<h1>${esc(kind.allTitle)}</h1>
<p class="lead">The ${esc(page.navName)} map has ${fmt.format(total)} ${esc(page.noun)}${countries.length ? ` from ${countries.length} countries` : ''}. ${esc(page.text.DESCRIPTION)} Below are the key facts, then the top ${rows.length}; browse the rest by ${typePages.length ? 'type or ' : ''}country.</p>
${openMap('', `Open the ${page.navName} map`)}
${facts.length ? `<h2>Key facts</h2>\n<ul class="facts">${facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
<h2>Top ${rows.length}</h2>
<p class="note">${esc(kind.rank)}</p>
${table(page, rows, typeOfItem, page.types.length > 1)}
${unranked(items)}
<h2>Questions</h2>
<dl class="faq">${faq.map(([q, a]) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join('')}</dl>
${typePages.length ? `<h2>By type</h2>\n${typePills()}` : ''}
${countries.length ? `<h2>By country</h2>\n${countryPills(countries)}` : ''}
${source}`;
    out.push({ p, html: shell({ title: `${title} | ${SITE_NAME}`, description: describe(first, rows.map((c) => c.name)), url: abs(p), crumbs: [[SITE_NAME, '/'], [page.navName, p]], body, updated: date,
      ld: { '@context': 'https://schema.org', '@graph': [
        { '@type': 'CollectionPage', name: title, url: abs(p), isPartOf: { '@id': `${SITE}/#site` }, ...(date ? { dateModified: date } : {}), mainEntity: itemListLd(title, abs(p), rows) },
        { '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
        breadcrumbs([[SITE_NAME, '/'], [page.navName, p]])] } }) });
  }

  // 2. One page per type.
  for (const t of typePages) {
    const p = typePath(page, t), all = items.filter((c) => c.sector === t.key), list = byValue.filter((c) => c.sector === t.key), rows = list.slice(0, TOP);
    const heading = kind.typeTitle(t);
    const cs = count(all, countriesOf);
    const first = `${fmt.format(all.length)} ${heading.toLowerCase()}${cs.length ? ` from ${cs.length} countries` : ''} on an interactive 3D world map.`;
    const body = `<h1>${esc(heading)}</h1>
<p class="lead">${fmt.format(all.length)} of the ${fmt.format(total)} ${esc(page.noun)} on the ${esc(page.navName)} map are in the “${esc(t.name)}” group${cs.length ? `, from ${cs.length} ${cs.length === 1 ? 'country' : 'countries'}` : ''}${cs.length ? `; the most are in ${esc(theCountry(cs[0][0]))} (${fmt.format(cs[0][1])})` : ''}. ${rows.length < list.length ? `These are the top ${rows.length}.` : ''}</p>
${openMap(`type=${encodeURIComponent(t.key)}`, `See them on the 3D map`)}
<p class="note">${esc(kind.rank)}</p>
${table(page, rows, typeOfItem, false)}
${unranked(all)}
${cs.length ? `<h2>Where they are</h2>\n${countryPills(cs.slice(0, 40))}` : ''}
<h2>Other types</h2>
${typePills()}
${source}`;
    out.push({ p, html: shell({ title: `${heading}: top ${rows.length} on a 3D map | ${SITE_NAME}`, description: describe(first, rows.map((c) => c.name)), url: abs(p), crumbs: crumbsTo(t.name, p), body, updated: date,
      ld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'CollectionPage', name: heading, url: abs(p), isPartOf: { '@id': `${SITE}/#site` }, mainEntity: itemListLd(heading, abs(p), rows) }, breadcrumbs(crumbsTo(t.name, p))] } }) });
  }

  // 3. One page per country with enough items (a lake on a border is listed in each country).
  for (const [country] of countries.filter(([c]) => countryPages.has(c))) {
    const p = countryPath(page, country), all = items.filter((c) => countriesOf(c).includes(country)), list = byValue.filter((c) => countriesOf(c).includes(country)), rows = list.slice(0, TOP);
    const heading = kind.countryTitle(country);
    const types = new Map(count(all, (c) => c.sector));
    const share = Math.round((100 * all.length) / total);
    const first = `${fmt.format(all.length)} ${page.noun} ${kind.countryVerb} ${theCountry(country)}, on an interactive 3D world map.`;
    const others = countries.filter(([c]) => c !== country && countryPages.has(c)).slice(0, 30);
    const shared = all.filter((c) => countriesOf(c).length > 1).length;
    const body = `<h1>${esc(heading)}</h1>
<p class="lead">${fmt.format(all.length)} of the ${fmt.format(total)} ${esc(page.noun)} on the ${esc(page.navName)} map ${esc(kind.countryVerb)} ${esc(theCountry(country))}${share >= 1 ? ` (${share}%)` : ''}.${shared ? ` ${fmt.format(shared)} of them ${shared === 1 ? 'is' : 'are'} shared with another country.` : ''} ${rows.length < list.length ? `These are the top ${rows.length}.` : ''}</p>
${openMap('', `Open the ${page.navName} map`)}
<p class="note">${esc(kind.rank)}</p>
${table(page, rows, typeOfItem, page.types.length > 1)}
${unranked(all)}
${page.types.length > 1 ? `<h2>By type</h2>\n${typePills(types)}` : ''}
<h2>Other countries</h2>
${countryPills(others)}
${source}`;
    out.push({ p, html: shell({ title: `${heading}: top ${rows.length} on a 3D map | ${SITE_NAME}`, description: describe(first, rows.map((c) => c.name)), url: abs(p), crumbs: crumbsTo(country, p), body, updated: date,
      ld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'CollectionPage', name: heading, url: abs(p), isPartOf: { '@id': `${SITE}/#site` }, about: { '@type': 'Country', name: country }, mainEntity: itemListLd(heading, abs(p), rows) }, breadcrumbs(crumbsTo(country, p))] } }) });
  }
  return out;
}

/* ---------- robots.txt, sitemap.xml, llms.txt, 404 ---------- */
// AI crawlers and assistants named outright, so it is clear they are welcome (the * group allows them too).
const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User',
  'Google-Extended', 'Applebot-Extended', 'Applebot', 'Bingbot', 'CCBot', 'Meta-ExternalAgent', 'Amazonbot', 'DuckAssistBot', 'MistralAI-User'];
const robots = () => `# ${SITE_NAME}: search engines and AI assistants are welcome to read and cite every page.
User-agent: *
Allow: /

${AI_BOTS.map((b) => `User-agent: ${b}`).join('\n')}
Allow: /

Sitemap: ${SITE}/sitemap.xml
`;
const sitemap = (urls) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(({ p, date }) => `<url><loc>${esc(abs(p))}</loc>${date ? `<lastmod>${date}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`;
function llms(built, perMap) {
  const lines = [`# ${SITE_NAME}`, '',
    `> Interactive 3D globes of the world built from open data (Wikidata, CC0): ${andList(built.map(({ page }) => page.noun))}. Every map has text list pages by type and by country, which are the easiest pages to read and cite.`, '',
    'Data comes from Wikidata and is refreshed daily. Amounts are in US$; estimates are labelled as estimates. Free to reuse (CC0).', '', '## Maps', ''];
  for (const { page, items } of built) {
    const countries = new Set(items.map((c) => c.country).filter(Boolean)).size;
    lines.push(`- [${page.text.TITLE}](${abs(pathOf(page))}): ${page.text.DESCRIPTION} ${fmt.format(items.length)} ${page.noun}${countries ? ` in ${countries} countries` : ''}.`);
  }
  lines.push('', '## Lists (text)', '');
  for (const { page } of built) {
    const pages = perMap.get(page.key);
    lines.push(`- [${kindOf(page).allTitle}](${abs(listPath(page))}): the top ${TOP}, with links to ${pages.length - 1} pages by type and country.`);
  }
  lines.push('', '## Optional', '', `- [How the maps are made](${SITE}/method): sources, placing, sizes, rankings and update dates.`, `- [Sitemap](${SITE}/sitemap.xml): every page.`, '');
  return lines.join('\n');
}
const notFound = (built) => shell({
  title: `Page not found | ${SITE_NAME}`, description: 'This page does not exist.', noindex: true,
  body: `<h1>Page not found</h1>\n<p class="lead">There is no page at this address. Try one of the maps:</p>\n${pills(built.map(({ page, items }) => [page.navName, items.length, pathOf(page)]))}\n<p><a class="open" href="/">All maps →</a></p>`
});

// How the maps are made: sources, placing, sizes, rankings, estimates, updates; one row per map.
function method(built, root) {
  const p = '/method';
  const dates = built.map(({ page }) => dataDate(page, root)).filter(Boolean).sort();
  const rows = built.map(({ page, items }) => {
    const src = page.text.CREDITS.split(' · ')[0].replace(/^Data: /, '');
    return `<tr><td class="name"><a href="${listPath(page)}">${esc(page.navName)}</a></td><td>${fmt.format(items.length)}</td><td>${esc(src)}</td><td class="v">${esc(longDate(dataDate(page, root)) || 'Unknown')}</td></tr>`;
  }).join('\n');
  const body = `<h1>How the maps are made</h1>
<p class="lead">Every map on ${SITE_NAME} is built from open data, mostly Wikidata, the free database behind Wikipedia. Nothing is invented: a figure that is not on record is shown as unknown, and the few estimates are labelled as estimates wherever they appear.</p>
<h2>Where the data comes from</h2>
<p>Most maps come from Wikidata (CC0, free to reuse). A few use other open sources, named on each map and in the table below: The Economist for Big Mac prices, GBIF for whale sightings, Radio Browser for radio stations and CelesTrak for the orbit of the International Space Station. Country populations, used for the “per person” facts, are from Wikidata too.</p>
<h2>How things are placed</h2>
<p>Places, buildings and natural features are drawn at their own coordinates. A lake or a mountain on a border is listed under every country it is in. People are placed where they live, at city level only (a neighbourhood or district is replaced by its town or city); with no home on record, at their place of birth, else at their country’s capital. Companies are placed at their headquarters.</p>
<h2>How things are sized and ranked</h2>
<p>Each bubble is sized by one real figure, named on the map: a lake’s area, a building’s height, a company’s market value, a person’s reported net worth. Lists are ranked by the same figure. When the figure is rarely recorded (castles, observatories), the size is the number of Wikipedia languages that cover the place, and the map says so.</p>
<p>Money figures go out of date quickly. A net worth or company value is ranked only when it is from the last ${FRESH_MONTHS} months; older figures stay on the map, marked with their year, but are left out of the rankings so old and new figures are not compared. Amounts in other currencies are converted to US dollars at approximate 2024 rates.</p>
<h2>Estimates</h2>
<p>Only the Companies map uses estimates, for companies with no reported value: from their revenue or number of employees, compared with similar companies that report both. They are marked “estimate”. Nobody’s net worth is ever estimated.</p>
<h2>Mistakes and updates</h2>
<p>The data is downloaded again every day and every map is checked before it is published: a map whose new download looks broken keeps its previous data. Wikidata is edited by volunteers and contains mistakes; figures that cannot be true (a lake larger than the Caspian Sea) are left out. To correct an entry, edit it on Wikidata: the fix reaches these maps with the next daily update.</p>
<h2>Every map</h2>
<div class="wrap"><table>
<thead><tr><th scope="col">Map</th><th scope="col">Entries</th><th scope="col">Source</th><th scope="col">Data updated</th></tr></thead>
<tbody>
${rows}
</tbody>
</table></div>`;
  return { p, html: shell({ title: `How the maps are made: sources and method | ${SITE_NAME}`, description: `Where the data on ${SITE_NAME} comes from, how places are placed, sized and ranked, which figures are estimates, and when each map was last updated.`, url: abs(p), crumbs: [[SITE_NAME, '/'], ['How the maps are made', p]], body, updated: dates.at(-1),
    ld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage', name: 'How the maps are made', url: abs(p), isPartOf: { '@id': `${SITE}/#site` }, ...(dates.length ? { dateModified: dates.at(-1) } : {}) }, breadcrumbs([[SITE_NAME, '/'], ['How the maps are made', p]])] } }), date: dates.at(-1) };
}

// The privacy page. ads: from adsConfig(); contact: sponsors.json contact.url (mailto: or https://).
function privacy({ ads, analytics, contact, date }) {
  const p = '/privacy';
  const mail = typeof contact === 'string' && /^mailto:[^\s@<>"?]+@[^\s@<>"?]+/i.test(contact) ? contact.replace(/^mailto:/i, '').split('?')[0] : null;
  const adText = ads?.client ? `
<h2>Ads</h2>
<p>On days when no sponsor has booked the “Sponsor of the day” spot, it can show one ad from Google AdSense, labelled “Advertisement”. Google and its partners use cookies and similar technology to show ads, including ads based on your visits to this and other websites. Read <a href="https://policies.google.com/technologies/partner-sites">how Google uses information from sites that use its services</a>.</p>
<p>You can turn off personalised ads in <a href="https://adssettings.google.com/">Google’s Ad Settings</a>, or for many ad companies at <a href="https://www.aboutads.info/choices/">aboutads.info</a>. Visitors in the European Economic Area, the UK and Switzerland are asked for consent before personalised ads are shown.</p>` : `
<h2>Ads</h2>
<p>The site shows no third-party ads. The “Sponsor of the day” spot shows a sponsor booked directly, labelled “Sponsored”, and sets no cookies.</p>`;
  const body = `<h1>Privacy</h1>
<p class="lead">${SITE_NAME} has no accounts, no sign-up and no forms. It does not set cookies of its own and does not track you.</p>
<h2>What the server keeps</h2>
<p>Like every website, the server (Google Cloud Run) keeps standard request logs: the address of the page, the time, your IP address and your browser’s name. They are used only to keep the site running and safe, and Google Cloud deletes them after 30 days.</p>
${adText}
${analytics?.on ? `<h2>Visitor counts</h2>
<p>To count visits, every page loads Cloudflare Web Analytics. It records the page, the site you came from, your browser and device type, your country and how fast the page loaded. It sets no cookies, stores nothing on your device and does not follow you across sites. Read <a href="https://www.cloudflare.com/web-analytics/">how Cloudflare Web Analytics works</a> and <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare’s privacy policy</a>.</p>
` : ''}<h2>Links to other sites</h2>
<p>Sponsor links, “Buy me a coffee”, Wikipedia and Wikidata are other websites with their own privacy policies.</p>
<h2>Contact</h2>
<p>${mail ? `Questions about privacy: <a href="mailto:${esc(mail)}">${esc(mail)}</a>.` : 'Questions about privacy: use the “Contact us” button on any page.'}</p>
${date ? `<p class="note">Last updated ${date}.</p>` : ''}`;
  return { p, html: shell({ title: `Privacy | ${SITE_NAME}`, description: `How ${SITE_NAME} handles your data: no accounts, no cookies of its own${ads?.client ? ', and Google AdSense ads in the sponsor spot' : ''}.`, url: abs(p), crumbs: [[SITE_NAME, '/'], ['Privacy', p]], body,
    ld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage', name: 'Privacy', url: abs(p), isPartOf: { '@id': `${SITE}/#site` } }, breadcrumbs([[SITE_NAME, '/'], ['Privacy', p]])] } }) };
}

// Writes site/: the text pages, sitemap.xml, robots.txt, llms.txt, privacy.html, 404.html and ads.txt.
// Returns the number of pages written. built: [{ page, items }] as scripts/build.mjs has them.
export function writeSite({ built, root, ads, analytics, contact }) {
  ANALYTICS = analytics || null;
  const dir = path.join(root, OUT_DIR);
  rmSync(dir, { recursive: true, force: true });
  const put = (rel, text) => { const f = path.join(dir, rel); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, text); };
  const urls = [];
  const perMap = new Map();
  const dates = built.map(({ page }) => dataDate(page, root)).filter(Boolean).sort();
  urls.push({ p: '/', date: dates.at(-1) });
  const seen = new Set();
  for (const { page, items } of built) {
    const date = dataDate(page, root);
    urls.push({ p: pathOf(page), date });
    const pages = mapPages(page, items, root);
    perMap.set(page.key, pages);
    for (const { p, html } of pages) {
      if (seen.has(p)) throw new Error(`Two SEO pages at ${p}`);
      seen.add(p);
      put(`${p.slice(1)}.html`, html);
      urls.push({ p, date });
    }
  }
  const how = method(built, root);
  put('method.html', how.html);
  urls.push({ p: how.p, date: how.date });
  const priv = privacy({ ads, analytics, contact, date: dates.at(-1) });
  put('privacy.html', priv.html);
  urls.push({ p: priv.p, date: dates.at(-1) });
  const txt = ads && adsTxt(ads);
  if (txt) put('ads.txt', txt);
  put('sitemap.xml', sitemap(urls));
  put('robots.txt', robots());
  put('llms.txt', llms(built, perMap));
  put('404.html', notFound(built));
  if (existsSync(path.join(root, 'assets/og'))) {
    for (const key of ['home', ...built.map(({ page }) => page.key)]) {
      const f = path.join(root, 'assets/og', `${key}.png`);
      if (existsSync(f)) put(`og/${key}.png`, readFileSync(f));
    }
  }
  return seen.size;
}
