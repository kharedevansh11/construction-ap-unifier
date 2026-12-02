# Construction AP Unifier

**Live demo:** https://kharedevansh11.github.io/construction-ap-unifier/

Contractors run accounting systems built decades apart: an on-prem database with no API, a modern cloud API, and spreadsheets. This demo takes the same kind of record (an AP invoice) from three such sources and puts it behind one model and one query surface.

All data is mock. Not affiliated with any vendor. Runs entirely in the browser; no server, no keys.

## What it does

| Problem | What the demo does | Where |
|---|---|---|
| Every source has its own format | Adapters normalize job numbers (`24118`, `Job 24-118` → `24-118`), CSI cost codes (`033000`, `03 30 00` → `03-3000`), dates, status vocabularies, vendor spellings, and money (stored as integer cents) | `src/engine.ts` adapters |
| Construction-specific fields | Retainage arrives as a percent in one source, a dollar amount in another, and either in the CSV; all become cents | `fromLegacySql`, `fromCsv` |
| One filter, any source | `filterInvoices` works on the unified model, so `vendor=acme concrete` matches `ACME CONCRETE INC` and `Acme Concrete, Inc.` | `filterInvoices` |
| Pagination that survives writes | Keyset cursor on `(updated_at desc, id asc)`, not offsets | `paginate` |
| Webhooks where none exist | Poll the on-prem source, diff against the last snapshot, emit `invoice.created / updated / deleted` with changed fields | `diff` |
| AP invoice matching | 3-way match of invoice vs PO vs receipts: vendor, header-vs-lines total, line not on PO, unit-price variance over 2%, billed qty over received qty | `threeWayMatch` |

## Run it

```bash
npm install
npm run check   # typecheck + tests + build
```

Then serve `docs/` with any static server, e.g. `python3 -m http.server -d docs`.

## Layout

- `src/data.ts`: the three mock sources, in their raw shapes.
- `src/engine.ts`: unified model, adapters, filters, pagination, diff, 3-way match. No DOM, no dependencies.
- `src/app.ts`: the demo page.
- `test/engine.test.ts`: 7 tests on the engine (`node --test`, no test framework).

## Limits, on purpose

- The matcher checks each invoice alone. Billed-to-date vs received across several invoices needs invoice history per PO line.
- On-prem timestamps are treated as UTC. A real connector needs the site's timezone.
- The CSV has no row timestamps, so its records all carry the export time.
- In production the adapters sit behind connectors (SQL, DLL or API) and the diff runs on a schedule with stored snapshots, writing events to a queue for webhook delivery with retries and idempotency keys.

Built by [Devansh Khare](https://www.linkedin.com/in/devanshkhare11/).
