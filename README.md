# World Companies Map

An interactive 3D Earth showing thousands of companies from around the world. Each company is a dot at its headquarters, coloured by industry and sized by what it is worth: market value, else net worth, else an estimate.

**Open [`index.html`](index.html) in any modern browser.** It is one self-contained file: no server, no internet connection and no external requests.

## What it does

It's designed after [internet-map.net](https://internet-map.net/), but on a 3D Earth:

- **One glowing bubble per company** at its headquarters, coloured by type and sized by value (bigger company, bigger bubble). Value is the market value if known, else net worth (total equity), else an estimate.
- Each bubble has a fixed real-world size. From far away it is a small dot; zoom in and it grows, with the **company name written inside** once it is big enough.
- **Bubbles never overlap.** Companies that share one address are packed side by side around it, and the others are moved to the nearest free spot. On average a bubble sits about 30 km from its real address, at most about 140 km in the most crowded cities.
- **Left:** title, a **Find** box (search by name, accents ignored), and the **company type filter**. Click one type to show only it, click more to add them, and click "All types" to reset. Each type shows its company count.
- **Zoom bar** (bottom right): + and −, or drag the handle; it also works with the arrow keys. It moves beside the card when a card is open.
- **Right:** the **company of the day** (sponsored, always visible). Clicking a bubble opens the **company card** just below it, with industry, employees, value (marked "estimate" when it is one), revenue, founded, listing, parent or subsidiaries, website, and source.
- Drag to rotate; scroll, pinch or double-click to zoom. The globe turns slowly until you touch it.
- On phones, the types scroll along the bottom and the card opens as a bottom sheet.

## Company of the day (sponsored banner)

The banner shows one company per day. Edit `src/sponsors.json` and run `npm run build`. You can also edit the `<script type="application/json" id="sponsors">` block in `index.html` directly.

```json
{
  "contact": { "text": "This spot is available: feature your company", "url": "mailto:ads@your-domain.example" },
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
npm run test:e2e    # headless Chrome tests: globe, no overlaps, sizes, names, clicks, filter,
                    # search, sponsor, phone layout, frame-time budget
npm test            # all of the above
```

The browser tests need Chrome or Edge. If it isn't in a standard location, set `CHROME_PATH`.

| Path | What it is |
| --- | --- |
| `src/app.js`, `src/earth-gl.js` | Application code, and the WebGL renderer for the Earth and the company bubbles |
| `src/styles.css`, `src/index.template.html` | Styles and page template |
| `src/companies.src.js`, `src/sponsors.json` | Hand-checked companies; sponsor schedule |
| `data/companies.json` | Processed dataset that is embedded in the page |
| `assets/earth.webp` | Earth texture (4096×2048) |
| `scripts/` | Data fetch and processing, build, validation |
| `tests/e2e.mjs` | End-to-end browser tests |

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
- CI validates the data, checks that `index.html` is up to date, runs the browser tests, and runs `npm audit`.

## Credits

Data from Wikidata (CC0). Earth imagery: NASA Visible Earth, Blue Marble. Borders: Natural Earth. Built with [d3](https://d3js.org/) modules (ISC) and topojson-client (ISC). Company facts may be out of date or approximate; check them before relying on them.
