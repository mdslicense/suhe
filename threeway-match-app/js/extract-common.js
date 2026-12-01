// Shared extraction logic: turns a grid of rows (from Excel or PDF) into line items.
// A row is an array of cells: {text, raw, conf (0-100)}.
window.TWM = window.TWM || {};

TWM.extract = TWM.extract || {};

(function (X) {
  const N = TWM.norm;

  // Folder convention first (intake/PV/...), then file name token, then document title text.
  X.detectDocType = function (path, text) {
    const parts = String(path || '').split(/[\\/]/);
    for (let i = parts.length - 2; i >= 0; i--) {
      const p = parts[i].toUpperCase();
      if (p === 'PR' || p === 'PO' || p === 'PV') return p;
    }
    const name = parts[parts.length - 1] || '';
    const m = name.match(/(?:^|[^A-Za-z])(PR|PO|PV)(?=[^A-Za-z]|$)/i);
    if (m) return m[1].toUpperCase();
    const t = N.label(text || '').slice(0, 3000);
    if (/payment voucher|bukti pembayaran/.test(t)) return 'PV';
    if (/purchase order|pesanan pembelian/.test(t)) return 'PO';
    if (/purchase request|purchase requisition|permintaan pembelian/.test(t)) return 'PR';
    return null;
  };

  function labelIndex(docType) {
    const idx = {};
    const add = (labels, field) => labels.forEach((l) => { if (!(l in idx)) idx[l] = field; });
    add(TWM.docNoLabels(docType), 'docNo');
    if (TWM.PRIOR_DOC[docType]) add(TWM.docNoLabels(TWM.PRIOR_DOC[docType]), 'linkNo');
    add(TWM.genericDocNoLabels, 'docNo');
    add(TWM.dateLabelsFor(docType), 'date');
    for (const f of Object.keys(TWM.COLUMN_SYNONYMS)) if (f !== 'date') add(TWM.COLUMN_SYNONYMS[f], f);
    return idx;
  }
  X.labelIndex = labelIndex;

  // Map a candidate header row to {field: columnIndex}. Valid if it has qty and an item identifier.
  X.mapHeader = function (row, idx) {
    const map = {};
    row.forEach((c, i) => {
      const f = idx[N.label(c.text)];
      if (f && !(f in map)) map[f] = i;
    });
    const ok = 'qty' in map && ('itemCode' in map || 'desc' in map) && Object.keys(map).length >= 3;
    return ok ? map : null;
  };

  // Header fields above the table: "PO No: PO-001" in one cell, or label cell followed by value cell.
  X.scanHeaderFields = function (rows, idx) {
    const out = {};
    const conf = {};
    const wanted = ['docNo', 'linkNo', 'supplier', 'currency', 'date'];
    for (const row of rows) {
      for (let i = 0; i < row.length; i++) {
        const cell = row[i];
        const text = String(cell.text || '');
        let field = null, value = null, vconf = cell.conf;
        const colon = text.match(/^\s*([^:]{1,40}?)\s*[:#]\s*(.+)$/);
        if (colon && idx[N.label(colon[1])]) {
          field = idx[N.label(colon[1])];
          value = colon[2].trim();
        } else if (idx[N.label(text)]) {
          field = idx[N.label(text)];
          for (let j = i + 1; j < row.length; j++) {
            const t = String(row[j].text || '').replace(/^[:#\s]+/, '').trim();
            if (t) { value = row[j].raw instanceof Date ? row[j].raw : t; vconf = row[j].conf; break; }
          }
        }
        if (field && wanted.includes(field) && value != null && value !== '' && !(field in out)) {
          out[field] = value;
          conf[field] = vconf;
        }
      }
    }
    return { values: out, conf };
  };

  const SKIP_ROW = /^(total|grand total|sub ?total|jumlah total|terbilang|say|ppn|vat|tax|discount|diskon)\b/;

  // Build line items from rows below the header.
  X.buildLines = function (rows, headerIdx, colMap, header, ctx) {
    const lines = [];
    const idx = ctx.labelIdx;
    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row || !row.length) continue;
      if (X.mapHeader(row, idx)) continue; // repeated header (multi-page PDF)
      const cell = (f) => (colMap[f] != null ? row[colMap[f]] : null);
      const txt = (f) => { const c = cell(f); return c ? String(c.text == null ? '' : c.text).trim() : ''; };
      const code = txt('itemCode'), desc = txt('desc');
      const firstText = N.label(row.map((c) => c.text).filter(Boolean)[0] || '');
      if (SKIP_ROW.test(firstText) || SKIP_ROW.test(N.label(desc)) || SKIP_ROW.test(N.label(code))) continue;
      const nums = {};
      let anyNum = false;
      for (const f of ['qty', 'price', 'value']) {
        const c = cell(f);
        const p = N.number(c ? (typeof c.raw === 'number' ? c.raw : c.text) : null);
        nums[f] = { value: p.value, conf: c ? (p.ambiguous ? Math.min(c.conf, 60) : c.conf) : 0, ambiguous: p.ambiguous };
        if (p.value != null) anyNum = true;
      }
      if (!(code || desc) || !anyNum) continue;

      const hv = (f) => {
        const c = cell(f);
        if (c && String(c.text || '').trim() !== '') return { v: c.raw instanceof Date ? c.raw : String(c.text).trim(), conf: c.conf };
        if (header.values[f] != null) return { v: header.values[f], conf: header.conf[f] };
        return { v: '', conf: 0 };
      };
      const docNo = hv('docNo'), linkNo = hv('linkNo'), supplier = hv('supplier'), currency = hv('currency'),
        date = hv('date'), uomC = cell('uom'), catC = cell('category');
      const codeC = cell('itemCode'), descC = cell('desc');

      const line = {
        docType: ctx.docType,
        docNo: N.docNo(docNo.v),
        linkNo: N.docNo(linkNo.v),
        supplier: String(supplier.v || '').trim(),
        currency: N.key(currency.v),
        date: N.date(date.v),
        itemCode: N.key(code),
        desc: desc,
        category: catC ? String(catC.text || '').trim() : '',
        qty: nums.qty.value,
        uomRaw: uomC ? String(uomC.text || '').trim() : '',
        price: nums.price.value,
        value: nums.value.value,
        source: { file: ctx.fileName, loc: ctx.locFor(r, row) },
        conf: {
          docNo: docNo.v ? docNo.conf : 0,
          item: Math.max(code ? (codeC ? codeC.conf : 0) : 0, desc ? (descC ? descC.conf : 0) : 0),
          qty: nums.qty.value == null ? 0 : nums.qty.conf,
          uom: uomC && String(uomC.text || '').trim() ? uomC.conf : 0,
          price: nums.price.value == null ? (ctx.docType === 'PR' ? 100 : 0) : nums.price.conf,
          value: nums.value.value == null ? (ctx.docType === 'PR' ? 100 : 0) : nums.value.conf,
          currency: currency.v ? currency.conf : (ctx.docType === 'PR' ? 100 : 0),
        },
        notes: [],
      };
      for (const f of ['qty', 'price', 'value']) if (nums[f].ambiguous) line.notes.push(f + ' "' + (cell(f).text) + '" could be read two ways');
      lines.push(line);
    }
    return lines;
  };

  // Full pipeline for one grid (sheet or PDF): find header row, header fields, lines.
  X.parseGrid = function (rows, ctx) {
    const idx = X.labelIndex(ctx.docType);
    ctx.labelIdx = idx;
    let headerIdx = -1, colMap = null;
    for (let r = 0; r < Math.min(rows.length, 80); r++) {
      const m = X.mapHeader(rows[r] || [], idx);
      if (m) { headerIdx = r; colMap = m; break; }
    }
    if (headerIdx < 0) return { lines: [], warning: 'No line-item table header found (need columns like Item code/Description, Qty, UoM).' };
    const header = X.scanHeaderFields(rows.slice(0, headerIdx).concat(rows.slice(headerIdx + 1).filter((row) => !row.some((c) => typeof c.raw === 'number'))), idx);
    const lines = X.buildLines(rows, headerIdx, colMap, header, ctx);
    return { lines, warning: lines.length ? null : 'Table header found but no line items under it.' };
  };
})(TWM.extract);
