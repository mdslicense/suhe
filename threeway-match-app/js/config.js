// Default configuration. Users edit aliases, categories and thresholds in the Settings tab;
// those edits are saved in the browser and override these defaults.
window.TWM = window.TWM || {};

TWM.DEFAULTS = {
  // OCR words below this confidence (0-100) send the field to the manual review queue.
  confidenceThreshold: 80,
  // Decimal places used for the "exact to the currency's decimal places" value check (FR-4).
  currencyDecimals: { IDR: 2, USD: 2, SGD: 2, EUR: 2, JPY: 0 },
  defaultDecimals: 2,
  // alias -> canonical UoM. Owned by Procurement (PRD risk table).
  uomAliases: {
    PCS: ['pcs', 'pc', 'piece', 'pieces', 'ea', 'each', 'unit', 'units', 'buah', 'bh'],
    BOX: ['box', 'boxes', 'bx', 'dus', 'kotak'],
    CTN: ['ctn', 'carton', 'cartons', 'karton'],
    PACK: ['pack', 'pk', 'pck', 'pak'],
    SET: ['set', 'sets'],
    KG: ['kg', 'kgs', 'kilogram', 'kilograms'],
    LTR: ['l', 'ltr', 'liter', 'litre', 'liters'],
    M: ['m', 'mtr', 'meter', 'metre'],
    ROLL: ['roll', 'rolls', 'rol'],
    DOZ: ['doz', 'dozen', 'lusin'],
    REAM: ['ream', 'rim'],
    LOT: ['lot', 'ls', 'lumpsum', 'lump sum'],
  },
  // item code -> category, for the dashboard "by category" view.
  itemCategories: {},
};

// Column / label synonyms. Compared after normalizeLabel(): lower case, punctuation -> space.
TWM.COLUMN_SYNONYMS = {
  itemCode: ['item code', 'code', 'item no', 'item number', 'sku', 'material', 'material code', 'material no',
    'kode', 'kode barang', 'kode item', 'article', 'article no', 'part no', 'part number', 'product code'],
  desc: ['description', 'item description', 'item', 'item name', 'nama barang', 'nama item', 'deskripsi',
    'product', 'product name', 'uraian', 'keterangan', 'goods', 'service'],
  qty: ['qty', 'quantity', 'jumlah', 'kuantitas', 'qty ordered', 'qty paid', 'qty requested', 'order qty',
    'quantity ordered', 'quantity paid', 'quantity requested', 'kuantum', 'banyaknya'],
  uom: ['uom', 'unit', 'unit of measure', 'satuan', 'uom code', 'unit measure', 'measure'],
  price: ['unit price', 'price', 'harga', 'harga satuan', 'rate', 'unit cost', 'price per unit', 'unit rate'],
  value: ['line value', 'amount', 'total', 'line total', 'value', 'jumlah harga', 'total harga', 'nilai',
    'subtotal', 'sub total', 'extended price', 'net amount', 'line amount', 'total amount'],
  supplier: ['supplier', 'vendor', 'supplier name', 'vendor name', 'pemasok', 'nama supplier', 'payee'],
  currency: ['currency', 'curr', 'ccy', 'mata uang', 'cur'],
  date: ['date', 'document date', 'doc date', 'tanggal', 'tgl'],
  category: ['category', 'kategori', 'item category'],
};

TWM.DOC_NAMES = {
  PR: ['pr', 'purchase request', 'purchase requisition', 'permintaan pembelian'],
  PO: ['po', 'purchase order', 'pesanan pembelian'],
  PV: ['pv', 'payment voucher', 'voucher', 'bukti pembayaran'],
};
TWM.PRIOR_DOC = { PR: null, PO: 'PR', PV: 'PO' };
TWM.NO_SUFFIXES = ['no', 'number', 'nr', 'nomor', 'num', 'ref', 'reference', 'id', ''];

// Labels for "<doc> number" for a given doc type, e.g. PO -> ['po no','po number','purchase order no',...]
TWM.docNoLabels = function (type) {
  const out = [];
  for (const name of TWM.DOC_NAMES[type]) {
    for (const s of TWM.NO_SUFFIXES) {
      out.push((name + ' ' + s).trim());
      if (s) out.push((s + ' ' + name).trim());
    }
  }
  return out;
};
TWM.genericDocNoLabels = ['document no', 'document number', 'doc no', 'doc number', 'no dokumen', 'nomor dokumen'];
TWM.dateLabelsFor = function (type) {
  return TWM.COLUMN_SYNONYMS.date.concat(TWM.DOC_NAMES[type].map((n) => n + ' date'));
};

TWM.EXCEPTION_TYPES = [
  'Quantity mismatch', 'UoM mismatch', 'Price mismatch', 'Value mismatch', 'Currency mismatch',
  'Missing PR', 'Missing PO', 'Missing line', 'Duplicate payment', 'Extraction needs review',
];
TWM.STATUSES = ['Open', 'Under review', 'Resolved'];
