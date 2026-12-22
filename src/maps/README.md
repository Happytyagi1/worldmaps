# Maps from definitions

Each file here defines one globe map, built by the shared engine:

- `scripts/fetch-simple.mjs` downloads its data from Wikidata into `data/<key>.json`
- `src/kinds/simple.js` draws it (bubble size, tooltip, info card)
- `scripts/pages.mjs` turns it into a page; the daily update, the tests and the home page pick it up

## Adding a map

1. Copy a similar file (for example `skyscrapers.js`) to `src/maps/<key>.js`.
2. Add `<key>` to `SIMPLE_KEYS` in `scripts/simple-maps.mjs`.
3. Run `node scripts/fetch-simple.mjs <key>`, then `npm run build` and `npm test`.

## What a definition holds

| Export | What it is |
|---|---|
| `SECTORS` | The colour groups: `key`, `name`, `short`, `color`, and `match` (Wikidata ids that put an item in the group; `'other'` for the rest; `'multiple'` for items matching two or more). Century groups use `from` and `to` instead. |
| `meta` | Page wording, home page group (`People & business`, `Culture`, `Places`, `Science` or `Nature`) and where the preview faces. |
| `source` | What to download. See the notes at the top of `scripts/fetch-simple.mjs`. |
| `default` | `makeKind({...})`: the value's label and unit (`km2`, `m`, `count`, `langs`, `prizes`), how strongly size follows value (`size.exp`), the largest bubble (`size.max`, 0.3° unless set), and the note on the info card. |

## Rules

- **Real data only.** An item with no recorded value, place or type is left out; nothing is estimated. When the asked-for figure is rarely recorded, size by the number of Wikipedia languages and say so on the card.
- **Places must exist.** Proposed, under-construction, on-hold and demolished places are dropped.
- **Mistakes on Wikidata.** Look at the top of every new dataset. Use `value.atMost` for a figure that cannot be true, `value.since` for counts that go stale, `minSitelinks: 1` where items with no Wikipedia article carry bad figures, and `exclude` (with the reason in a comment) for a single item Wikidata does not mark as gone or duplicated.
- **Slow queries.** If the list query times out, add `hint:Query hint:optimizer "None" .` and order its lines from the most selective (see `mountains.js`).
- **Crowded maps.** If many items sit close together (peaks in a range), use a smaller `size.max`, or the page takes too long to lay them out. Check with `npm run test:maps`.
- **Licences.** Wikidata is CC0. Any other source must allow reuse on a site with sponsors.
