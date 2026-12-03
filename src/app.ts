import { cloudJson, csvExport, csvExportedAt, legacySql } from './data.ts';
import { diff, filterInvoices, paginate, threeWayMatch, unify, type ChangeEvent, type ExceptionKind, type Invoice, type InvoiceFilter, type MatchResult } from './engine.ts';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = <T extends HTMLElement>(sel: string) => Array.from(document.querySelectorAll<T>(sel));
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const usd = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
const srcName = { 'legacy-sql': 'On-prem SQL', 'cloud-json': 'Cloud API', 'csv-export': 'Spreadsheet' } as const;
const label = { matched: 'Matched', exception: 'Problem', no_po: 'No PO' } as const;
const status = (m: MatchResult) => `<span class="status ${m.status}">${label[m.status]}</span>`;

const plain: Record<ExceptionKind, string> = {
  price_variance: 'Charged above the agreed PO price',
  not_on_po: 'Billed for something that was never ordered',
  qty_exceeds_received: 'Billed for more than was delivered',
  vendor_mismatch: 'Invoice vendor differs from the PO vendor',
  header_mismatch: "Line items don't add up to the invoice total",
};

let legacy = structuredClone(legacySql);
let state = unify(legacy, cloudJson, csvExport, csvExportedAt);
let cursors: (string | null)[] = [null];
let selected: string | null = null;
let events = 0;
let flashed = new Set<string>();
const match = (i: Invoice) => threeWayMatch(i, state.pos, state.receipts);

function renderStats() {
  $('#s-inv').textContent = String(state.invoices.length);
  $('#s-bad').textContent = String(state.invoices.filter(i => match(i).status === 'exception').length);
  $('#s-ev').textContent = String(events);
}

// ---------- 1. raw sources ----------
const raw: Record<string, string> = {
  'legacy-sql': JSON.stringify({ APINV: legacy.APINV.slice(0, 2), APLINE: legacy.APLINE.slice(0, 2) }, null, 2),
  'cloud-json': JSON.stringify(cloudJson[0], null, 2),
  'csv-export': csvExport,
};
function showRaw(src: string) {
  $('#raw').textContent = raw[src];
  $$<HTMLButtonElement>('[data-raw]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.raw === src)));
}
$$<HTMLButtonElement>('[data-raw]').forEach(b => b.addEventListener('click', () => showRaw(b.dataset.raw!)));

// ---------- 2. unified query ----------
const field = (id: string) => $<HTMLInputElement>(id);
function readFilter(): InvoiceFilter {
  const v = (id: string) => field(id).value.trim();
  return {
    source: (v('#f-source') || undefined) as InvoiceFilter['source'],
    status: (v('#f-status') || undefined) as InvoiceFilter['status'],
    vendor: v('#f-vendor') || undefined,
    jobNumber: v('#f-job') || undefined,
    minAmount: v('#f-min') ? Math.round(Number(v('#f-min')) * 100) : undefined,
  };
}

function apiUrl(f: InvoiceFilter, cursor: string | null) {
  const p = new URLSearchParams();
  for (const [k, val] of Object.entries(f)) if (val !== undefined) p.set(k.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`), String(val));
  p.set('limit', '5');
  if (cursor) p.set('cursor', cursor);
  return `GET /v1/invoices?${p}`;
}

function renderTable() {
  const f = readFilter();
  const cursor = cursors.at(-1) ?? null;
  const matches = filterInvoices(state.invoices, f);
  const page = paginate(matches, 5, cursor);
  $('#api').textContent = apiUrl(f, cursor);
  const pages = Math.max(1, Math.ceil(matches.length / 5));
  $('#count').textContent = `${matches.length} invoice${matches.length === 1 ? '' : 's'} found · page ${cursors.length} of ${pages}`;
  $('#rows').innerHTML = page.data.map(i => `<tr data-id="${esc(i.id)}" class="${i.id === selected ? 'sel' : flashed.has(i.id) ? 'flash' : ''}" tabindex="0">
      <td>${esc(i.number)}</td><td>${esc(i.vendor)}</td><td><span class="tag">${esc(i.jobNumber)}</span></td>
      <td class="amt">${usd(i.amount)}</td><td>${i.status}</td>
      <td>${status(match(i))}</td><td class="src">${srcName[i.source]}</td></tr>`).join('')
    || '<tr><td colspan="7" class="empty">No invoices match. Try clearing a filter.</td></tr>';
  $<HTMLButtonElement>('#prev').disabled = cursors.length === 1;
  const next = $<HTMLButtonElement>('#next');
  next.disabled = !page.nextCursor;
  next.dataset.cursor = page.nextCursor ?? '';
  $$<HTMLTableRowElement>('#rows tr[data-id]').forEach(tr => {
    const pick = () => select(tr.dataset.id!, true);
    tr.addEventListener('click', pick);
    tr.addEventListener('keydown', e => { if (e.key === 'Enter') pick(); });
  });
}

$('#filters').addEventListener('input', () => { cursors = [null]; $$('[data-try]').forEach(c => c.removeAttribute('aria-pressed')); renderTable(); });
$('#next').addEventListener('click', e => { cursors.push((e.currentTarget as HTMLButtonElement).dataset.cursor || null); renderTable(); });
$('#prev').addEventListener('click', () => { cursors.pop(); renderTable(); });
$$<HTMLButtonElement>('[data-try]').forEach(chip => chip.addEventListener('click', () => {
  const t = JSON.parse(chip.dataset.try!) as Record<string, string>;
  field('#f-source').value = '';
  field('#f-status').value = t.status ?? '';
  field('#f-vendor').value = t.vendor ?? '';
  field('#f-job').value = t.job ?? '';
  field('#f-min').value = t.min ?? '';
  cursors = [null];
  $$('[data-try]').forEach(c => c.setAttribute('aria-pressed', String(c === chip && chip.dataset.try !== '{}')));
  renderTable();
}));

// ---------- 3. three-way match ----------
function select(id: string, scroll: boolean) {
  selected = id;
  const inv = state.invoices.find(i => i.id === id);
  $$('[data-pick]').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.pick === inv?.number)));
  renderTable();
  renderDetail();
  if (scroll) $('#match').scrollIntoView({ block: 'start' });
}
$$<HTMLButtonElement>('[data-pick]').forEach(chip => chip.addEventListener('click', () => {
  const inv = state.invoices.find(i => i.number === chip.dataset.pick);
  if (inv) select(inv.id, false);
}));

// Line-by-line view of what threeWayMatch checked; flagged cells turn red.
function matchGrid(inv: Invoice, m: MatchResult) {
  const po = state.pos.find(p => p.number === inv.poNumber);
  if (!po) return '';
  const flagged = (code: string, kind: string) => m.exceptions.some(e => e.costCode === code && e.kind === kind);
  const rows = inv.lines.map(l => {
    const pl = po.lines.find(x => x.costCode === l.costCode);
    const code = `<td><span class="tag">${esc(l.costCode)}</span></td><td>${esc(l.description)}</td>`;
    if (!pl) return `<tr>${code}<td class="bad" colspan="2">Not on ${esc(po.number)}</td></tr>`;
    const got = state.receipts.filter(r => r.poNumber === po.number && r.costCode === l.costCode).reduce((s, r) => s + r.qtyReceived, 0);
    const p = flagged(l.costCode, 'price_variance'), q = flagged(l.costCode, 'qty_exceeds_received');
    return `<tr>${code}
      <td class="${p ? 'bad' : 'ok'}">${usd(l.unitPrice)} <span class="vs">vs ${usd(pl.unitPrice)} on PO</span></td>
      <td class="${q ? 'bad' : 'ok'}">${l.qty} <span class="vs">vs ${got} received</span></td></tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="grid"><thead><tr><th>Cost code</th><th>Line item</th><th>Price billed</th><th>Quantity billed</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderDetail() {
  const inv = state.invoices.find(i => i.id === selected);
  if (!inv) { $('#detail').innerHTML = '<div class="placeholder">Pick one of the examples above, or click any invoice in step 2.</div>'; return; }
  const m = match(inv);
  const headline = m.status === 'no_po' ? 'No purchase order to check against'
    : m.exceptions.length ? plain[m.exceptions[0].kind] : 'Safe to pay';
  const reason = m.status === 'no_po' ? 'Route it to a person for manual approval.'
    : m.exceptions.length ? m.exceptions.map(e => esc(e.detail)).join('. ') + '.'
    : 'Vendor, total, prices and delivered quantities all agree with the PO.';
  $('#detail').innerHTML = `
    <div class="verdict ${m.status}">
      <div class="title"><strong>${headline}</strong><span class="muted">${esc(inv.number)} · ${esc(inv.vendor)} · ${usd(inv.amount)} · from ${srcName[inv.source]}</span></div>
      <p>${reason}</p>
    </div>
    ${matchGrid(inv, m)}
    <details><summary>See the unified record (retainage held ${usd(inv.retainage)}, money in integer cents)</summary><pre>${esc(JSON.stringify(inv, null, 2))}</pre></details>`;
}

// ---------- 4. change feed: poll the legacy DB, diff, emit events ----------
const scripted: ((db: typeof legacy) => string)[] = [
  db => { db.APINV[0].STATUS = 'A'; db.APINV[0].MOD_TS = '20261022101500'; return 'An AP clerk approves invoice 4471'; },
  db => {
    db.APINV.push({ INV_NO: '  4475', VEND_CODE: 'SUMMT1', JOB_NO: '25-007', PO_NO: 'PO-2204', INV_AMT: '6200.00', RET_PCT: '10.00', INV_DATE: '20261022', STATUS: 'O', MOD_TS: '20261022113000' });
    db.APLINE.push({ INV_NO: '  4475', COST_CODE: '233100', DESCR: 'DUCTWORK MECH ROOM', QTY: '1.00', UNIT_COST: '6200.00' });
    return 'A new Summit HVAC invoice (4475) is keyed in';
  },
  db => { db.APINV[1].INV_AMT = '124000.00'; db.APLINE[1].UNIT_COST = '3100.00'; db.APINV[1].MOD_TS = '20261022140000'; return 'Invoice 4472 is corrected to the PO price, so its problem in step 3 goes away'; },
  db => { db.APINV.splice(db.APINV.findIndex(r => r.INV_NO.trim() === '4474'), 1); return 'Paid invoice 4474 is purged from the database'; },
];
let step = 0;

const eventLine = (e: ChangeEvent) => `<code>${e.type} <a href="#match" data-ev="${esc(e.id)}">${esc(e.id)}</a>${e.fields ? ` changed: ${e.fields.join(', ')}` : ''}</code>`;

function renderProgress() {
  $$('#progress i').forEach((el, i) => el.classList.toggle('on', i < step));
  const poll = $<HTMLButtonElement>('#poll');
  poll.disabled = step === scripted.length;
  poll.textContent = step === scripted.length ? 'All 4 changes played' : `Make a change in the on-prem system (${step + 1} of ${scripted.length})`;
}

$('#poll').addEventListener('click', () => {
  const what = scripted[step](legacy);
  step++;
  const next = unify(legacy, cloudJson, csvExport, csvExportedAt);
  const evs = diff(state.invoices, next.invoices);
  state = next;
  events += evs.length;
  flashed = new Set(evs.map(e => e.id));
  if (step === 1) $('#feed').innerHTML = '';
  $('#feed').insertAdjacentHTML('afterbegin', `<div class="ev">
    <div class="what"><small>Change ${step}</small>${esc(what)}</div>
    <div class="mid">→</div>
    <div class="got"><small>Detected on the next poll</small>${evs.map(eventLine).join('') || '<code>no changes</code>'}</div></div>`);
  renderProgress();
  renderStats();
  renderTable();
  renderDetail();
});

$('#feed').addEventListener('click', e => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-ev]')?.dataset.ev;
  if (!id) return;
  e.preventDefault();
  if (state.invoices.some(i => i.id === id)) select(id, true);
});

$('#reset').addEventListener('click', () => {
  legacy = structuredClone(legacySql);
  state = unify(legacy, cloudJson, csvExport, csvExportedAt);
  step = 0; events = 0; cursors = [null]; flashed = new Set();
  $('#feed').innerHTML = '<div class="placeholder">No changes yet. Press the button above.</div>';
  renderProgress();
  renderStats();
  renderTable();
  renderDetail();
});

showRaw('legacy-sql');
renderProgress();
renderStats();
renderTable();
renderDetail();
