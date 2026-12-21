# World Companies Map

An interactive map of 226 well-known companies from 46 countries, grouped into 10 sectors and 5 size groups. It is built for curious people and students.

**Open [`index.html`](index.html) in any modern browser.** It is one self-contained file: no server, no internet connection and no external requests.

## What it does

- **Globe view:** a 3D globe you can rotate and zoom, with a glowing dot at each headquarters. The dot's colour shows the sector and its size shows the number of employees; a hollow dot means the size is unknown. When several dots share a city, they spread apart with short lines back to their true position, so each one can be clicked.
- **Groups view:** a bubble chart that goes from sector to size group to company, with a breadcrumb (`All sectors › Technology › Giant`) to step back up.
- **Filters:** sector, size, country, and public or private. They apply to both views and show a live count.
- **Search** finds companies by name, ignoring accents ("nestle" finds Nestlé), and takes you to the company. If filters hide it, they are cleared.
- **Side panel** with company details and a website link. When a company has a parent or subsidiaries in the data, lines connect them.
- **Legend**, **Reset** button, keyboard support, and a layout for phones (filters in a drawer, details in a bottom sheet).

## Data

The data is in one clearly marked JSON block in `index.html` (`<script type="application/json" id="company-data">`). It has one company per line, so you can edit or replace it directly. Its fields are listed in the comment above the block.

- Employee numbers are **approximate**, and each one shows the year it refers to.
- `employees: null` means we were not confident of a number. When the size group itself is known (for example, clearly over 100,000 staff), `size` gives it. Otherwise `size` is `"Unknown"` and the dot is hollow.
- Coordinates are those of the headquarters **city**, not the exact building.

To edit the data at its source, change `src/companies.src.js` and rebuild (see below). The build checks the data before it writes the page.

## Development

```bash
npm ci              # install build/test tools (d3 modules, esbuild, puppeteer-core)
npm run validate    # check data: fields, size groups vs employees, parent links,
                    # ≥12 per sector, ≥30 countries, every HQ point inside its country (1:50m)
npm run build       # writes index.html from src/
npm run test:e2e    # headless Chrome tests of both views, filters, search, panel, phone layout
npm test            # all of the above
```

The browser tests need Chrome or Edge installed. If it isn't in a standard location, set `CHROME_PATH`.

| Path | What it is |
| --- | --- |
| `src/app.js` | Application code (bundled with only the d3 modules it uses) |
| `src/styles.css`, `src/index.template.html` | Styles and page template |
| `src/companies.src.js` | Company rows and the city-coordinate table |
| `scripts/` | Build and data validation |
| `tests/e2e.mjs` | End-to-end browser tests |

## Security

- A strict Content-Security-Policy: scripts and styles may run only if they match the hash of the built code. All other sources, including network requests, are blocked.
- The data is inert JSON, not script, so you can edit it without breaking the policy.
- Data is inserted as text, never as HTML. Website links must be http(s) and open with `noopener noreferrer`.
- CI checks for known vulnerabilities in the build tools with `npm audit`.

## Credits

- Map outlines: [Natural Earth](https://www.naturalearthdata.com/) (public domain) via [world-atlas](https://github.com/topojson/world-atlas).
- Built with [d3](https://d3js.org/) modules (ISC licence).
- Company facts come from public sources such as annual reports and company websites, as of 2024–2025. They may be out of date or approximate. Please check them before relying on them.
