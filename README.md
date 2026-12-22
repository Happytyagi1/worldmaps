# World Companies Map

An interactive 3D Earth showing thousands of companies from around the world. Each company is a dot at its headquarters, coloured by industry and sized by number of employees.

**Open [`index.html`](index.html) in any modern browser.** It is one self-contained file: no server, no internet connection and no external requests.

## What it does

- **Globe view:** a satellite image of the Earth (NASA Blue Marble) drawn with WebGL, with country borders and names. Drag to rotate, scroll or pinch to zoom.
  - When zoomed out, nearby companies are grouped into numbered circles. The ring around each circle shows the mix of industries.
  - As you zoom in, the groups split up. Companies in the same city fan out so that each dot can be clicked.
  - Click a dot to see the company's details. Click a group to zoom in, or to list its companies.
- **Type chips** across the top (Tech, Finance, Energy & oil, Health…): click one to show only that type, then click others to add them. The sidebar has the same types with checkboxes and an "only" button, plus filters for size, country and public or private. The live count updates as you go.
- **List view:** every matching company in a fast, sortable table with its own text filter.
- **Groups view:** a bubble chart from type to size group to company, with a breadcrumb to step back.
- **Search** finds companies by name, ignoring accents ("nestle" finds Nestlé).
- **Company of the day:** a small sponsored banner at the top (see below).
- Phone layout: filters open in a drawer and details in a bottom sheet. The keyboard works throughout.

## Company of the day (sponsored banner)

The banner shows one company per day. Edit `src/sponsors.json` and run `npm run build`. You can also edit the `<script type="application/json" id="sponsors">` block in `index.html` directly.

```json
{
  "contact": { "text": "This spot is available: feature your company here for a day.", "url": "https://your-site.example/advertise" },
  "schedule": [
    { "date": "2027-01-15", "name": "Example Corp", "tagline": "Short line, up to 140 characters", "website": "https://example.com", "companyId": "Q12345" }
  ]
}
```

- `date` uses the visitor's local date (YYYY-MM-DD).
- If `name` or `companyId` matches a company on the map, the banner gets a **Show on map** button, and the dot gets a gold ring.
- The banner is always labelled **Sponsored**, and its links use `rel="sponsored"`. Only `https` links are accepted.
- On days with no sponsor, the banner shows `contact.text`, plus a "Get featured" link if `contact.url` is set. Put your own page or form there.
- Visitors can close the banner for the rest of their session.

## Data

| Source | Used for | Licence |
| --- | --- | --- |
| [Wikidata](https://www.wikidata.org/) | Companies with an employee count, an industry and headquarters coordinates | CC0 |
| `src/companies.src.js` | 226 hand-checked well-known companies; these override Wikidata | — |
| [Natural Earth](https://www.naturalearthdata.com/) via world-atlas | Borders and coastlines; the HQ country is taken from the polygon that contains the point | Public domain |
| [NASA Blue Marble](https://visibleearth.nasa.gov/collection/1484/blue-marble) (via Wikimedia Commons) | Earth texture | Public domain |

- Each company's type is mapped from its Wikidata industry labels by `scripts/sectors.mjs`. Companies that fit no type are shown as "Other".
- Employee counts are **approximate** and show the year they refer to. Wikidata figures can be out of date. If no count is known, the size is "Unknown" and the dot is hollow.
- Coordinates are those of the headquarters city or site from Wikidata. Each company panel links to its Wikidata entry.
- The data sits in one JSON block in `index.html` (`id="company-data"`), as a list of field names followed by one row per company.

Refreshing the data:

```bash
npm run fetch     # Wikidata → data/wikidata-raw.json (takes several minutes; not committed)
npm run process   # → data/companies.json (filters, maps types, merges the hand-checked list)
npm run build     # → index.html
npm run texture   # only to regenerate assets/earth.webp (needs .cache/bluemarble.jpg; see the script)
```

## Development

**Live preview:** `npm run dev`, then open **http://localhost:5173**.

- Every change to `src/`, `assets/`, `data/companies.json` or the build scripts rebuilds `index.html`, and open tabs reload by themselves (in about half a second).
- If a build fails, the error shows in the terminal and in a red box on the page. The last good version stays up until you fix it.
- The server listens on this computer only (127.0.0.1) and serves nothing but the page. Use `PORT=8080 npm run dev` for another port.
- `npm run test:dev` checks a running dev server.

```bash
npm ci              # install build/test tools
npm run validate    # hand-checked rows (incl. HQ inside its country) + the full dataset
npm run build       # writes index.html
npm run test:e2e    # headless Chrome tests: globe, clusters, clicks, chips, filters, list,
                    # groups, search, sponsor banner, phone layout, frame-time budget
npm test            # all of the above
```

The browser tests need Chrome or Edge. If it isn't in a standard location, set `CHROME_PATH`.

| Path | What it is |
| --- | --- |
| `src/app.js`, `src/earth-gl.js` | Application code and the WebGL Earth renderer |
| `src/styles.css`, `src/index.template.html` | Styles and page template |
| `src/companies.src.js`, `src/sponsors.json` | Hand-checked companies; sponsor schedule |
| `data/companies.json` | Processed dataset that is embedded in the page |
| `assets/earth.webp` | Earth texture (4096×2048) |
| `scripts/` | Data fetch and processing, build, validation |
| `tests/e2e.mjs` | End-to-end browser tests |

## Performance

- Only the d3 modules the app uses are bundled.
- Map outlines are stored as delta-encoded integers.
- The Earth is drawn on the GPU.
- Clusters are computed once for each zoom level and filter.
- When zoomed in, only the parts of the borders that can be on screen are drawn.
- Frames are drawn only when something changes.
- The list renders only the rows that are on screen.

## Security

- A strict Content-Security-Policy: scripts and styles run only if they match the hash of the built code. `img-src` allows only the embedded texture. Everything else is blocked, including all network requests.
- Company data, sponsors and map shapes are inert JSON, not script, so you can edit them without breaking the policy.
- All text is inserted as text, never as HTML. Links must be http(s) and open with `noopener noreferrer`.
- CI validates the data, checks that `index.html` is up to date, runs the browser tests, and runs `npm audit`.

## Credits

Data from Wikidata (CC0). Earth imagery: NASA Visible Earth, Blue Marble. Borders: Natural Earth. Built with [d3](https://d3js.org/) modules (ISC) and topojson-client (ISC). Company facts may be out of date or approximate; check them before relying on them.
