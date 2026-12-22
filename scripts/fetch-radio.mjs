// Builds data/radio.json: radio stations around the world from the Radio Browser
// community API (https://api.radio-browser.info). The collected data (station
// names, tags, homepages, language, country, state) is public domain per the API's
// "Your freedoms" notice. Stream URLs are deliberately left out.
//
// Usage: node fetch-radio.mjs [output path]   (default: ./radio.json next to cwd)
import { writeFile } from "node:fs/promises";

const UA = "map-data-build/1.0";
const OUT = process.argv[2] || "radio.json";
const TARGET = 5000;
const PER_COUNTRY = 400;
const PAGE = 1000;
const MAX_PAGES = 60;

const TYPES = [
  { key: "news", name: "News / talk", short: "News", color: "#22d3ee",
    words: ["news", "talk", "noticias", "nachrichten", "informa", "actualit", "politic", "sport", "public radio", "npr", "bbc"] },
  { key: "pop", name: "Pop / hits / top 40", short: "Pop", color: "#facc15",
    words: ["pop", "hits", "top 40", "top40", "chart", "adult contemporary", "80s", "90s", "oldies", "schlager"] },
  { key: "rock", name: "Rock / metal / alternative", short: "Rock", color: "#f97316",
    words: ["rock", "metal", "alternative", "indie", "punk", "grunge"] },
  { key: "dance", name: "Dance / electronic / house / techno", short: "Dance", color: "#d946ef",
    words: ["dance", "electronic", "electro", "house", "techno", "trance", "edm", "club", "dnb", "drum and bass", "ambient", "lounge", "chill"] },
  { key: "classical", name: "Classical / jazz", short: "Classical", color: "#6366f1",
    words: ["classical", "classic music", "klassik", "clasica", "clásica", "jazz", "opera", "baroque", "symphon", "blues", "swing"] },
  { key: "religious", name: "Religious / christian / gospel / islam", short: "Religious", color: "#84cc16",
    words: ["religio", "christian", "gospel", "islam", "quran", "koran", "catholic", "católica", "worship", "church", "bible", "evangel", "sermon", "praise", "jesus", "muslim", "hindu", "devotional", "bhajan", "spiritual", "اسلام", "قرآن", "قران", "دين", "دینی"] },
  { key: "folk", name: "Folk / country / traditional / regional", short: "Folk", color: "#c08457",
    words: ["folk", "country", "traditional", "regional", "local", "volksmusik", "bluegrass", "celtic", "world music", "latin", "salsa", "cumbia", "regional mexicano", "ranchera", "bollywood", "afro", "reggae", "manele", "sertanejo", "forro", "forró", "flamenco", "fado"] },
];
const REGION_TAG = /^(south|north|central|western|eastern|rest|latin)-?(america|europe|asia|africa)$|^(africa|oceania|middle-east|europe|asia|usa|united states|uk)$/;
const OTHER = { key: "other", name: "Other", short: "Other", color: "#94a3b8" };

// Countries whose Radio Browser name is long-winded or not the common English name.
const COUNTRY_FIX = {
  "The United States Of America": "United States",
  "United States Of America": "United States",
  "The United Kingdom Of Great Britain And Northern Ireland": "United Kingdom",
  "The Russian Federation": "Russia",
  "Russian Federation": "Russia",
  "The Netherlands": "Netherlands",
  "The Philippines": "Philippines",
  "The Republic Of Korea": "South Korea",
  "Republic Of Korea": "South Korea",
  "Korea, Republic Of": "South Korea",
  "The Democratic People's Republic Of Korea": "North Korea",
  "Iran (Islamic Republic Of)": "Iran",
  "Islamic Republic Of Iran": "Iran",
  "Bolivia (Plurinational State Of)": "Bolivia",
  "Venezuela (Bolivarian Republic Of)": "Venezuela",
  "Viet Nam": "Vietnam",
  "Türkiye": "Turkey",
  "Turkiye": "Turkey",
  "Czechia": "Czech Republic",
  "Syrian Arab Republic": "Syria",
  "The Syrian Arab Republic": "Syria",
  "Lao People's Democratic Republic": "Laos",
  "Republic Of Moldova": "Moldova",
  "The Republic Of Moldova": "Moldova",
  "Moldova, Republic Of": "Moldova",
  "United Republic Of Tanzania": "Tanzania",
  "Tanzania, United Republic Of": "Tanzania",
  "Taiwan, Republic Of China": "Taiwan",
  "Taiwan, Province Of China": "Taiwan",
  "The Dominican Republic": "Dominican Republic",
  "The United Arab Emirates": "United Arab Emirates",
  "The Democratic Republic Of The Congo": "DR Congo",
  "The Congo": "Republic of the Congo",
  "Brunei Darussalam": "Brunei",
  "Palestine, State Of": "Palestine",
  "State Of Palestine": "Palestine",
  "Holy See": "Vatican City",
  "Côte D'ivoire": "Ivory Coast",
  "Côte D'Ivoire": "Ivory Coast",
  "Cabo Verde": "Cape Verde",
  "Eswatini": "Eswatini",
  "North Macedonia": "North Macedonia",
  "Republic Of North Macedonia": "North Macedonia",
  "The Bahamas": "Bahamas",
  "The Gambia": "Gambia",
  "The Sudan": "Sudan",
  "The Niger": "Niger",
  "The Comoros": "Comoros",
  "The Central African Republic": "Central African Republic",
  "The Marshall Islands": "Marshall Islands",
  "The Cayman Islands": "Cayman Islands",
  "The Falkland Islands Malvinas": "Falkland Islands",
  "The Faroe Islands": "Faroe Islands",
  "The Turks And Caicos Islands": "Turks and Caicos Islands",
  "The Northern Mariana Islands": "Northern Mariana Islands",
  "Micronesia (Federated States Of)": "Micronesia",
  "Reunion": "Réunion",
  "Bolivarian Republic Of Venezuela": "Venezuela",
  "The Democratic Peoples Republic Of Korea": "North Korea",
  "Dutch Part Sint Maarten": "Sint Maarten",
  "The United States Minor Outlying Islands": "US Minor Outlying Islands",
};
// lower-case joining words: "Isle Of Man" -> "Isle of Man"
const tidyCountry = (c) => c.replace(/(?<=\S) (And|Of|The)(?= )/g, (m) => m.toLowerCase());
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

function countryName(s) {
  let c = (s.country || "").trim();
  if (COUNTRY_FIX[c]) return COUNTRY_FIX[c];
  if (!c && /^[A-Z]{2}$/.test(s.countrycode || "")) {
    try { c = regionNames.of(s.countrycode); } catch { c = ""; }
  }
  c = COUNTRY_FIX[c] || c;
  return c ? tidyCountry(c) : null;
}

const clean = (v) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
const cut = (s, n) => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + "…");
const titleCase = (s) => s.replace(/\b\p{L}/gu, (m) => m.toUpperCase());

function isUrlName(n) {
  if (/^(https?:\/\/|www\.)/i.test(n)) return true;
  // a single token that looks like a domain, e.g. "radio123.com" or "stream.example.net/live"
  return !/\s/.test(n) && /^[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(n) && /\.[a-z]{2,}(\/|$)/i.test(n);
}

function genreOf(tags) {
  for (const t of TYPES) {
    if (tags.some((tag) => t.words.some((w) => tag === w || tag.includes(w)))) return t;
  }
  return OTHER;
}

async function getJSON(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText} for ${url}`);
  return r.json();
}

async function pickServers() {
  let names = [];
  try {
    const list = await getJSON("https://all.api.radio-browser.info/json/servers");
    names = [...new Set(list.map((s) => s.name).filter(Boolean))];
  } catch (e) {
    console.warn("server list failed:", e.message);
  }
  if (!names.length) names = ["de1.api.radio-browser.info", "fi1.api.radio-browser.info"];
  return names.sort(() => Math.random() - 0.5).map((n) => `https://${n}`);
}

async function fetchPage(servers, offset) {
  const qs = new URLSearchParams({
    has_geo_info: "true", hidebroken: "true", order: "clickcount", reverse: "true",
    limit: String(PAGE), offset: String(offset),
  });
  let lastErr;
  for (const base of servers) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try { return await getJSON(`${base}/json/stations/search?${qs}`); }
      catch (e) { lastErr = e; await new Promise((r) => setTimeout(r, 1500)); }
    }
  }
  throw lastErr;
}

const servers = await pickServers();
console.log("servers:", servers.join(", "));

const items = [];
const seen = new Set();
const seenNamePlace = new Set();
const perCountry = new Map();
const dropped = { notOk: 0, badGeo: 0, urlName: 0, noName: 0, noCountry: 0, cap: 0, dup: 0 };

for (let p = 0; p < MAX_PAGES && items.length < TARGET; p++) {
  const page = await fetchPage(servers, p * PAGE);
  if (!Array.isArray(page) || !page.length) break;
  for (const s of page) {
    if (items.length >= TARGET) break;
    if (Number(s.lastcheckok) !== 1) { dropped.notOk++; continue; }
    const lat = Number(s.geo_lat), lon = Number(s.geo_long);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0) ||
        Math.abs(lat) > 90 || Math.abs(lon) > 180) { dropped.badGeo++; continue; }
    const name = cut(clean(s.name), 100);
    if (!name) { dropped.noName++; continue; }
    if (isUrlName(name)) { dropped.urlName++; continue; }
    const country = countryName(s);
    if (!country) { dropped.noCountry++; continue; }
    if (!s.stationuuid || seen.has(s.stationuuid)) { dropped.dup++; continue; }
    // the same station is often listed several times (one per stream): keep the most-played
    const dupKey = `${name.toLowerCase()}|${lat.toFixed(2)}|${lon.toFixed(2)}`;
    if (seenNamePlace.has(dupKey)) { dropped.dup++; continue; }
    const n = perCountry.get(country) || 0;
    if (n >= PER_COUNTRY) { dropped.cap++; continue; }

    seen.add(s.stationuuid);
    seenNamePlace.add(dupKey);
    perCountry.set(country, n + 1);

    // drop location-only tags (country codes, the country's own name, "south-america" etc.)
    const cc = clean(s.countrycode).toLowerCase();
    const placeWords = new Set([country.toLowerCase(), cc, clean(s.country).toLowerCase(), clean(s.state).toLowerCase()]);
    const tagList = [...new Set(clean(s.tags).toLowerCase().split(",").map((t) => t.trim()).filter((t) =>
      t && !/^[a-z]{2}$/.test(t) && !placeWords.has(t) && !REGION_TAG.test(t)))];
    const type = genreOf(tagList);
    const tagsText = tagList.join(", ");
    const description = cut(type === OTHER && tagsText
      ? titleCase(tagsText)
      : `${type === OTHER ? "Radio" : type.short} station in ${country}`, 140);

    const facts = [];
    if (tagsText) facts.push(["Tags", cut(tagsText, 199)]);
    const lang = clean(s.language);
    if (lang) facts.push(["Language", cut(titleCase(lang.split(",").map((x) => x.trim()).filter(Boolean).join(", ")), 199)]);
    // clickcount = "Clicks within the last 24 hours" (docs.radio-browser.info)
    const clicks = Math.max(0, Math.round(Number(s.clickcount) || 0));
    facts.push(["Recent listens", `${clicks.toLocaleString("en-US")} (last 24 hours)`]);
    facts.push(["Votes", String(Math.max(0, Math.round(Number(s.votes) || 0)))]);
    const br = Number(s.bitrate);
    if (br > 0) facts.push(["Bitrate", `${br} kbps`]);
    const codec = clean(s.codec);
    if (codec && codec.toUpperCase() !== "UNKNOWN") facts.push(["Codec", cut(codec, 199)]);

    const home = clean(s.homepage);
    let link = null;
    // some "homepages" are really stream URLs: never link those
    const isStream = (u) => /\.(mp3|m3u8?|aac|pls|ogg|opus|flac|asx|xspf)(\?|$)/i.test(u.pathname) ||
      /\/(stream|listen|live|hls|icecast|shoutcast)(\/|$)/i.test(u.pathname) || /^(stream|streams|audio|icecast|live)\d*\./i.test(u.hostname);
    const streamUrls = new Set([clean(s.url), clean(s.url_resolved)].filter(Boolean));
    if (/^https:\/\//i.test(home) && !streamUrls.has(home)) {
      try { const u = new URL(home); if (u.protocol === "https:" && !isStream(u)) link = { url: u.href, text: "Station website ↗" }; } catch {}
    }

    const state = clean(s.state);
    items.push({
      id: `radio-${s.stationuuid}`,
      name,
      sector: type.key,
      status: null,
      description,
      country,
      place: state ? cut(state, 100) : null,
      placeKind: "own",
      lat: Math.round(lat * 1000) / 1000,
      lon: Math.round(lon * 1000) / 1000,
      value: Math.max(1, clicks),
      valueKind: "measured",
      facts,
      wikipedia: 1,
      wiki: null,
      link,
    });
  }
  console.log(`page ${p + 1}: ${items.length} kept`);
}

if (items.length < 1000) throw new Error(`only ${items.length} stations: refusing to write`);

const out = {
  generated: new Date().toISOString().slice(0, 10),
  source: "Radio Browser (radio-browser.info)",
  sizeMode: "measured",
  sizeLabel: "listens in the last 24 hours on Radio Browser",
  types: [...TYPES, OTHER].map(({ key, name, short, color }) => ({ key, name, short, color })),
  items,
};
await writeFile(OUT, JSON.stringify(out) + "\n");

const byGenre = {};
for (const it of items) byGenre[it.sector] = (byGenre[it.sector] || 0) + 1;
console.log(`wrote ${items.length} stations to ${OUT}`);
console.log("by genre:", byGenre);
console.log("top countries:", [...perCountry].sort((a, b) => b[1] - a[1]).slice(0, 15));
console.log("countries:", perCountry.size, "dropped:", dropped);
