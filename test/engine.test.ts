import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cloudJson, csvExport, csvExportedAt, legacySql } from '../src/data.ts';
import { costCode, diff, filterInvoices, jobNumber, paginate, parseCsv, threeWayMatch, toCents, unify, vendorKey } from '../src/engine.ts';

const { invoices, pos, receipts } = unify(legacySql, cloudJson, csvExport, csvExportedAt);
const byNumber = (n: string) => invoices.find(i => i.number === n)!;

test('normalizers agree across source formats', () => {
  assert.equal(jobNumber('24118'), '24-118');
  assert.equal(jobNumber('Job 24-118'), '24-118');
  assert.equal(costCode('033000'), '03-3000');
  assert.equal(costCode('03 30 00'), '03-3000');
  assert.equal(toCents('$1,180.00'), 118000);
  assert.equal(toCents(4.1), 410);
  assert.equal(vendorKey('ACME CONCRETE INC   '), vendorKey('Acme Concrete, Inc.'));
});

test('csv parser keeps commas inside quotes', () => {
  assert.equal(parseCsv(csvExport)[0]['Unit Price'], '$1,180.00');
});

test('all three sources land in one model', () => {
  assert.equal(invoices.length, 13);
  assert.deepEqual(new Set(invoices.map(i => i.source)), new Set(['legacy-sql', 'cloud-json', 'csv-export']));
  const csvMulti = byNumber('N-88213');
  assert.equal(csvMulti.lines.length, 2);
  assert.equal(csvMulti.retainage, 0);
  assert.equal(byNumber('4471').retainage, 482500);
  assert.equal(byNumber('B-9930').retainage, 930000);
});

test('one filter works on every source', () => {
  const acme = filterInvoices(invoices, { vendor: 'acme concrete' });
  assert.deepEqual(acme.map(i => i.source).sort(), ['csv-export', 'legacy-sql']);
  assert.equal(filterInvoices(invoices, { jobNumber: '24131' }).length, 3);
  assert.ok(filterInvoices(invoices, { minAmount: 8_000_000 }).every(i => i.amount >= 8_000_000));
});

test('cursor pagination walks every record exactly once', () => {
  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const page = paginate(invoices, 5, cursor);
    seen.push(...page.data.map(i => i.id));
    cursor = page.nextCursor;
  } while (cursor);
  assert.equal(seen.length, invoices.length);
  assert.equal(new Set(seen).size, invoices.length);
});

test('3-way match catches each exception type', () => {
  const kinds = (n: string) => threeWayMatch(byNumber(n), pos, receipts).exceptions.map(e => e.kind);
  assert.equal(threeWayMatch(byNumber('4471'), pos, receipts).status, 'matched');
  assert.deepEqual(kinds('4472'), ['price_variance']);
  assert.deepEqual(kinds('RE-1187'), ['qty_exceeds_received']);
  assert.deepEqual(kinds('SH-0042'), ['not_on_po']);
  assert.deepEqual(kinds('A-5012'), ['header_mismatch']);
  assert.equal(threeWayMatch(byNumber('SH-0043'), pos, receipts).status, 'no_po');
});

test('polling diff emits webhook-style events', () => {
  const next = structuredClone(legacySql);
  next.APINV[0].STATUS = 'P';
  next.APINV.push({ ...next.APINV[0], INV_NO: '  4475', STATUS: 'O' });
  next.APINV.splice(2, 1);
  const after = unify(next, cloudJson, csvExport, csvExportedAt).invoices;
  assert.deepEqual(diff(invoices, after), [
    { type: 'invoice.updated', id: 'legacy-sql:4471', fields: ['status'] },
    { type: 'invoice.created', id: 'legacy-sql:4475' },
    { type: 'invoice.deleted', id: 'legacy-sql:4473' },
  ]);
});
