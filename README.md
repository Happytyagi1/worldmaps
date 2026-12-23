<div align="center">

# 🌍 World Maps

**Interactive 3D globes of the world, built from open data.**

Companies, films, billionaires, YouTubers, museums, castles, skyscrapers, mountains, lakes and more:<br>
one glowing bubble per entry, sized by a real value, on a globe you can spin and zoom.

**[worldmaps.site](https://worldmaps.site)**

[![CI](https://github.com/Happytyagi1/worldmaps/actions/workflows/ci.yml/badge.svg)](https://github.com/Happytyagi1/worldmaps/actions/workflows/ci.yml)
[![Daily data update](https://github.com/Happytyagi1/worldmaps/actions/workflows/update.yml/badge.svg)](https://github.com/Happytyagi1/worldmaps/actions/workflows/update.yml)
![Data: Wikidata CC0](https://img.shields.io/badge/data-Wikidata%20CC0-0b7?style=flat)
![Hosting: Cloud Run](https://img.shields.io/badge/hosting-Google%20Cloud%20Run-4285F4?style=flat)

<img src="docs/companies.png" alt="The Companies map: a 3D globe with thousands of glowing bubbles over Europe and North America" width="860">

</div>

---

## The maps

Every map is a single self-contained HTML page: no server, no tracking, no network requests.

**People & business**

| Map | Where | Colour | Bubble size |
| --- | --- | --- | --- |
| [**Companies**](https://worldmaps.site/companies) | Headquarters | Industry | Market value, else net worth, else a labelled estimate |
| [**Billionaires**](https://worldmaps.site/people) | Residence, else birthplace | Source of wealth | Reported net worth (US$1 billion or more) |
| [**YouTubers**](https://worldmaps.site/youtubers) | Birthplace | Continent | YouTube subscribers (1 million or more) |
| [**Nobel laureates**](https://worldmaps.site/nobel) | Birthplace | Prize | Number of prizes |

**Culture**

| Map | Where | Colour | Bubble size |
| --- | --- | --- | --- |
| [**Movies**](https://worldmaps.site/movies) | Where the story is set, else filmed | Genre | Box office, else budget, else a labelled estimate |
| [**Museums**](https://worldmaps.site/museums) | The museum | Type of museum | Visitors a year |

**Places**

| Map | Where | Colour | Bubble size |
| --- | --- | --- | --- |
| [**Castles & palaces**](https://worldmaps.site/castles) | The castle | Century built | Wikipedia languages |
| [**Skyscrapers**](https://worldmaps.site/skyscrapers) | The tower (built, 100 m or more) | Use | Height |
| [**Stadiums**](https://worldmaps.site/stadiums) | The stadium (5,000 seats or more) | Sport | Capacity |
| [**Statues**](https://worldmaps.site/statues) | The statue (5 m or more) | Continent | Height |

**Science**

| Map | Where | Colour | Bubble size |
| --- | --- | --- | --- |
| [**Universities**](https://worldmaps.site/universities) | Main campus | Public or private | Students |
| [**Observatories**](https://worldmaps.site/observatories) | The site | Type | Wikipedia languages |

**Nature**

| Map | Where | Colour | Bubble size |
| --- | --- | --- | --- |
| [**Mountains**](https://worldmaps.site/mountains) | The summit (2,000 m or more) | Mountain range | Height |
| [**Lakes**](https://worldmaps.site/lakes) | The lake (10 km² or more) | Continent | Area |

**More maps** (from one shared engine: [`scripts/collections.mjs`](scripts/collections.mjs); most from Wikidata, three from other open sources)

*Space:* [Impact craters](https://worldmaps.site/craters) (200) · [Space agencies](https://worldmaps.site/space-agencies) (68)

*Nature:* [Endangered species](https://worldmaps.site/endangered) (1,202) · [Extinct animals](https://worldmaps.site/extinct) (170) · [Dog breeds](https://worldmaps.site/dog-breeds) (546) · [Cat breeds](https://worldmaps.site/cat-breeds) (87) · [Remarkable trees](https://worldmaps.site/trees) (2,875) · [Whale sightings](https://worldmaps.site/whales) (2,967)

*Extreme Earth:* [Waterfalls](https://worldmaps.site/waterfalls) (3,100) · [Caves](https://worldmaps.site/caves) (1,954) · [Deepest ocean points](https://worldmaps.site/ocean-deeps) (126) · [Tornadoes](https://worldmaps.site/tornadoes) (166) · [Tsunamis](https://worldmaps.site/tsunamis) (30) · [Volcanoes](https://worldmaps.site/volcanoes) (1,493)

*History:* [Empires](https://worldmaps.site/empires) (17) · [Countries that no longer exist](https://worldmaps.site/former-countries) (2,401) · [Famous battles](https://worldmaps.site/battles) (3,849) · [Wonders and monuments](https://worldmaps.site/world-heritage) (1,624) · [Pyramids](https://worldmaps.site/pyramids) (158)

*Entertainment:* [Anime settings](https://worldmaps.site/anime) (189) · [Theme parks](https://worldmaps.site/theme-parks) (1,509) · [Roller coasters](https://worldmaps.site/roller-coasters) (1,158) · [Music genres](https://worldmaps.site/music-genres) (1,326) · [Board games](https://worldmaps.site/board-games) (82) · [Radio stations](https://worldmaps.site/radio) (5,000)

*Sports:* [Football clubs](https://worldmaps.site/football-clubs) (1,559) · [Marathons](https://worldmaps.site/marathons) (193) · [Ski resorts](https://worldmaps.site/ski-resorts) (1,324) · [Chess grandmasters](https://worldmaps.site/chess-grandmasters) (1,963)

*Money and things:* [Gold, diamond and lithium mines](https://worldmaps.site/mines) (69) · [Car brands](https://worldmaps.site/car-brands) (1,238) · [Big Mac prices](https://worldmaps.site/bigmac) (54)

Bubbles are sized by a measured fact where enough entries have one (a crater’s diameter, a grandmaster’s highest Elo, a Big Mac’s price); entries without it are shown at the typical size and the card says so. Otherwise bubbles are sized by how many Wikipedia languages cover the entry, and the card says that too. Sources: Wikidata (CC0); whale sightings from [GBIF.org](https://www.gbif.org/) (CC0 and CC BY 4.0 records); Big Mac prices from [The Economist](https://github.com/TheEconomist/big-mac-data) (CC BY 4.0); radio stations from [Radio Browser](https://www.radio-browser.info/) (public domain).

<table>
<tr>
<td width="50%"><img src="docs/home.png" alt="The home page: a directory of maps in groups, with a search box and the sponsor of the day"></td>
<td width="50%"><img src="docs/phone.png" alt="A map on a phone: title and search on top, the globe in the middle, types along the bottom"></td>
</tr>
<tr>
<td align="center"><sub>The home page: every map in groups, with search</sub></td>
<td align="center"><sub>Built for phones too</sub></td>
</tr>
</table>

## Highlights

- 🌐 **A real 3D globe.** A satellite photo far out, fading into sharp coastlines and borders as you zoom in.
- 🫧 **No overlaps.** Entries that share a place are packed side by side; names appear inside bubbles once they are big enough to read.
- 🔎 **Search and filter.** Find any entry by name (accents ignored), or show only one type. The home page finds maps and types and opens the map already filtered.
- 📇 **Cards with sources.** Every fact links back to Wikipedia and Wikidata. Estimates are always labelled as estimates.
- 📱 **Every screen.** Phones, tablets, laptops and 4K monitors are tested automatically at 12 sizes.
- 🔄 **Fresh every day.** A daily job downloads the data again, tests everything and deploys.
- 🔒 **Locked down.** A strict Content-Security-Policy, no cookies or tracking of its own. The only outside requests are the optional AdSense ad in the sponsor spot.

## How it works

```mermaid
flowchart LR
  W[(Wikidata<br/>CC0)] -->|SPARQL| F[fetch scripts]
  F --> D[data/*.json]
  D -->|validate| B[build.mjs]
  S[src/ app, styles,<br/>map definitions] --> B
  B --> P[self-contained<br/>HTML pages]
  P -->|tests pass| C[Cloud Run<br/>worldmaps.site]
```

1. **Download.** Each map's data comes from Wikidata. The first three maps have their own pipelines; the rest are **short definitions** in [`src/maps/`](src/maps/) read by one shared engine.
2. **Build.** Data, code, styles, map shapes and the Earth photo are packed into one HTML file per map, with a hash-based security policy.
3. **Test and deploy.** Every push runs the data checks and browser tests; only then is the site deployed.

**Adding a map** takes one file. See [src/maps/README.md](src/maps/README.md).

## Optional map features

A kind module (`src/kinds/<map>.js`) can turn these on; the companies, movies and people maps use none of them.

| Kind field | What it does | Where |
| --- | --- | --- |
| `daylight: true` | Shades the night side (with a 6° twilight band) and draws the terminator and a small sun at the subsolar point. The Sun's position comes from the device's clock (solar declination and equation of time, [`src/sun.js`](src/sun.js), well under 1° error) and is recomputed every minute. | GPU: `setSun()` and the `uNight`/`uSun` uniforms in `src/earth-gl.js`. 2D: `drawTerminator()` and `fillNight()` in `src/app.js` (the vector map shown when zoomed in, and the no-WebGL fallback). |
| `satellites: [{name, tle1, tle2}]` | Each satellite now (updated every second), with its ground track one orbit behind and ahead. Clicking it opens a card: latitude, longitude, altitude, speed and the age of its TLE (accuracy drops as the TLE ages). Positions are computed in the page with SGP4 ([satellite.js](https://github.com/shashwatak/satellite-js), MIT). TLEs are embedded at build time (the pages make no network requests): `node scripts/fetch-tle.mjs` downloads the ISS TLE into `data/tle.json`, and the daily update refreshes it. | `updateSatellites()`, `drawSatellites()`, `satHit()` and the satellite card in `src/app.js`. The SGP4 code is bundled (as `map-sgp4`, `src/sgp4.js`) only into pages whose kind has satellites; other pages get `src/sgp4-off.js`. |
| `body: 'moon'` or `'mars'` | Uses that body's texture, and draws no borders, coastlines or country names. Coordinates are planetocentric latitude and east-positive longitude. The page entry in `scripts/pages.mjs` needs the same `body`, so the build picks the texture and leaves out the Earth shapes. | `BODIES` in `scripts/build.mjs`; `IS_EARTH` in `src/app.js`. |

The **Day and night + ISS** map (`live-earth.html`) uses the first two. Its points are 12 capital cities taken from the Billionaires data (Wikidata coordinates; see `liveCapitals()` in `scripts/pages.mjs`). The **Moon** and **Mars** maps have no data yet. They are built as drafts into `drafts/`, which is not deployed, not on the home page and not in the sitemap. For tests only, `#t=2026-06-21T12:00Z` in a link starts the page's clock at that time.

Textures: `npm run textures` (or `node scripts/make-texture.mjs moon`) remakes them from the NASA sources. Each is 4096×2048 and at most about 600 KB.


## Getting started

Requires **Node.js 22+**. The browser tests also need Chrome or Edge (set `CHROME_PATH` if it is not in a standard place).

```bash
npm ci          # install build and test tools
npm run dev     # live preview at http://localhost:5173, reloads on every change
npm test        # data checks, build and every browser test
```

<details>
<summary><b>All commands</b></summary>

| Command | What it does |
| --- | --- |
| `npm run build` | Builds the home page and every map |
| `npm run validate` | Checks every dataset |
| `npm run update` | Downloads, processes and rebuilds everything ([daily updates](#daily-updates)) |
| `node scripts/fetch-simple.mjs <map>` | Downloads one map defined in `src/maps/` (or `all`) |
| `npm run fetch` · `finance` · `process` | Companies: download, financials, process |
| `npm run fetch:movies` · `fetch:movie-places` · `process:movies` | Movies: download, places, process |
| `npm run fetch:people` · `process:people` | Billionaires: download, process |
| `npm run texture` | Regenerates `assets/earth.webp` |
| `npm run test:e2e` | Companies map: globe, overlaps, sizes, names, filters, search, sponsor, speed |
| `npm run test:maps` | Every other map and the home page: the same checks plus their own data rules |
| `npm run test:screens` | 12 screen sizes for every page (`WIDE_FONT=1` with a wide font) |

</details>

## Data and accuracy

**Real data only.** An entry without a recorded value, place or type is left out, and unknown facts show as "Unknown". The only estimates are on the Companies and Movies maps, and they are labelled on every card.

| Source | Used for | Licence |
| --- | --- | --- |
| [Wikidata](https://www.wikidata.org/) | Every map's entries, places and values | CC0 |
| `src/companies.src.js` | 225 hand-checked well-known companies | — |
| [Natural Earth](https://www.naturalearthdata.com/) via world-atlas | Land, borders, coastlines | Public domain |
| [NASA Blue Marble](https://visibleearth.nasa.gov/collection/1484/blue-marble) | Earth photo | Public domain |

<details>
<summary><b>How each map is put together</b></summary>

**Companies.** Placed at their headquarters; the country comes from the border it lies in. Value: market capitalisation, else total equity, else an estimate from revenue, employees or the typical value for the industry (the card says which).

**Movies.** Placed where the story is set, else where it was filmed, else at the film centre of its country (Los Angeles, Mumbai, Paris…). Only real places count, never a country or a fictional place. Size: box office, else budget for upcoming films, else an estimate from Wikipedia coverage. Films with 8 or more Wikipedia languages, plus every upcoming film.

**Billionaires.** Living people with a reported net worth of US$1 billion or more. Placed at their city of residence, else birthplace, else their country's capital: never more precisely than the town or city (a neighbourhood or district such as Bel Air or Manhattan becomes Los Angeles or New York City). Nothing estimated.

**Rankings use recent figures only.** On the text list pages, a net worth or company value is ranked only if it is from the last 18 months; older figures stay on the map, marked "out of date, not ranked".

**Borders.** A lake or mountain in more than one country is listed under each of them (Lake Superior: Canada and the United States).

**Text pages** (`site/`, from [`scripts/seo.mjs`](scripts/seo.mjs)): a list page per map with key facts, questions and answers (including per-person figures from Wikidata populations, `data/countries.json`), the source and the update date; type and country pages only when they rank 10 or more entries; and [/method](https://worldmaps.site/method), how the maps are made.

**Maps from definitions** (YouTubers, Nobel laureates, museums, castles, skyscrapers, stadiums, statues, universities, observatories, mountains, lakes):
- **Places must exist.** Proposed, under-construction, on-hold and demolished places are dropped, and so are places described as planned.
- **Latest figure.** When a value was recorded several times, the preferred one wins, then the most recent.
- **When the asked-for figure is rarely recorded** (how famous a castle is), size is the number of Wikipedia languages with an article, and the card says so.
- **People** are placed at their birthplace, or their country's capital when none is recorded; the card says which.

</details>

<details>
<summary><b>Daily updates</b></summary>

A GitHub Actions workflow ([`update.yml`](.github/workflows/update.yml)) runs every day at 04:17 UTC, and can be started by hand.

1. **Download** every map again from Wikidata.
2. **Guard.** A map keeps yesterday's data if its download fails or it suddenly loses more than 5% of its entries (usually a Wikidata outage, not real change).
3. **Rebuild** and run **every test**.
4. **Commit** only if everything passes. The push deploys the site.

```bash
npm run update                 # every map
node scripts/update.mjs lakes  # one map
```

</details>

## Deployment

**https://worldmaps.site** is served by nginx on **Google Cloud Run**, and **every push to `main` deploys**, daily data commits included. A Cloud Build trigger runs [`cloudbuild.yaml`](cloudbuild.yaml): tests, then an unprivileged nginx image with pre-compressed pages, then Cloud Run (scales to zero when idle). If any test fails, the live site keeps the last good version.

Addresses: `/` is the home page and each map is `/<name>` (`/companies`, `/lakes`…). Old `.html` addresses redirect there.

<details>
<summary><b>Setup and manual deploys</b></summary>

- **Deploy by hand:** `gcloud builds submit --config cloudbuild.yaml`
- **One-time setup:** `PROJECT_ID=your-project ./deploy/setup-gcp.sh` creates the image repository, a runtime service account with no permissions, and the trigger.
- **Custom domain:** verify it (`gcloud domains verify worldmaps.site`), map it (`gcloud beta run domain-mappings create --service worldmaps --domain worldmaps.site --region us-central1`), then add the DNS records it prints. Google issues the HTTPS certificate.

</details>

## Security

- **Strict Content-Security-Policy.** Scripts and styles run only if they match the hash of the built code; all network requests are blocked (unless the AdSense ad is turned on; see below).
- **Inert data.** Data and map shapes are JSON blocks, not script, with `<` escaped so downloaded text cannot break out.
- **Safe text and links.** Text is always inserted as text, never HTML. Links must be https (or `mailto:` for Contact us) and open with `noopener noreferrer`. Wikipedia links are rebuilt from article names.
- **Checked updates.** Every data update is validated and tested before it is committed; the workflow only reads from Wikidata.
- **Locked-down hosting.** Cloud Run runs as a service account with no permissions; nginx serves only the site's pages with `nosniff`, `SAMEORIGIN` framing and a strict referrer policy.

## Performance

- **GPU drawing.** The Earth and every bubble (37,000 on the Movies map) are drawn on the GPU in one pass, only when something changes.
- **Layout once.** Bubble positions are worked out once on load with a spatial grid.
- **Compact data.** Repeated values are dictionary-encoded and map outlines delta-encoded; pages are served pre-compressed.
- **Measured in the tests:** the largest map is ready in about 1.5 s and frames take under 12 ms.

## Sponsor and support

Every page has one **Sponsor of the day** spot, always labelled *Sponsored*. Bookings go in [`src/sponsors.json`](src/sponsors.json):

```json
{
  "contact": { "url": "mailto:ads@your-domain.example?subject=Sponsor%20World%20Maps" },
  "support": { "text": "Buy me a coffee", "url": "https://buymeacoffee.com/your-page" },
  "schedule": [
    { "date": "2027-01-15", "name": "Example Corp", "tagline": "Up to 140 characters", "website": "https://example.com" }
  ]
}
```

An entry shows on every page that day; add `"map": "lakes"` (or `home`, `companies`…) to limit it to one. With no booking, the spot shows **Contact us**. Only `https` and `mailto:` links are accepted, and sponsor links use `rel="sponsored"`.

### Visitor counts (Cloudflare Web Analytics)

Set the token from Cloudflare (Analytics & Logs → Web Analytics → Add a site) in [`src/analytics.json`](src/analytics.json):

```json
{ "cloudflareToken": "0123456789abcdef0123456789abcdef" }
```

Empty, nothing loads. With a token, every page counts its visit with Cloudflare's beacon, which sets no cookies. It loads after the page has finished loading, and only on worldmaps.site itself, so tests and local previews never count. The CSP then allows exactly `static.cloudflareinsights.com` (the script) and `cloudflareinsights.com` (the report). See the counts in the Cloudflare dashboard under Web Analytics.

### Google AdSense

On days with no booked sponsor, the spot can show one small Google AdSense ad (about 300×100, 50 px high on phones), labelled **Advertisement**, with **Advertise here** beside it. Set it in `src/sponsors.json`:

```json
"adsense": { "client": "ca-pub-1234567890123456", "slot": "1234567890" }
```

- **Both empty:** no ads, and no request ever goes to Google.
- **`client` only:** the pages carry the `google-adsense-account` tag and the site serves `/ads.txt`, so AdSense can review the site. No ad is shown yet.
- **`client` and `slot`** (a Display ad unit): the ad shows. Its script loads only after the page has loaded and the globe has drawn. If it is blocked or no ad fills, the spot shows its usual text again. Only then does the CSP allow Google's ad servers (`'strict-dynamic'` from the page's hashed script, ad frames and images over https).
- Turn on Google's consent message (AdSense → Privacy & messaging) before adding the slot: visitors in the EEA, the UK and Switzerland must be asked first. The privacy page is `/privacy`.

If you enjoy the maps, you can [buy me a coffee ☕](https://buymeacoffee.com/happytyagi1).

<details>
<summary><b>Project structure</b></summary>

```
src/
  app.js, earth-gl.js        the globe: layout, drawing, search, filters, cards (WebGL)
  kinds/                     what differs per map; simple.js serves every map in src/maps/
  maps/                      one short definition per map (see src/maps/README.md)
  index.template.html        map page          styles.css    map styles
  home.template.html         home page         home.css      home styles     home.js  home search
  sponsor-spot.js            sponsor of the day and the coffee link, on every page
  sponsors.json              sponsor bookings
scripts/
  pages.mjs                  every page: data, fields, checks, wording, home page groups
  simple-maps.mjs            the list of maps in src/maps/
  fetch-simple.mjs           downloads any map in src/maps/ from Wikidata
  fetch-*.mjs, process-*.mjs, finance.mjs, movie-places.mjs   companies, movies, billionaires
  build.mjs, dev.mjs         build and live preview
  update.mjs, validate.mjs   daily update and data checks
data/                        the datasets embedded in the pages
tests/                       headless browser tests
deploy/, Dockerfile, cloudbuild.yaml   Cloud Run hosting
.github/workflows/           CI and the daily update
```

</details>

## Credits

Data from [Wikidata](https://www.wikidata.org/) (CC0). Earth imagery: NASA Visible Earth, Blue Marble. Moon: NASA LRO LROC WAC (NASA SVS CGI Moon Kit). Mars: Viking MDIM 2.1 colour mosaic (NASA/JPL/USGS). ISS orbit: CelesTrak. Borders: Natural Earth. Built with [d3](https://d3js.org/) modules and topojson-client (ISC), and [satellite.js](https://github.com/shashwatak/satellite-js) (MIT).

Facts may be out of date or approximate: every card links to its source, so check before relying on them.
