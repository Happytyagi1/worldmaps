# World Maps: companies, movies and net worth

Three interactive 3D Earth maps built from the same code, in the style of internet-map.net. Each page links to the other two.

| Page | What is on it | Bubble size |
| --- | --- | --- |
| [`index.html`](index.html) | 11,000+ companies at their headquarters, coloured by industry | Market value, else net worth, else an estimate |
| [`movies.html`](movies.html) | 20,000+ films, released and upcoming, placed where the story is set or where they were filmed, coloured by genre | Box office, else budget (upcoming), else an estimate |
| [`people.html`](people.html) | 1,100+ living people with a reported net worth of US$10 million or more, coloured by source of wealth | Reported net worth (never estimated) |

**Open any of the pages in a modern browser.** Each is one self-contained file: no server, no internet connection and no external requests.

## What it does

It's designed after [internet-map.net](https://internet-map.net/), but on a 3D Earth:

- **One glowing bubble per company** at its headquarters, coloured by type and sized by value (bigger company, bigger bubble: the largest companies are drawn about 70 times as wide as the smallest). Value is the market value if known, else net worth (total equity), else an estimate.
- Each bubble has a fixed real-world size. From far away it is a small dot; zoom in and it grows, with the **company name written inside** once it is big enough.
- **Bubbles never overlap.** Companies that share one address are packed side by side around it, and the others are moved to the nearest free spot. On average a bubble sits about 20 km from its real address, at most about 115 km in the most crowded cities.
- **Left:** title, a **Find** box (search by name, accents ignored), and the **company type filter**. Click one type to show only it, click more to add them, and click "All types" to reset. Each type shows its company count.
- **Zoom bar** (bottom right): + and −, or drag the handle; it also works with the arrow keys. It moves beside the card when a card is open.
- **Right:** the **company of the day** (on the other maps: movie of the day, featured today; sponsored, always visible). Clicking a bubble opens the **company card** just below it, with industry, employees, value (marked "estimate" when it is one), revenue, founded, listing, parent or subsidiaries, website, and source.
- Drag to rotate; scroll, pinch or double-click to zoom. The globe turns slowly until you touch it.
- On phones, the types scroll along the bottom and the card opens as a bottom sheet.

## Movies map

- **Where a film is:** where its story is set (Wikidata "narrative location", such as New York City or Paris; fictional places have no coordinates and are skipped), else where it was filmed (filming location), else at the film centre of its country of origin (Los Angeles for the United States, Mumbai for India, Paris for France, Tokyo for Japan, …; other countries use their capital). For co-productions, the country with the largest film industry in the data. Only real places with coordinates count, never a whole country. If a film has several, the best-known (most Wikipedia editions) is used; the card lists up to three. Films that share a place are packed side by side.
- **Released / Upcoming:** two buttons above the genre list. Upcoming films have a release date after the data was downloaded.
- **Genre:** each film's main genre, worked out from its Wikidata genres (rules in `scripts/process-movies.mjs`). Films recorded as animated or anime films are always "Animation & family".
- **Size:** box office (US$, approximate 2024 exchange rates). Without one, an upcoming film uses its budget; otherwise the size is an **estimate**: the median box office of films covered by about as many Wikipedia languages. The card says "Size (estimate)" for those.
- Selection: films with 12 or more Wikipedia language editions, plus every upcoming film. Data: Wikidata (CC0).

## Net worth map

- Only **living people with a net worth on Wikidata**, of US$10 million or more. **Nothing is estimated**: someone without a reported figure is not on the map. Figures often come from published rich lists, show their year, and may be out of date.
- **Where a person is, city level only:** their city of residence if Wikidata has one (never a building or estate), else their place of birth, else the capital of their country. The card says which.
- **Source of wealth:** from their occupation (athletes, entertainers, royals and politicians unless also in business), else the industry of companies they founded, lead or own, else their description.

## Sponsored spot and coffee link

The banner shows one company per day. Edit `src/sponsors.json` and run `npm run build`. You can also edit the `<script type="application/json" id="sponsors">` block in `index.html` directly.

```json
{
  "contact": { "url": "mailto:ads@your-domain.example" },
  "schedule": [
    { "date": "2027-01-15", "name": "Example Corp", "tagline": "Short line, up to 140 characters", "website": "https://example.com", "companyId": "Q12345" }
  ]
}
```

- `date` uses the visitor's local date (YYYY-MM-DD).
- If `name` or `companyId` matches a company on the map, the banner gets a **Show on map** button, and the dot gets a gold ring.
- The banner is always labelled **Sponsored**, and its links use `rel="sponsored"`. Only `https` links are accepted.
- `support` is the small **Buy me a coffee** button at the bottom left: set `support.url` to your Buy Me a Coffee, Ko-fi or PayPal page (https only) and, if you like, `support.text`. Until then it is shown dimmed.
- On days with no sponsor, the banner shows `contact.text`, and a **Contact us** button that opens `contact.url`: a `mailto:` address or an `https://` page. Until it is set, the button is shown greyed out.
- The banner cannot be closed by visitors.

## Data

| Source | Used for | Licence |
| --- | --- | --- |
| [Wikidata](https://www.wikidata.org/) | Companies with an employee count, an industry and headquarters coordinates; market value (P2226), total equity (P2137) and revenue (P2139) | CC0 |
| `src/companies.src.js` | 226 hand-checked well-known companies; these override Wikidata | — |
| [Natural Earth](https://www.naturalearthdata.com/) via world-atlas | Land, borders and coastlines (the sharp map shown when zoomed in, where the photo would be blurry); the HQ country is taken from the polygon that contains the point | Public domain |
| [NASA Blue Marble](https://visibleearth.nasa.gov/collection/1484/blue-marble) (via Wikimedia Commons) | Earth photo, seen from far away; it fades into the vector map from zoom 4 to 9 | Public domain |

- Each company's type is mapped from its Wikidata industry labels by `scripts/sectors.mjs`. Companies that fit no type are shown as "Other".
- Employee counts are **approximate** and show the year they refer to. Wikidata figures can be out of date. If no count is known, the card says "Unknown".
- **Values (bubble size).** Each company gets one US$ value, in this order:
  1. its **market value** (market capitalisation) from Wikidata;
  2. else its **net worth** (total equity);
  3. else an **estimate**, shown in the card as "Value (estimate)" with its basis. The estimate is revenue × the median market-value-to-revenue ratio of companies of the same type (from those with a reported value); else employees × the median value per employee; else the median value of its type.
  Amounts in other currencies are converted at approximate 2024 exchange rates. Reported values that are implausible next to revenue or headcount (often Wikidata entry errors) are dropped and estimated instead. The values are rough and of different years: they size the bubbles; they are not financial data. About 300 companies have a market value and about 1,000 a net worth; the rest are estimated.
- Coordinates are those of the headquarters city or site from Wikidata. Each company panel links to its Wikidata entry.
- The data sits in one JSON block in `index.html` (`id="company-data"`), as a list of field names followed by one row per company.

Refreshing the data:

```bash
npm run fetch     # Wikidata → data/wikidata-raw.json (takes several minutes; not committed)
npm run finance   # Wikidata market value, equity, revenue → data/finance-raw.json (committed)
npm run process   # → data/companies.json (filters, maps types, merges the hand-checked list)
npm run fetch:movies && npm run process:movies   # → data/movies.json (about 25 minutes the first time; reruns fetch only new films)
npm run fetch:movie-places && npm run process:movies   # refresh where films are set and filmed (about 10 minutes)
npm run fetch:people && npm run process:people   # → data/people.json (a few minutes)
npm run build     # → index.html
npm run texture   # only to regenerate assets/earth.webp (needs .cache/bluemarble.jpg; see the script)
```

## Development

**Live preview:** `npm run dev`, then open **http://localhost:5173** (movies: `/movies.html`, net worth: `/people.html`).

- Every change to `src/`, `assets/`, `data/*.json` or the build scripts rebuilds the pages, and open tabs reload by themselves (in about half a second).
- If a build fails, the error shows in the terminal and in a red box on the page. The last good version stays up until you fix it.
- The server listens on this computer only (127.0.0.1) and serves nothing but the three pages. Use `PORT=8080 npm run dev` for another port.
- `npm run test:dev` checks a running dev server.

```bash
npm ci              # install build/test tools
npm run validate    # hand-checked rows (incl. HQ inside its country) + the full dataset
npm run build       # writes index.html, movies.html and people.html
npm run test:e2e    # headless Chrome tests: globe, no overlaps, sizes, names, clicks, filter,
                    # search, sponsor, phone layout, frame-time budget
npm run test:maps   # the same kind of checks for movies.html and people.html
npm test            # all of the above
```

The browser tests need Chrome or Edge. If it isn't in a standard location, set `CHROME_PATH`.

| Path | What it is |
| --- | --- |
| `src/app.js`, `src/earth-gl.js` | Shared application code, and the WebGL renderer for the Earth and the bubbles |
| `src/kinds/` | What differs per map: types and colours, bubble size, card, wording, data notes |
| `scripts/pages.mjs` | The three pages: data file, fields, checks and page text |
| `src/styles.css`, `src/index.template.html` | Styles and page template |
| `src/companies.src.js`, `src/sponsors.json` | Hand-checked companies; sponsor schedule |
| `data/companies.json`, `data/movies.json`, `data/people.json` | Processed datasets embedded in the pages |
| `assets/earth.webp` | Earth texture (4096×2048) |
| `scripts/` | Data fetch and processing, build, validation |
| `tests/e2e.mjs`, `tests/e2e-maps.mjs` | End-to-end browser tests (companies; movies and net worth) |

## Performance

- The Earth and all 11,000+ bubbles are drawn on the GPU in one pass. Filters only switch bubbles on or off.
- Only bubbles too big for a GPU point, and the names, are drawn on a 2D canvas.
- The bubble layout is computed once when the page loads.
- Map outlines are delta-encoded, and only the parts of the borders that can be on screen are drawn.
- Frames are drawn only when something changes.

## Security

- A strict Content-Security-Policy: scripts and styles run only if they match the hash of the built code. `img-src` allows only the embedded texture. Everything else is blocked, including all network requests.
- Company data, sponsors and map shapes are inert JSON, not script, so you can edit them without breaking the policy.
- All text is inserted as text, never as HTML. Links must be http(s) and open with `noopener noreferrer`.
- Wikipedia links are stored as article names and always rebuilt as `https://en.wikipedia.org/wiki/…`; the build rejects names with spaces, `?`, `#` or a leading slash.
- CI validates the data, checks that all three pages are up to date, runs the browser tests, and runs `npm audit`.

## Credits

Data from Wikidata (CC0). Earth imagery: NASA Visible Earth, Blue Marble. Borders: Natural Earth. Built with [d3](https://d3js.org/) modules (ISC) and topojson-client (ISC). Company facts may be out of date or approximate; check them before relying on them.
