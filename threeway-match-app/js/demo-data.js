// Demo data: realistic PR/PO/PV sets with one seeded error of each exception type, plus
// generators for real sample files (Excel, text PDF, scanned-image PDF) to try the upload path.
window.TWM = window.TWM || {};

TWM.demo = (function () {
  const SUPPLIERS = ['PT Sumber Kertas', 'PT Prima Elektrik', 'CV Bersih Jaya', 'PT Nusantara Packaging',
    'PT Cahaya Lighting', 'CV Mitra Office'];
  const ITEMS = [
    { code: 'PAP-A4-80', desc: 'A4 Copy Paper 80gsm', uom: 'REAM', alt: 'Rim', price: 52000, cat: 'Office supplies' },
    { code: 'PEN-BLK-12', desc: 'Ballpoint Pen Black', uom: 'BOX', alt: 'bx', price: 24000, cat: 'Office supplies' },
    { code: 'TNR-HP-85A', desc: 'Toner Cartridge 85A', uom: 'PCS', alt: 'piece', price: 685000, cat: 'IT equipment' },
    { code: 'MSE-USB-01', desc: 'USB Optical Mouse', uom: 'PCS', alt: 'pc', price: 89000, cat: 'IT equipment' },
    { code: 'LED-T8-18W', desc: 'LED Tube T8 18W', uom: 'PCS', alt: 'Pcs', price: 45500, cat: 'Electrical' },
    { code: 'CBL-NYM-2X', desc: 'Cable NYM 2x1.5mm', uom: 'ROLL', alt: 'rol', price: 410000, cat: 'Electrical' },
    { code: 'CLN-FLR-5L', desc: 'Floor Cleaner 5L', uom: 'CTN', alt: 'carton', price: 210000, cat: 'Cleaning' },
    { code: 'TIS-ROL-24', desc: 'Toilet Tissue Roll', uom: 'PACK', alt: 'pk', price: 63000, cat: 'Cleaning' },
    { code: 'BOX-SHP-M', desc: 'Shipping Box Medium', uom: 'PCS', alt: 'each', price: 7250, cat: 'Packaging' },
    { code: 'TAPE-48MM', desc: 'Packing Tape 48mm', uom: 'ROLL', alt: 'Roll', price: 11500, cat: 'Packaging' },
    { code: 'GLV-NTR-M', desc: 'Nitrile Gloves M', uom: 'BOX', alt: 'Box', price: 98000, cat: 'Cleaning' },
    { code: 'HDMI-2M', desc: 'HDMI Cable 2m', uom: 'PCS', alt: 'unit', price: 55000, cat: 'IT equipment' },
  ];

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const pad = (n) => String(n).padStart(4, '0');
  function addDays(iso, d) { const x = new Date(iso + 'T00:00:00'); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); }

  function line(docType, doc, it, qty, opts) {
    opts = opts || {};
    const price = opts.price != null ? opts.price : it.price;
    return {
      docType, docNo: doc.docNo, linkNo: doc.linkNo || '', supplier: doc.supplier, currency: opts.currency || doc.currency,
      date: doc.date, itemCode: it.code, desc: it.desc, category: it.cat, qty,
      uomRaw: opts.uom || it.uom, price: opts.noPrice ? null : price,
      value: opts.value != null ? opts.value : (opts.noPrice ? null : qty * price),
      source: { file: doc.docNo + '.xlsx', loc: 'row ' + (10 + (opts.row || 0)) },
      conf: Object.assign({ docNo: 100, item: 100, qty: 100, uom: 100, price: 100, value: 100, currency: 100 }, opts.conf || {}),
      notes: [],
    };
  }

  // Returns {docs: [{docType, docNo, linkNo, supplier, currency, date, lines}], seeded: [...] }
  function generate(cleanSets, seed) {
    const r = rng(seed || 7);
    const pick = (a) => a[Math.floor(r() * a.length)];
    const docs = [];
    const seeded = [];
    let n = 0;
    const baseDate = '2026-11-02';

    function makeSet(mutate) {
      n++;
      const prNo = 'PR-2026-' + pad(n), poNo = 'PO-2026-' + pad(n), pvNo = 'PV-2026-' + pad(n);
      const supplier = SUPPLIERS[n % SUPPLIERS.length];
      const date = addDays(baseDate, n % 20);
      const items = [];
      const count = 2 + Math.floor(r() * 3);
      while (items.length < count) { const it = pick(ITEMS); if (!items.includes(it)) items.push(it); }
      const qtys = items.map(() => 1 + Math.floor(r() * 40));
      const pr = { docType: 'PR', docNo: prNo, linkNo: '', supplier: '', currency: 'IDR', date };
      const po = { docType: 'PO', docNo: poNo, linkNo: prNo, supplier, currency: 'IDR', date: addDays(date, 2) };
      const pv = { docType: 'PV', docNo: pvNo, linkNo: poNo, supplier, currency: 'IDR', date: addDays(date, 9) };
      pr.lines = items.map((it, i) => line('PR', pr, it, qtys[i], { row: i }));
      po.lines = items.map((it, i) => line('PO', po, it, qtys[i], { row: i }));
      // PV uses alias spellings of the same unit (PCS vs "piece") to prove alias normalization.
      pv.lines = items.map((it, i) => line('PV', pv, it, qtys[i], { row: i, uom: it.alt }));
      const set = { pr, po, pv, items, extra: [] };
      if (mutate) mutate(set);
      [set.pr, set.po, set.pv].concat(set.extra).forEach((d) => { if (d) docs.push(d); });
      return set;
    }

    for (let i = 0; i < cleanSets; i++) makeSet();

    // One seeded error of each type.
    makeSet((s) => { const l = s.pv.lines[0]; l.qty = l.qty > 2 ? l.qty - 2 : l.qty + 2; l.value = l.qty * l.price;
      seeded.push({ type: 'Quantity mismatch', pvNo: s.pv.docNo, itemCode: l.itemCode }); });
    makeSet((s) => { const l = s.pv.lines[0]; l.uomRaw = s.items[0].uom === 'PCS' ? 'BOX' : 'PCS';
      seeded.push({ type: 'UoM mismatch', pvNo: s.pv.docNo, itemCode: l.itemCode }); });
    makeSet((s) => { const l = s.pv.lines[1]; l.price += 500; l.value = l.qty * l.price;
      seeded.push({ type: 'Price mismatch', pvNo: s.pv.docNo, itemCode: l.itemCode }); });
    makeSet((s) => { const l = s.pv.lines[0]; l.value += 1000;
      seeded.push({ type: 'Value mismatch', pvNo: s.pv.docNo, itemCode: l.itemCode }); });
    makeSet((s) => { s.pv.currency = 'USD'; s.pv.lines.forEach((l) => { l.currency = 'USD'; });
      seeded.push({ type: 'Currency mismatch', pvNo: s.pv.docNo, itemCode: s.pv.lines[0].itemCode }); });
    makeSet((s) => { s.pv.linkNo = 'PO-2026-9999'; s.pv.lines.forEach((l) => { l.linkNo = 'PO-2026-9999'; });
      seeded.push({ type: 'Missing PO', pvNo: s.pv.docNo }); });
    makeSet((s) => { s.pr = null; s.po.linkNo = 'PR-2026-9998'; s.po.lines.forEach((l) => { l.linkNo = 'PR-2026-9998'; });
      seeded.push({ type: 'Missing PR', poNo: s.po.docNo }); });
    makeSet((s) => { const it = ITEMS.find((x) => !s.items.includes(x));
      s.pv.lines.push(line('PV', s.pv, it, 5, { row: 9 }));
      seeded.push({ type: 'Missing line', pvNo: s.pv.docNo, itemCode: it.code }); });
    makeSet((s) => {
      const pv2 = { docType: 'PV', docNo: s.pv.docNo.replace('PV-2026-', 'PV-2026-D'), linkNo: s.po.docNo, supplier: s.po.supplier,
        currency: 'IDR', date: addDays(s.pv.date, 6) };
      pv2.lines = s.items.map((it, i) => line('PV', pv2, it, s.po.lines[i].qty, { row: i }));
      s.extra.push(pv2);
      seeded.push({ type: 'Duplicate payment', pvNo: pv2.docNo, itemCode: s.items[0].code });
    });
    makeSet((s) => { const l = s.pr.lines[0]; l.qty += 3; l.value = l.qty * l.price;
      seeded.push({ type: 'Quantity mismatch', poNo: s.po.docNo, prNo: s.pr.docNo, itemCode: l.itemCode }); });
    makeSet((s) => { const l = s.pv.lines[0]; l.conf.qty = 55;
      seeded.push({ type: 'Extraction needs review', pvNo: s.pv.docNo, itemCode: l.itemCode }); });

    return { docs, seeded };
  }

  // Wrap generated docs as "files" the matcher understands (one file per document).
  function asFiles(docs, uploadedAt) {
    return docs.map((d) => ({
      name: d.docNo + ' (demo).xlsx', kind: 'demo', docType: d.docType, uploadedAt: uploadedAt || new Date().toISOString(),
      lines: d.lines.map((l) => Object.assign({}, l, { source: { file: d.docNo + ' (demo).xlsx', loc: l.source.loc } })),
      warnings: [],
    }));
  }

  // ---------- Real sample files ----------
  const TITLES = { PR: 'PURCHASE REQUEST', PO: 'PURCHASE ORDER', PV: 'PAYMENT VOUCHER' };
  function headerPairs(d) {
    const p = [[d.docType + ' No', d.docNo]];
    if (d.docType !== 'PR') p.push([TWM.PRIOR_DOC[d.docType] + ' No', d.linkNo]);
    p.push(['Supplier', d.supplier || '-'], ['Date', d.date], ['Currency', d.currency]);
    return p;
  }
  const COLS = ['No', 'Item Code', 'Description', 'Qty', 'UoM', 'Unit Price', 'Amount'];
  function rowsOf(d) {
    return d.lines.map((l, i) => [i + 1, l.itemCode, l.desc, l.qty, l.uomRaw, l.price, l.value]);
  }
  const fmt = (x) => (x == null ? '' : Number(x).toLocaleString('en-US'));

  function excelFile(d) {
    const aoa = [[TITLES[d.docType]], []].concat(headerPairs(d), [[]], [COLS], rowsOf(d),
      [[], ['', '', 'Total', '', '', '', d.lines.reduce((s, l) => s + (l.value || 0), 0)]]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), d.docType);
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    return new File([out], d.docNo + '.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // Column x positions (pt) and alignment, shared by the text PDF and the scanned image.
  const LAYOUT = [
    { x: 40, a: 'left' }, { x: 64, a: 'left' }, { x: 150, a: 'left' }, { x: 372, a: 'right' },
    { x: 384, a: 'left' }, { x: 488, a: 'right' }, { x: 560, a: 'right' },
  ];
  function drawDoc(drawText, d) {
    drawText(TITLES[d.docType], 40, 60, 'left', 16, true);
    headerPairs(d).forEach((p, i) => drawText(p[0] + ': ' + p[1], 40, 95 + i * 16, 'left', 10));
    const top = 95 + headerPairs(d).length * 16 + 20;
    COLS.forEach((c, i) => drawText(c, LAYOUT[i].x, top, LAYOUT[i].a, 10, true));
    rowsOf(d).forEach((row, r) => row.forEach((v, i) => {
      const s = i >= 5 ? fmt(v) : String(v == null ? '' : v);
      drawText(s, LAYOUT[i].x, top + 20 + r * 18, LAYOUT[i].a, 10);
    }));
    const tot = d.lines.reduce((s, l) => s + (l.value || 0), 0);
    drawText('Total', LAYOUT[2].x, top + 30 + d.lines.length * 18, 'left', 10, true);
    drawText(fmt(tot), LAYOUT[6].x, top + 30 + d.lines.length * 18, 'right', 10, true);
  }

  function textPdfFile(d) {
    const pdf = new jspdf.jsPDF({ unit: 'pt', format: 'a4' });
    drawDoc((s, x, y, a, size, bold) => {
      pdf.setFont('helvetica', bold ? 'bold' : 'normal'); pdf.setFontSize(size);
      pdf.text(s, x, y, { align: a });
    }, d);
    return new File([pdf.output('arraybuffer')], d.docNo + '.pdf', { type: 'application/pdf' });
  }

  // Image-only PDF (no text layer) to exercise OCR.
  function scannedPdfFile(d) {
    const scale = 3;
    const canvas = document.createElement('canvas');
    canvas.width = 595 * scale; canvas.height = 842 * scale;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111';
    drawDoc((s, x, y, a, size, bold) => {
      ctx.font = (bold ? 'bold ' : '') + size * scale + 'px Arial';
      ctx.textAlign = a; ctx.fillText(s, x * scale, y * scale);
    }, d);
    const pdf = new jspdf.jsPDF({ unit: 'pt', format: 'a4' });
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 595, 842);
    return new File([pdf.output('arraybuffer')], d.docNo + ' (scanned).pdf', { type: 'application/pdf' });
  }

  // One clean PR/PO/PV set as files: PR as Excel, PO as Excel, PV as text PDF, PV copy as scan.
  function sampleFiles() {
    const { docs } = generate(1, 11);
    const pr = docs.find((d) => d.docType === 'PR'), po = docs.find((d) => d.docType === 'PO'), pv = docs.find((d) => d.docType === 'PV');
    return { pr, po, pv, files: [excelFile(pr), excelFile(po), textPdfFile(pv), scannedPdfFile(pv)] };
  }

  return { generate, asFiles, excelFile, textPdfFile, scannedPdfFile, sampleFiles };
})();
