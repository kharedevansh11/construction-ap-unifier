import { cloudJson, csvExport, csvExportedAt, legacySql } from './data.ts';
import { diff, filterInvoices, paginate, threeWayMatch, unify, type InvoiceFilter } from './engine.ts';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const usd = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

let legacy = structuredClone(legacySql);
let state = unify(legacy, cloudJson, csvExport, csvExportedAt);
let cursors: (string | null)[] = [null];
let selected: string | null = null;

// ---------- raw sources ----------
const raw: Record<string, string> = {
  'legacy-sql': JSON.stringify({ APINV: legacy.APINV.slice(0, 2), APLINE: legacy.APLINE.slice(0, 2) }, null, 2),
  'cloud-json': JSON.stringify(cloudJson[0], null, 2),
  'csv-export': csvExport,
};
function showRaw(src: string) {
  $('#raw').textContent = raw[src];
  document.querySelectorAll<HTMLButtonElement>('[data-raw]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.raw === src)));
}
document.querySelectorAll<HTMLButtonElement>('[data-raw]').forEach(b => b.addEventListener('click', () => showRaw(b.dataset.raw!)));

// ---------- unified query ----------
function readFilter(): InvoiceFilter {
  const v = (id: string) => $<HTMLInputElement>(id).value.trim();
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
  $('#count').textContent = `${matches.length} result${matches.length === 1 ? '' : 's'} · page ${cursors.length}`;
  $('#rows').innerHTML = page.data.map(i => {
    const m = threeWayMatch(i, state.pos, state.receipts);
    return `<tr data-id="${esc(i.id)}" class="${i.id === selected ? 'sel' : ''}" tabindex="0">
      <td><span class="src ${i.source}">${i.source}</span></td>
      <td>${esc(i.number)}</td><td>${esc(i.vendor)}</td><td>${esc(i.jobNumber)}</td>
      <td class="num">${usd(i.amount)}</td><td>${i.status}</td>
      <td><span class="badge ${m.status}">${m.status.replace('_', ' ')}</span></td></tr>`;
  }).join('') || '<tr><td colspan="7" class="empty">No invoices match.</td></tr>';
  $<HTMLButtonElement>('#prev').disabled = cursors.length === 1;
  const next = $<HTMLButtonElement>('#next');
  next.disabled = !page.nextCursor;
  next.dataset.cursor = page.nextCursor ?? '';
  document.querySelectorAll<HTMLTableRowElement>('#rows tr[data-id]').forEach(tr => {
    const pick = () => { selected = tr.dataset.id!; renderTable(); renderDetail(); };
    tr.addEventListener('click', pick);
    tr.addEventListener('keydown', e => { if (e.key === 'Enter') pick(); });
  });
}

function renderDetail() {
  const inv = state.invoices.find(i => i.id === selected);
  if (!inv) { $('#detail').innerHTML = '<p class="muted">Pick an invoice to see the unified record and its 3-way match.</p>'; return; }
  const m = threeWayMatch(inv, state.pos, state.receipts);
  const findings = m.status === 'no_po'
    ? '<li>No purchase order referenced. Route to manual approval.</li>'
    : m.exceptions.length ? m.exceptions.map(e => `<li><b>${e.kind.replace(/_/g, ' ')}</b>${e.costCode ? ` (${e.costCode})` : ''}: ${esc(e.detail)}</li>`).join('')
    : '<li>Vendor, header total, PO price and received quantity all agree.</li>';
  $('#detail').innerHTML = `
    <h3>${esc(inv.number)} <span class="badge ${m.status}">${m.status.replace('_', ' ')}</span></h3>
    <ul class="findings">${findings}</ul>
    <p class="muted">Retainage held: ${usd(inv.retainage)} · amounts stored as integer cents</p>
    <pre>${esc(JSON.stringify(inv, null, 2))}</pre>`;
}

$('#filters').addEventListener('input', () => { cursors = [null]; renderTable(); });
$('#next').addEventListener('click', e => { cursors.push((e.currentTarget as HTMLButtonElement).dataset.cursor || null); renderTable(); });
$('#prev').addEventListener('click', () => { cursors.pop(); renderTable(); });

// ---------- change feed: poll the legacy DB, diff, emit events ----------
const scripted: ((db: typeof legacy) => string)[] = [
  db => { db.APINV[0].STATUS = 'A'; db.APINV[0].MOD_TS = '20261022101500'; return 'AP clerk approves invoice 4471 in the on-prem system'; },
  db => {
    db.APINV.push({ INV_NO: '  4475', VEND_CODE: 'SUMMT1', JOB_NO: '25-007', PO_NO: 'PO-2204', INV_AMT: '6200.00', RET_PCT: '10.00', INV_DATE: '20261022', STATUS: 'O', MOD_TS: '20261022113000' });
    db.APLINE.push({ INV_NO: '  4475', COST_CODE: '233100', DESCR: 'DUCTWORK MECH ROOM', QTY: '1.00', UNIT_COST: '6200.00' });
    return 'New Summit HVAC invoice keyed into the on-prem system';
  },
  db => { db.APINV[1].INV_AMT = '124000.00'; db.APLINE[1].UNIT_COST = '3100.00'; db.APINV[1].MOD_TS = '20261022140000'; return 'Bay Steel invoice 4472 corrected to the PO price'; },
  db => { db.APINV.splice(db.APINV.findIndex(r => r.INV_NO.trim() === '4474'), 1); return 'Paid invoice 4474 purged from the on-prem system'; },
];
let step = 0;

$('#poll').addEventListener('click', () => {
  const what = scripted[step % scripted.length](legacy);
  step++;
  const next = unify(legacy, cloudJson, csvExport, csvExportedAt);
  const events = diff(state.invoices, next.invoices);
  state = next;
  const time = new Date().toLocaleTimeString();
  const items = events.map(e => `<li><code>${e.type}</code> ${esc(e.id)}${e.fields ? ` <span class="muted">[${e.fields.join(', ')}]</span>` : ''}</li>`).join('');
  $('#feed').insertAdjacentHTML('afterbegin', `<div class="poll"><div class="muted">${time} · poll #${step}: ${esc(what)}</div><ul>${items || '<li class="muted">no changes</li>'}</ul></div>`);
  if (step === scripted.length) { $<HTMLButtonElement>('#poll').disabled = true; $('#poll').textContent = 'All scripted changes played'; }
  renderTable();
  renderDetail();
});

$('#reset').addEventListener('click', () => {
  legacy = structuredClone(legacySql);
  state = unify(legacy, cloudJson, csvExport, csvExportedAt);
  step = 0;
  cursors = [null];
  $('#feed').innerHTML = '';
  $<HTMLButtonElement>('#poll').disabled = false;
  $('#poll').textContent = 'Poll legacy system';
  renderTable();
  renderDetail();
});

showRaw('legacy-sql');
renderTable();
renderDetail();
