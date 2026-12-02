// Mock data only. Three sources shaped like the systems contractors actually run:
// an on-prem accounting DB export, a modern cloud JSON API, and a spreadsheet CSV.

export interface LegacyDb {
  APVEND: { VEND_CODE: string; VEND_NAME: string }[];
  APINV: {
    INV_NO: string; VEND_CODE: string; JOB_NO: string; PO_NO: string;
    INV_AMT: string; RET_PCT: string; INV_DATE: string; STATUS: string; MOD_TS: string;
  }[];
  APLINE: { INV_NO: string; COST_CODE: string; DESCR: string; QTY: string; UNIT_COST: string }[];
  POHDR: { PO_NO: string; VEND_CODE: string; JOB_NO: string }[];
  POLINE: { PO_NO: string; COST_CODE: string; DESCR: string; QTY: string; UNIT_COST: string }[];
  RECEIPT: { PO_NO: string; COST_CODE: string; QTY_RCVD: string }[];
}

export interface CloudInvoice {
  id: string;
  docNumber: string;
  vendor: { id: string; displayName: string };
  project: { code: string };
  purchaseOrder: string | null;
  txnDate: string;
  totalAmt: number;
  retainageAmt: number;
  status: 'Open' | 'Approved' | 'Paid' | 'Voided';
  lines: { costCode: string; description: string; quantity: number; unitAmount: number }[];
  meta: { lastUpdated: string };
}

export const legacySql: LegacyDb = {
  APVEND: [
    { VEND_CODE: 'ACME01', VEND_NAME: 'ACME CONCRETE INC   ' },
    { VEND_CODE: 'BAYST2', VEND_NAME: 'BAY STEEL ERECTORS  ' },
    { VEND_CODE: 'RIDGE1', VEND_NAME: 'RIDGELINE ELECTRIC LLC' },
    { VEND_CODE: 'SUMMT1', VEND_NAME: 'SUMMIT HVAC         ' },
    { VEND_CODE: 'DELTA3', VEND_NAME: 'DELTA PLUMBING CO   ' },
    { VEND_CODE: 'NGLUM1', VEND_NAME: 'NORTHGATE LUMBER    ' },
  ],
  APINV: [
    { INV_NO: '  4471', VEND_CODE: 'ACME01', JOB_NO: '24-118', PO_NO: 'PO-2201', INV_AMT: '48250.00', RET_PCT: '10.00', INV_DATE: '20261002', STATUS: 'O', MOD_TS: '20261020153000' },
    { INV_NO: '  4472', VEND_CODE: 'BAYST2', JOB_NO: '24-118', PO_NO: 'PO-2202', INV_AMT: '129600.00', RET_PCT: '10.00', INV_DATE: '20261006', STATUS: 'O', MOD_TS: '20261018091500' },
    { INV_NO: '  4473', VEND_CODE: 'DELTA3', JOB_NO: '25-007', PO_NO: 'PO-2205', INV_AMT: '2310.00', RET_PCT: '5.00', INV_DATE: '20261009', STATUS: 'A', MOD_TS: '20261016110000' },
    { INV_NO: '  4474', VEND_CODE: 'NGLUM1', JOB_NO: '25-007', PO_NO: 'PO-2206', INV_AMT: '3540.00', RET_PCT: '0.00', INV_DATE: '20260928', STATUS: 'P', MOD_TS: '20261012140500' },
  ],
  APLINE: [
    { INV_NO: '  4471', COST_CODE: '033000', DESCR: 'CIP CONCRETE L2 DECK', QTY: '193.00', UNIT_COST: '250.00' },
    { INV_NO: '  4472', COST_CODE: '051200', DESCR: 'STRUCT STEEL GRID C-F', QTY: '40.00', UNIT_COST: '3240.00' },
    { INV_NO: '  4473', COST_CODE: '221100', DESCR: 'DOMESTIC WATER PIPING', QTY: '60.00', UNIT_COST: '38.50' },
    { INV_NO: '  4474', COST_CODE: '061000', DESCR: 'FRAMING LUMBER', QTY: '3.00', UNIT_COST: '1180.00' },
  ],
  POHDR: [
    { PO_NO: 'PO-2201', VEND_CODE: 'ACME01', JOB_NO: '24-118' },
    { PO_NO: 'PO-2202', VEND_CODE: 'BAYST2', JOB_NO: '24-118' },
    { PO_NO: 'PO-2203', VEND_CODE: 'RIDGE1', JOB_NO: '24-131' },
    { PO_NO: 'PO-2204', VEND_CODE: 'SUMMT1', JOB_NO: '25-007' },
    { PO_NO: 'PO-2205', VEND_CODE: 'DELTA3', JOB_NO: '25-007' },
    { PO_NO: 'PO-2206', VEND_CODE: 'NGLUM1', JOB_NO: '25-007' },
  ],
  POLINE: [
    { PO_NO: 'PO-2201', COST_CODE: '033000', DESCR: 'CAST-IN-PLACE CONCRETE (CY)', QTY: '400.00', UNIT_COST: '250.00' },
    { PO_NO: 'PO-2202', COST_CODE: '051200', DESCR: 'STRUCTURAL STEEL (TN)', QTY: '120.00', UNIT_COST: '3100.00' },
    { PO_NO: 'PO-2203', COST_CODE: '260500', DESCR: 'ELECTRICAL ROUGH-IN (LS)', QTY: '1.00', UNIT_COST: '85000.00' },
    { PO_NO: 'PO-2203', COST_CODE: '260519', DESCR: 'BUILDING WIRE (LF)', QTY: '12000.00', UNIT_COST: '4.10' },
    { PO_NO: 'PO-2204', COST_CODE: '230500', DESCR: 'ROOFTOP UNITS (EA)', QTY: '2.00', UNIT_COST: '41500.00' },
    { PO_NO: 'PO-2205', COST_CODE: '221100', DESCR: 'DOMESTIC WATER PIPING (LF)', QTY: '1000.00', UNIT_COST: '38.50' },
    { PO_NO: 'PO-2206', COST_CODE: '061000', DESCR: 'FRAMING LUMBER (MBF)', QTY: '10.00', UNIT_COST: '1180.00' },
    { PO_NO: 'PO-2206', COST_CODE: '061600', DESCR: 'SHEATHING (SHT)', QTY: '500.00', UNIT_COST: '32.75' },
  ],
  RECEIPT: [
    { PO_NO: 'PO-2201', COST_CODE: '033000', QTY_RCVD: '243.00' },
    { PO_NO: 'PO-2202', COST_CODE: '051200', QTY_RCVD: '120.00' },
    { PO_NO: 'PO-2203', COST_CODE: '260500', QTY_RCVD: '1.00' },
    { PO_NO: 'PO-2203', COST_CODE: '260519', QTY_RCVD: '8000.00' },
    { PO_NO: 'PO-2204', COST_CODE: '230500', QTY_RCVD: '2.00' },
    { PO_NO: 'PO-2205', COST_CODE: '221100', QTY_RCVD: '700.00' },
    { PO_NO: 'PO-2206', COST_CODE: '061000', QTY_RCVD: '6.00' },
    { PO_NO: 'PO-2206', COST_CODE: '061600', QTY_RCVD: '220.00' },
  ],
};

export const cloudJson: CloudInvoice[] = [
  {
    id: '1187', docNumber: 'RE-1187',
    vendor: { id: '58', displayName: 'Ridgeline Electric, LLC' },
    project: { code: '24131' }, purchaseOrder: 'PO-2203', txnDate: '2026-10-05',
    totalAmt: 38950, retainageAmt: 3895, status: 'Open',
    lines: [{ costCode: '26 05 19', description: 'Building wire, levels 1-3', quantity: 9500, unitAmount: 4.1 }],
    meta: { lastUpdated: '2026-10-19T17:02:11Z' },
  },
  {
    id: '1190', docNumber: 'RE-1190',
    vendor: { id: '58', displayName: 'Ridgeline Electric, LLC' },
    project: { code: '24131' }, purchaseOrder: 'PO-2203', txnDate: '2026-10-11',
    totalAmt: 85000, retainageAmt: 8500, status: 'Approved',
    lines: [{ costCode: '26 05 00', description: 'Electrical rough-in', quantity: 1, unitAmount: 85000 }],
    meta: { lastUpdated: '2026-10-20T08:45:00Z' },
  },
  {
    id: '2042', docNumber: 'SH-0042',
    vendor: { id: '71', displayName: 'Summit HVAC' },
    project: { code: '25007' }, purchaseOrder: 'PO-2204', txnDate: '2026-10-08',
    totalAmt: 89200, retainageAmt: 8920, status: 'Open',
    lines: [
      { costCode: '23 05 00', description: 'Rooftop units RTU-1, RTU-2', quantity: 2, unitAmount: 41500 },
      { costCode: '23 31 00', description: 'Ductwork, mech room', quantity: 1, unitAmount: 6200 },
    ],
    meta: { lastUpdated: '2026-10-17T12:30:00Z' },
  },
  {
    id: '2043', docNumber: 'SH-0043',
    vendor: { id: '71', displayName: 'Summit HVAC' },
    project: { code: '25007' }, purchaseOrder: null, txnDate: '2026-10-14',
    totalAmt: 1450, retainageAmt: 0, status: 'Open',
    lines: [{ costCode: '23 05 00', description: 'Service call, RTU-2 startup', quantity: 1, unitAmount: 1450 }],
    meta: { lastUpdated: '2026-10-14T16:10:00Z' },
  },
  {
    id: '3301', docNumber: 'DP-301',
    vendor: { id: '12', displayName: 'Delta Plumbing Co.' },
    project: { code: '25007' }, purchaseOrder: 'PO-2205', txnDate: '2026-09-30',
    totalAmt: 24640, retainageAmt: 1232, status: 'Paid',
    lines: [{ costCode: '22 11 00', description: 'Domestic water piping', quantity: 640, unitAmount: 38.5 }],
    meta: { lastUpdated: '2026-10-10T10:00:00Z' },
  },
];

export const csvExportedAt = '2026-10-21T09:00:00Z';

// One row per invoice line; invoices span rows. Money is formatted text.
export const csvExport = `Invoice #,Vendor,Job,PO,Cost Code,Description,Qty,Unit Price,Invoice Total,Retention,Date,Status
N-88213,Northgate Lumber,Job 25-007,PO-2206,06-1000,Framing lumber,3,"$1,180.00","$10,745.00",0%,10/07/2026,Open
N-88213,Northgate Lumber,Job 25-007,PO-2206,06-1600,Sheathing,220,$32.75,"$10,745.00",0%,10/07/2026,Open
A-5012,"Acme Concrete, Inc.",Job 24-118,PO-2201,03-3000,CIP concrete L3 deck,50,$250.00,"$12,750.00","$1,275.00",10/12/2026,Approved for Payment
B-9930,Bay Steel Erectors,Job 24-118,PO-2202,05-1200,Structural steel grid G-K,30,"$3,100.00","$93,000.00",10%,10/13/2026,Open
R-1199,Ridgeline Electric,Job 24-131,PO-2203,26-0519,Building wire (credit rebill),100,$4.10,$410.00,0%,09/26/2026,Void`;
