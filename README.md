# World Maps

**Interactive 3D Earth maps of the world's companies, films and fortunes, built from open data.**

[![CI](https://github.com/Happytyagi1/companies-map/actions/workflows/ci.yml/badge.svg)](https://github.com/Happytyagi1/companies-map/actions/workflows/ci.yml)
[![Daily data update](https://github.com/Happytyagi1/companies-map/actions/workflows/update.yml/badge.svg)](https://github.com/Happytyagi1/companies-map/actions/workflows/update.yml)
![Data: Wikidata CC0](https://img.shields.io/badge/data-Wikidata%20CC0-0b7?style=flat)

**Live:** [worldmaps.site](https://worldmaps.site) · [Companies](https://worldmaps.site/companies) · [Movies](https://worldmaps.site/movies) · [Billionaires](https://worldmaps.site/people)

| Map | What is on it | Bubble size |
| --- | --- | --- |
| **Companies** · [`companies.html`](companies.html) | 17,000+ companies in 159 countries, at their headquarters, coloured by industry | Market value, else net worth, else a labelled estimate |
| **Movies** · [`movies.html`](movies.html) | 37,000+ films, released and upcoming, where the story is set or where they were filmed, coloured by genre | Box office, else budget (upcoming), else a labelled estimate |
| **Billionaires** · [`people.html`](people.html) | 770+ living billionaires (reported net worth of US$1 billion or more), coloured by source of wealth | Reported net worth (never estimated) |

The home page ([`index.html`](index.html)) is a directory: a card per map with a preview globe and its count, a search box that finds a map or a type (opening that map showing only that type) or opens a map searching for a name, the sponsor of the day at the top right and "Buy me a coffee" at the bottom left. Links into a map: `companies.html#type=tech` (or `tech,finance`) and `people.html#q=Elon%20Musk`.

---

## Contents

- [Features](#features)
- [The three maps](#the-three-maps)
- [Data and accuracy](#data-and-accuracy)
- [Optional map features](#optional-map-features)
- [Daily updates](#daily-updates)
- [Getting started](#getting-started)
- [Testing](#testing)
- [Deployment](#deployment)
- [Project structure](#project-structure)
- [Performance](#performance)
- [Security](#security)
- [Sponsored spot and support link](#sponsored-spot-and-support-link)
- [Credits](#credits)

## Features

- **A 3D globe** in the style of [internet-map.net](https://internet-map.net/). A satellite photo far out, fading into a sharp vector map of coastlines and borders as you zoom in.
- **One glowing bubble per entry**, sized by value. The biggest stand out: the largest companies are about 70 times as wide as the smallest. Names appear inside the bubbles once they are big enough to read.
- **No overlaps.** Entries that share a place are packed side by side, and the rest move to the nearest free spot. A company bubble sits on average about 20 km from its real address.
- **Filter by type** (industry, genre, source of wealth) and, for films, by **released / upcoming**. Every filter shows its count.
- **Search** by name, with accents ignored. Pick a result to fly to it and open its card.
- **Cards** with the facts and their sources, and links to Wikipedia and Wikidata. Estimates are always labelled as estimates.
- **Zoom bar**, plus drag to rotate and scroll, pinch or double-click to zoom. Keyboard accessible.
- **Works on every screen.** Phones in portrait and landscape, tablets, laptops and 4K monitors are all tested automatically. On phones, the types scroll along the bottom and cards open as a bottom sheet.

## The three maps

### Companies

- **Place:** the headquarters city or site from Wikidata. The country comes from the border polygon that contains it.
- **Type:** mapped from Wikidata industry labels (`scripts/sectors.mjs`). Companies without an industry are kept only if Wikidata types them as a business (company, bank, manufacturer…), and are shown as "Other" unless their description says more.
- **Value**, in this order:
  1. Market value (market capitalisation).
  2. Else net worth (total equity).
  3. Else an **estimate**, with its basis shown on the card:
     - from revenue, using the typical value-to-revenue ratio for companies of its type;
     - else from employees;
     - else the typical value for its type.

  Today 287 companies have a market value, 1,006 a net worth, and the rest are estimated.
- **225 hand-checked companies** (`src/companies.src.js`) override their Wikidata entries.

### Movies

- **Place:** where the story is set (Wikidata *narrative location*), else where it was filmed (*filming location*), else the film centre of its country of origin (Los Angeles, Mumbai, Paris, Tokyo…).
  - Only real places with coordinates count, never a whole country, continent or sea. Fictional places are skipped.
  - When there are several places, the best-known is used, and the card lists up to three.
  - Today 14,854 films are placed by setting and 3,348 by filming location.
- **Genre:** each film's main genre, worked out from its Wikidata genres (rules in `scripts/process-movies.mjs`).
- **Size:** box office in US$. Upcoming films use their budget. Other films without a box office get an **estimate**: the median box office of films with about as much Wikipedia coverage. Their card says "Size (estimate)".
- **Selection:** films with 8 or more Wikipedia language editions, plus every upcoming film.

### Billionaires

- Only **living people with a reported net worth of US$1 billion or more** on Wikidata. **Nothing is estimated.** Figures show their year and may be out of date.
- **Place, city level only:** the city of residence, else the place of birth, else the capital of their country. The card says which.
- **Source of wealth:** from occupation, else from the industries of companies they founded, lead or own, else from their description.

## Data and accuracy

| Source | Used for | Licence |
| --- | --- | --- |
| [Wikidata](https://www.wikidata.org/) | Companies, films, people, places, values | CC0 |
| `src/companies.src.js` | Hand-checked well-known companies | — |
| [Natural Earth](https://www.naturalearthdata.com/) via world-atlas | Land, borders, coastlines | Public domain |
| [NASA Blue Marble](https://visibleearth.nasa.gov/collection/1484/blue-marble) | Earth photo | Public domain |
| [CelesTrak](https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=tle) | ISS orbit (two-line elements, `data/tle.json`) | Public data (US Space Force / CelesTrak) |
| [NASA SVS CGI Moon Kit](https://svs.gsfc.nasa.gov/4720) (LRO LROC WAC mosaic, NASA/GSFC/Arizona State University) | Moon photo (`assets/moon.webp`) | NASA imagery, public domain |
| [Viking MDIM 2.1 colour mosaic](https://commons.wikimedia.org/wiki/File:Mars_Viking_MDIM21_ClrMosaic_1km.jpg) (NASA/JPL/USGS, [USGS product](https://astrogeology.usgs.gov/search/map/mars_viking_colorized_global_mosaic_232m)) | Mars photo (`assets/mars.webp`) | Public domain |
| [satellite.js](https://github.com/shashwatak/satellite-js) | SGP4 orbit propagation in the page | MIT |

- **Real data only.** Unknown facts are shown as "Unknown", never invented.
- **Approximate figures.** They show the year they refer to. Amounts in other currencies are converted to US$ at approximate 2024 exchange rates.
- **What values are for.** Values are rough and from different years: they size the bubbles; they are not financial data.
- **Checking facts.** Every card links to its Wikidata entry, so any fact can be checked or corrected at the source.

## Optional map features

A kind module (`src/kinds/<map>.js`) can turn these on; the companies, movies and people maps use none of them.

| Kind field | What it does | Where |
| --- | --- | --- |
| `daylight: true` | Shades the night side (with a 6° twilight band) and draws the terminator and a small sun at the subsolar point. The Sun's position comes from the device's clock (solar declination and equation of time, [`src/sun.js`](src/sun.js), well under 1° error) and is recomputed every minute. | GPU: `setSun()` and the `uNight`/`uSun` uniforms in `src/earth-gl.js`. 2D: `drawTerminator()` and `fillNight()` in `src/app.js` (the vector map shown when zoomed in, and the no-WebGL fallback). |
| `satellites: [{name, tle1, tle2}]` | Each satellite now (updated every second), with its ground track one orbit behind and ahead. Clicking it opens a card: latitude, longitude, altitude, speed and the age of its TLE (accuracy drops as the TLE ages). Positions are computed in the page with SGP4 ([satellite.js](https://github.com/shashwatak/satellite-js), MIT). TLEs are embedded at build time (the pages make no network requests): `node scripts/fetch-tle.mjs` downloads the ISS TLE into `data/tle.json`, and the daily update refreshes it. | `updateSatellites()`, `drawSatellites()`, `satHit()` and the satellite card in `src/app.js`. The SGP4 code is bundled (as `map-sgp4`, `src/sgp4.js`) only into pages whose kind has satellites; other pages get `src/sgp4-off.js`. |
| `body: 'moon'` or `'mars'` | Uses that body's texture, and draws no borders, coastlines or country names. Coordinates are planetocentric latitude and east-positive longitude. The page entry in `scripts/pages.mjs` needs the same `body`, so the build picks the texture and leaves out the Earth shapes. | `BODIES` in `scripts/build.mjs`; `IS_EARTH` in `src/app.js`. |

The **Day and night + ISS** map (`live-earth.html`) uses the first two. Its points are 12 capital cities taken from the Billionaires data (Wikidata coordinates; see `liveCapitals()` in `scripts/pages.mjs`). The **Moon** and **Mars** maps have no data yet. They are built as drafts into `drafts/`, which is not deployed, not on the home page and not in the sitemap. For tests only, `#t=2026-06-21T12:00Z` in a link starts the page's clock at that time.

Textures: `npm run textures` (or `node scripts/make-texture.mjs moon`) remakes them from the NASA sources. Each is 4096×2048 and at most about 600 KB.

## Daily updates

A scheduled GitHub Actions workflow ([`update.yml`](.github/workflows/update.yml)) runs every day at 04:17 UTC. It can also be started by hand from the Actions tab.

1. **Download** all three maps again from Wikidata. This picks up new companies, newly announced films and new net worth entries. Films from the last year and upcoming films are refreshed too, so their release dates and box office stay current.
2. **Guard.** A map keeps yesterday's data if its download fails, or if it suddenly has more than 5% fewer entries. That usually means a Wikidata outage, not real change.
3. **Rebuild** the pages and run **every test**.
4. **Commit** only if everything passes. The push deploys the live site (see [Deployment](#deployment)).

Downloads are cached between runs, so only new and recent films are fetched again. To run the same update locally:

```bash
npm run update                   # all three maps
node scripts/update.mjs movies   # one map
```

## Getting started

Requires **Node.js 22+**. The browser tests also need Chrome or Edge; set `CHROME_PATH` if it is not in a standard location.

```bash
npm ci          # install build and test tools
npm run dev     # live preview at http://localhost:5173
```

The preview rebuilds on every change to `src/`, `assets/`, `data/*.json` or the build scripts, and open tabs reload by themselves.
- If a build fails, the error shows in the terminal and on the page, and the last good version stays up.
- The server listens on this computer only and serves nothing but the four pages.
- Use `PORT=8080 npm run dev` for another port.

| Command | What it does |
| --- | --- |
| `npm run build` | Writes `index.html`, `companies.html`, `movies.html` and `people.html` |
| `npm run validate` | Checks the hand-checked companies and all three datasets |
| `npm run update` | Downloads, processes and rebuilds everything (see [Daily updates](#daily-updates)) |
| `npm run fetch` · `finance` · `process` | Companies: download, financials, process |
| `npm run fetch:movies` · `fetch:movie-places` · `process:movies` | Movies: download, settings and filming places, process |
| `npm run fetch:people` · `process:people` | Billionaires: download, process |
| `npm run texture` | Regenerates `assets/earth.webp` (needs `.cache/bluemarble.jpg`) |

## Testing

```bash
npm test               # everything below, after validate and build
npm run test:e2e       # companies map: globe, overlaps, sizes, names, filters, search, sponsor, frame times
npm run test:maps      # movies, billionaires and home page: the same checks plus their own data rules
npm run test:screens   # 12 screen sizes × 3 maps (WIDE_FONT=1: with a wide font): no sideways scroll,
                       # nothing off screen or overlapping, cards fit, touch targets at least 24 px
npm run test:live      # day and night, the ISS and the Moon page (desktop and phone)
npm run test:dev       # a running dev server serves the right pages
```

The tests run in headless Chrome against the built files. They also check:
- the Content-Security-Policy holds, and no network request is made;
- no runtime errors occur;
- every link is safe;
- the page is ready in under 15 s and frames draw within budget.

They run on every push (CI), before every deploy (Cloud Build), and before every daily data commit.

## Deployment

The live site, **https://worldmaps.site**, is served by nginx on **Google Cloud Run**. **Every push to `main` deploys**, including the daily data commits. A Cloud Build trigger runs [`cloudbuild.yaml`](cloudbuild.yaml):

1. **Test:** validate the data, check that a fresh build matches the committed pages, and run the browser tests. If anything fails, the live site keeps the last good version.
2. **Image:** the four pages, pre-compressed, in an unprivileged nginx container ([`Dockerfile`](Dockerfile), [`deploy/nginx.conf`](deploy/nginx.conf)).
3. **Deploy** to the Cloud Run service `worldmaps` (us-central1). It scales to zero when idle.

**Addresses:** the home page is `/`, and the maps are `/companies`, `/movies` and `/people`. Old `.html` addresses redirect there, and unknown addresses go to the home page.

- **Deploy by hand:** `gcloud builds submit --config cloudbuild.yaml`
- **One-time setup** (already done): `PROJECT_ID=your-project ./deploy/setup-gcp.sh` creates the image repository, a runtime service account with no permissions, and the trigger.
- **Custom domain:**
  1. Verify it: `gcloud domains verify worldmaps.site`.
  2. Map it: `gcloud beta run domain-mappings create --service worldmaps --domain worldmaps.site --region us-central1`.
  3. Add the DNS records it prints. Google issues the HTTPS certificate automatically.

## Project structure

```
src/
  app.js, earth-gl.js        shared map code and the WebGL renderer (Earth + bubbles)
  sun.js, sgp4.js            subsolar point; SGP4 from satellite.js (only on maps with satellites)
  kinds/                     what differs per map: types, colours, bubble size, card, wording
  index.template.html        map page template        styles.css   map styles
  home.template.html         home page                home.css     home styles
  home.js                    home page script         sponsor-spot.js  sponsor spot + coffee link (all pages)
  companies.src.js           hand-checked companies   sponsors.json  sponsor schedule
scripts/
  pages.mjs                  the three maps: data, fields, checks, page text
  build.mjs, dev.mjs         build and live preview
  update.mjs                 daily update of all three datasets
  fetch-*.mjs, movie-places.mjs, process-*.mjs, finance.mjs   data pipeline
  validate.mjs               data checks
data/                        processed datasets embedded in the pages
assets/earth.webp            Earth texture (4096×2048); moon.webp, mars.webp for other bodies
tests/                       headless browser tests
deploy/, Dockerfile, cloudbuild.yaml   Cloud Run hosting
.github/workflows/           CI and the daily update
```

## Performance

- **GPU drawing.** The Earth and all 37,000 film bubbles are drawn on the GPU in one pass, and frames are drawn only when something changes. Filters just switch bubbles on or off.
- **2D canvas.** Only very large bubbles and the names use it. Country names skip spots covered by named bubbles.
- **Layout once.** The bubble layout is computed once, when the page loads, using a spatial grid.
- **Compact data.** Repeated values are dictionary-encoded and map outlines are delta-encoded. Only borders that can be on screen are drawn.
- **Measured:** the largest map (37,000 films) is ready in about 1 s, and frames take under 10 ms in the browser tests.

## Security

- **Strict Content-Security-Policy.** Scripts and styles run only if they match the hash of the built code. Images are limited to the embedded texture, and all network requests are blocked (unless the AdSense ad is turned on; see below).
- **Inert data.** Data, sponsors and map shapes are JSON blocks, not script. `<` is escaped, so downloaded text cannot end the block.
- **Safe text and links.** All text is inserted as text, never as HTML. Links must be https (or a `mailto:` address for "Contact us") and open with `noopener noreferrer`.
- **Wikipedia links** are stored as article names and rebuilt as `https://en.wikipedia.org/wiki/…`. The build rejects anything else.
- **Checked daily updates.** Every update is validated and tested before it is committed, and the workflow only reads from Wikidata.
- **Locked-down hosting.** Cloud Run runs as a service account with no permissions. nginx serves only the four pages, with `nosniff`, `SAMEORIGIN` framing and a strict referrer policy.
- **Dependencies** are checked with `npm audit` in CI.

## Sponsored spot and support link

Every page, the home page included, has one general **Sponsor of the day** banner, always labelled **Sponsored**. Edit [`src/sponsors.json`](src/sponsors.json) and run `npm run build`:

```json
{
  "contact": { "url": "mailto:ads@your-domain.example?subject=Sponsor%20World%20Maps" },
  "support": { "text": "Buy me a coffee", "url": "https://buymeacoffee.com/your-page" },
  "schedule": [
    { "date": "2027-01-15", "name": "Example Corp",
      "tagline": "Up to 140 characters", "website": "https://example.com", "companyId": "Q12345" }
  ]
}
```

- **`date`** is the visitor's local date. An entry shows on **every page**; add **`map`** (`home`, `companies`, `movies` or `people`) to limit it to one.
- **Show on map.** On a map where the name or `companyId` matches an entry, the banner gets a **Show on map** button.
- **No sponsor that day.** The banner offers **Contact us** (`contact.url`).
- **Links.** Only `https` and `mailto:` links are accepted. Sponsor links use `rel="sponsored"`.
- **`support`** is the small button at the bottom left. It is shown dimmed until its URL is set.

### Google AdSense

On days with no booked sponsor, the spot can show one small Google AdSense ad (about 300×100, 50 px high on phones), labelled **Advertisement**, with **Advertise here** beside it. Set it in `src/sponsors.json`:

```json
"adsense": { "client": "ca-pub-1234567890123456", "slot": "1234567890" }
```

- **Both empty:** no ads, and no request ever goes to Google.
- **`client` only:** the pages carry the `google-adsense-account` tag and the site serves `/ads.txt`, so AdSense can review the site. No ad is shown yet.
- **`client` and `slot`** (a Display ad unit): the ad shows. Its script loads only after the page has loaded and the globe has drawn. If it is blocked or no ad fills, the spot shows its usual text again. Only then does the CSP allow Google's ad servers (`'strict-dynamic'` from the page's hashed script, ad frames and images over https).
- Turn on Google's consent message (AdSense → Privacy & messaging) before adding the slot: visitors in the EEA, the UK and Switzerland must be asked first. The privacy page is `/privacy`.

## Credits

Data from [Wikidata](https://www.wikidata.org/) (CC0). Earth imagery: NASA Visible Earth, Blue Marble. Moon: NASA LRO LROC WAC (NASA SVS CGI Moon Kit). Mars: Viking MDIM 2.1 colour mosaic (NASA/JPL/USGS). ISS orbit: CelesTrak. Borders: Natural Earth. Built with [d3](https://d3js.org/) modules and topojson-client (ISC), and [satellite.js](https://github.com/shashwatak/satellite-js) (MIT).
Facts may be out of date or approximate; check them before relying on them.
