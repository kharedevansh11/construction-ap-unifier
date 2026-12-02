import type { CloudInvoice, LegacyDb } from './data.ts';

export type Source = 'legacy-sql' | 'cloud-json' | 'csv-export';
export type InvoiceStatus = 'open' | 'approved' | 'paid' | 'void';

// Money is integer cents everywhere; floats never touch a total.
export interface Line { costCode: string; description: string; qty: number; unitPrice: number }

export interface Invoice {
  id: string;
  source: Source;
  sourceId: string;
  number: string;
  vendor: string;
  jobNumber: string;
  poNumber: string | null;
  issuedOn: string;
  amount: number;
  retainage: number;
  status: InvoiceStatus;
  lines: Line[];
  updatedAt: string;
}

export interface PurchaseOrder { number: string; vendor: string; jobNumber: string; lines: Line[] }
export interface Receipt { poNumber: string; costCode: string; qtyReceived: number }

// ---------- normalizers: every source disagrees on format ----------

export const toCents = (v: string | number): number =>
  Math.round(Number(String(v).replace(/[$,\s]/g, '')) * 100);

const digits = (s: string) => s.replace(/\D/g, '');

// '24-118', '24118', 'Job 24-118' -> '24-118'
export const jobNumber = (s: string) => { const d = digits(s); return `${d.slice(0, 2)}-${d.slice(2)}`; };

// '033000', '03 30 00', '03-3000' -> '03-3000' (CSI MasterFormat)
export const costCode = (s: string) => { const d = digits(s); return `${d.slice(0, 2)}-${d.slice(2)}`; };

// 'ACME CONCRETE INC   ' -> 'Acme Concrete Inc'
const displayName = (s: string) => {
  const t = s.trim().replace(/\s+/g, ' ');
  return t === t.toUpperCase() ? t.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : t;
};

// Same vendor spelled three ways must compare equal.
export const vendorKey = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\b(inc|llc|co|corp|ltd)\b/g, '').replace(/\s+/g, ' ').trim();

// ponytail: on-prem timestamps treated as UTC; real systems need the site's timezone.
const yyyymmdd = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
const legacyTs = (s: string) => `${yyyymmdd(s)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}Z`;
const mdy = (s: string) => { const [m, d, y] = s.split('/'); return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`; };

const lineTotal = (lines: Line[]) => lines.reduce((sum, l) => sum + Math.round(l.qty * l.unitPrice), 0);

// ---------- adapters: raw source -> unified model ----------

const LEGACY_STATUS: Record<string, InvoiceStatus> = { O: 'open', A: 'approved', P: 'paid', V: 'void' };

export function fromLegacySql(db: LegacyDb): { invoices: Invoice[]; pos: PurchaseOrder[]; receipts: Receipt[] } {
  const vendor = (code: string) => displayName(db.APVEND.find(v => v.VEND_CODE === code)?.VEND_NAME ?? code);
  const toLine = (r: { COST_CODE: string; DESCR: string; QTY: string; UNIT_COST: string }): Line =>
    ({ costCode: costCode(r.COST_CODE), description: displayName(r.DESCR), qty: Number(r.QTY), unitPrice: toCents(r.UNIT_COST) });

  const invoices = db.APINV.map((r): Invoice => {
    const amount = toCents(r.INV_AMT);
    const number = r.INV_NO.trim();
    return {
      id: `legacy-sql:${number}`, source: 'legacy-sql', sourceId: number, number,
      vendor: vendor(r.VEND_CODE), jobNumber: jobNumber(r.JOB_NO), poNumber: r.PO_NO.trim() || null,
      issuedOn: yyyymmdd(r.INV_DATE), amount, retainage: Math.round(amount * Number(r.RET_PCT) / 100),
      status: LEGACY_STATUS[r.STATUS] ?? 'open',
      lines: db.APLINE.filter(l => l.INV_NO.trim() === number).map(toLine),
      updatedAt: legacyTs(r.MOD_TS),
    };
  });
  const pos = db.POHDR.map((h): PurchaseOrder => ({
    number: h.PO_NO, vendor: vendor(h.VEND_CODE), jobNumber: jobNumber(h.JOB_NO),
    lines: db.POLINE.filter(l => l.PO_NO === h.PO_NO).map(toLine),
  }));
  const receipts = db.RECEIPT.map((r): Receipt => ({ poNumber: r.PO_NO, costCode: costCode(r.COST_CODE), qtyReceived: Number(r.QTY_RCVD) }));
  return { invoices, pos, receipts };
}

const CLOUD_STATUS: Record<CloudInvoice['status'], InvoiceStatus> = { Open: 'open', Approved: 'approved', Paid: 'paid', Voided: 'void' };

export function fromCloudJson(rows: CloudInvoice[]): Invoice[] {
  return rows.map((r): Invoice => ({
    id: `cloud-json:${r.id}`, source: 'cloud-json', sourceId: r.id, number: r.docNumber,
    vendor: displayName(r.vendor.displayName), jobNumber: jobNumber(r.project.code), poNumber: r.purchaseOrder,
    issuedOn: r.txnDate, amount: toCents(r.totalAmt), retainage: toCents(r.retainageAmt), status: CLOUD_STATUS[r.status],
    lines: r.lines.map(l => ({ costCode: costCode(l.costCode), description: l.description, qty: l.quantity, unitPrice: toCents(l.unitAmount) })),
    updatedAt: r.meta.lastUpdated,
  }));
}

// Minimal RFC 4180 parser: quoted fields may contain commas ("$1,180.00").
export function parseCsv(text: string): Record<string, string>[] {
  const rows = text.trim().split(/\r?\n/).map(line => {
    const cells: string[] = [];
    let cur = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"' && quoted && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = !quoted;
      else if (c === ',' && !quoted) { cells.push(cur); cur = ''; }
      else cur += c;
    }
    cells.push(cur);
    return cells;
  });
  const [header, ...body] = rows;
  return body.map(cells => Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ''])));
}

const CSV_STATUS: Record<string, InvoiceStatus> = { Open: 'open', 'Approved for Payment': 'approved', Paid: 'paid', Void: 'void' };

export function fromCsv(text: string, exportedAt: string): Invoice[] {
  const byNumber = new Map<string, Record<string, string>[]>();
  for (const row of parseCsv(text)) byNumber.set(row['Invoice #'], [...(byNumber.get(row['Invoice #']) ?? []), row]);

  return [...byNumber].map(([number, rows]): Invoice => {
    const head = rows[0];
    const amount = toCents(head['Invoice Total']);
    const ret = head.Retention;
    return {
      id: `csv-export:${number}`, source: 'csv-export', sourceId: number, number,
      vendor: displayName(head.Vendor), jobNumber: jobNumber(head.Job), poNumber: head.PO || null,
      issuedOn: mdy(head.Date), amount,
      // Retention arrives as either a percent or a dollar amount.
      retainage: ret.endsWith('%') ? Math.round(amount * parseFloat(ret) / 100) : toCents(ret),
      status: CSV_STATUS[head.Status] ?? 'open',
      lines: rows.map(r => ({ costCode: costCode(r['Cost Code']), description: r.Description, qty: Number(r.Qty), unitPrice: toCents(r['Unit Price']) })),
      // ponytail: CSV has no row timestamps, so every row gets the export time; per-row change tracking needs a source that has them.
      updatedAt: exportedAt,
    };
  });
}

// ---------- one query surface for every source ----------

export interface InvoiceFilter {
  source?: Source;
  status?: InvoiceStatus;
  vendor?: string;
  jobNumber?: string;
  minAmount?: number;
  updatedSince?: string;
}

export function filterInvoices(all: Invoice[], f: InvoiceFilter): Invoice[] {
  const v = f.vendor ? vendorKey(f.vendor) : '';
  return all.filter(i =>
    (!f.source || i.source === f.source) &&
    (!f.status || i.status === f.status) &&
    (!v || vendorKey(i.vendor).includes(v)) &&
    (!f.jobNumber || i.jobNumber === jobNumber(f.jobNumber)) &&
    (f.minAmount === undefined || i.amount >= f.minAmount) &&
    (!f.updatedSince || i.updatedAt >= f.updatedSince));
}

export interface Page<T> { data: T[]; nextCursor: string | null }

// Keyset pagination on (updatedAt desc, id asc): stable while records change, unlike offsets.
export function paginate(items: Invoice[], limit: number, cursor?: string | null): Page<Invoice> {
  const sorted = [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  let start = 0;
  if (cursor) {
    const [ts, id] = JSON.parse(atob(cursor)) as [string, string];
    start = sorted.findIndex(i => i.updatedAt < ts || (i.updatedAt === ts && i.id > id));
    if (start === -1) start = sorted.length;
  }
  const data = sorted.slice(start, start + limit);
  const last = data.at(-1);
  const more = start + limit < sorted.length;
  return { data, nextCursor: more && last ? btoa(JSON.stringify([last.updatedAt, last.id])) : null };
}

// ---------- webhooks for systems that have none: diff successive polls ----------

export interface ChangeEvent { type: 'invoice.created' | 'invoice.updated' | 'invoice.deleted'; id: string; fields?: string[] }

export function diff(prev: Invoice[], next: Invoice[]): ChangeEvent[] {
  const before = new Map(prev.map(i => [i.id, i]));
  const after = new Map(next.map(i => [i.id, i]));
  const events: ChangeEvent[] = [];
  for (const [id, n] of after) {
    const p = before.get(id);
    if (!p) { events.push({ type: 'invoice.created', id }); continue; }
    const fields = (Object.keys(n) as (keyof Invoice)[]).filter(k => k !== 'updatedAt' && JSON.stringify(p[k]) !== JSON.stringify(n[k]));
    if (fields.length) events.push({ type: 'invoice.updated', id, fields });
  }
  for (const id of before.keys()) if (!after.has(id)) events.push({ type: 'invoice.deleted', id });
  return events;
}

// ---------- AP 3-way match: invoice vs purchase order vs receipts ----------

export type ExceptionKind = 'vendor_mismatch' | 'header_mismatch' | 'not_on_po' | 'price_variance' | 'qty_exceeds_received';
export interface MatchException { kind: ExceptionKind; costCode?: string; detail: string }
export interface MatchResult { status: 'matched' | 'exception' | 'no_po'; exceptions: MatchException[] }

const usd = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

// ponytail: checks each invoice alone; billed-to-date vs received across invoices needs invoice history per PO line.
export function threeWayMatch(inv: Invoice, pos: PurchaseOrder[], receipts: Receipt[], priceTolerance = 0.02): MatchResult {
  const po = pos.find(p => p.number === inv.poNumber);
  if (!po) return { status: 'no_po', exceptions: [] };

  const ex: MatchException[] = [];
  if (vendorKey(po.vendor) !== vendorKey(inv.vendor)) ex.push({ kind: 'vendor_mismatch', detail: `PO is for ${po.vendor}` });

  const sum = lineTotal(inv.lines);
  if (Math.abs(sum - inv.amount) > 1) ex.push({ kind: 'header_mismatch', detail: `lines total ${usd(sum)}, invoice says ${usd(inv.amount)}` });

  for (const line of inv.lines) {
    const poLine = po.lines.find(l => l.costCode === line.costCode);
    if (!poLine) { ex.push({ kind: 'not_on_po', costCode: line.costCode, detail: `${line.description} is not on ${po.number}` }); continue; }

    const variance = (line.unitPrice - poLine.unitPrice) / poLine.unitPrice;
    if (Math.abs(variance) > priceTolerance)
      ex.push({ kind: 'price_variance', costCode: line.costCode, detail: `billed ${usd(line.unitPrice)}/unit vs PO ${usd(poLine.unitPrice)} (${(variance * 100).toFixed(1)}%)` });

    const received = receipts.filter(r => r.poNumber === po.number && r.costCode === line.costCode).reduce((s, r) => s + r.qtyReceived, 0);
    if (line.qty > received)
      ex.push({ kind: 'qty_exceeds_received', costCode: line.costCode, detail: `billed ${line.qty}, only ${received} received` });
  }
  return { status: ex.length ? 'exception' : 'matched', exceptions: ex };
}

export function unify(legacy: LegacyDb, cloud: CloudInvoice[], csv: string, csvAt: string) {
  const l = fromLegacySql(legacy);
  return { invoices: [...l.invoices, ...fromCloudJson(cloud), ...fromCsv(csv, csvAt)], pos: l.pos, receipts: l.receipts };
}
