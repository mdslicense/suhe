// In-browser tests. Results are shown on the page and in window.__results.
(function () {
  const N = TWM.norm;
  const results = { passed: 0, failed: 0, items: [] };
  window.__results = results;
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  function report(name, ok, detail) {
    results[ok ? 'passed' : 'failed']++;
    results.items.push({ name, ok, detail: detail || '' });
    const d = document.createElement('div');
    d.className = 't ' + (ok ? 'pass' : 'fail');
    d.textContent = name;
    if (detail) { const s = document.createElement('div'); s.className = 'd'; s.textContent = detail; d.appendChild(s); }
    document.getElementById('out').appendChild(d);
    document.getElementById('sum').textContent = results.passed + ' passed, ' + results.failed + ' failed';
  }
  async function test(name, fn) {
    try { const r = await fn(); report(name, r === undefined || r === true || (r && r.ok !== false), r && r.detail); }
    catch (e) { report(name, false, String(e && e.stack || e)); }
  }
  function assert(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }
  const settings = JSON.parse(JSON.stringify(TWM.DEFAULTS));

  // Build a file from compact line specs.
  function L(docType, docNo, linkNo, code, qty, uom, price, value, extra) {
    return Object.assign({ docType, docNo, linkNo, supplier: 'S', currency: 'IDR', date: '2026-11-01', itemCode: code, desc: code,
      category: '', qty, uomRaw: uom, price, value, source: { file: docNo, loc: 'row 1' },
      conf: { docNo: 100, item: 100, qty: 100, uom: 100, price: 100, value: 100, currency: 100 }, notes: [] }, extra || {});
  }
  function files(lines) {
    const by = {};
    lines.forEach((l) => { (by[l.docNo] = by[l.docNo] || []).push(l); });
    return Object.entries(by).map(([k, ls], i) => ({ name: k + '.xlsx', uploadedAt: '2026-11-0' + (1 + (i % 9)), lines: ls }));
  }
  const types = (r) => r.exceptions.map((e) => e.type).sort();
  function baseSet(mod) {
    const ls = [
      L('PR', 'PR1', '', 'A', 10, 'BOX', 1000, 10000), L('PR', 'PR1', '', 'B', 3, 'pcs', 2500.5, 7501.5),
      L('PO', 'PO1', 'PR1', 'A', 10, 'box', 1000, 10000), L('PO', 'PO1', 'PR1', 'B', 3, 'piece', 2500.5, 7501.5),
      L('PV', 'PV1', 'PO1', 'A', 10, 'BX', 1000, 10000), L('PV', 'PV1', 'PO1', 'B', 3, 'PC', 2500.5, 7501.5),
    ];
    if (mod) mod(ls);
    return TWM.match.run(files(ls), settings);
  }
  const pvA = (ls) => ls[4], pvB = (ls) => ls[5];

  async function run() {
    // ---- normalize ----
    await test('number parsing: 1,234.56 / 1.234,56 / Rp 1.500.000 / (12.00) / 52,000', () => {
      assert(N.number('1,234.56').value === 1234.56); assert(N.number('1.234,56').value === 1234.56);
      assert(N.number('Rp 1.500.000').value === 1500000); assert(N.number('(12.00)').value === -12);
      assert(N.number('52,000').value === 52000); assert(N.number('0.5').value === 0.5); assert(N.number('12,5').value === 12.5);
      assert(N.number('').value === null);
    });
    await test('UoM aliases: PCS = pc = piece, BOX = bx', () => {
      const m = N.uomLookup(settings.uomAliases);
      assert(N.uom('pc', m) === 'PCS' && N.uom('Piece', m) === 'PCS' && N.uom(' bx ', m) === 'BOX' && N.uom('carton', m) === 'CTN');
    });
    await test('exact rounding to currency decimals ignores float noise only', () => {
      assert(N.roundDec(0.1 + 0.2, 2) === 0.3); assert(N.roundDec(2500.5 * 3, 2) === 7501.5); assert(!N.eq(10, 10.0001));
    });

    // ---- rules ----
    await test('clean set with UoM alias spellings -> no exceptions, 100% match', () => {
      const r = baseSet(); assert(r.exceptions.length === 0, JSON.stringify(types(r))); assert(r.stats.matchRate === 1);
    });
    await test('FR-1 quantity: PV 8 vs PO 10 -> Quantity + Value mismatch', () => {
      const r = baseSet((ls) => { pvA(ls).qty = 8; pvA(ls).value = 8000; });
      assert(JSON.stringify(types(r)) === JSON.stringify(['Quantity mismatch', 'Value mismatch']), JSON.stringify(types(r)));
    });
    await test('FR-2 unit: 10 BOX ordered, 10 PCS paid -> UoM mismatch even though numbers match', () => {
      const r = baseSet((ls) => { pvA(ls).uomRaw = 'PCS'; });
      assert(JSON.stringify(types(r)) === '["UoM mismatch"]', JSON.stringify(types(r)));
      assert(/BOX/.test(r.exceptions[0].diff) && /PCS/.test(r.exceptions[0].diff));
    });
    await test('FR-3 price: PV price +1 -> Price + Value mismatch', () => {
      const r = baseSet((ls) => { pvA(ls).price = 1001; pvA(ls).value = 10010; });
      assert(JSON.stringify(types(r)) === '["Price mismatch","Value mismatch"]', JSON.stringify(types(r)));
    });
    await test('FR-3 PR price absent is not compared', () => {
      const r = baseSet((ls) => { ls[0].price = null; ls[0].value = null; });
      assert(r.exceptions.length === 0, JSON.stringify(types(r)));
    });
    await test('FR-4 value: PV value off by 0.01 -> Value mismatch (exact to 2 decimals)', () => {
      const r = baseSet((ls) => { pvB(ls).value = 7501.51; });
      assert(JSON.stringify(types(r)) === '["Value mismatch"]', JSON.stringify(types(r)));
      assert(r.exceptions[0].atRisk === 0.01, String(r.exceptions[0].atRisk));
    });
    await test('FR-5 currency: PV in USD -> Currency mismatch', () => {
      const r = baseSet((ls) => { pvA(ls).currency = 'USD'; });
      assert(JSON.stringify(types(r)) === '["Currency mismatch"]', JSON.stringify(types(r)));
    });
    await test('FR-6 missing PO (pending) and missing PR', () => {
      let r = baseSet((ls) => { pvA(ls).linkNo = 'PO9'; pvB(ls).linkNo = 'PO9'; });
      assert(r.exceptions.some((e) => e.type === 'Missing PO' && e.pending && e.pvNo === 'PV1'), JSON.stringify(types(r)));
      r = baseSet((ls) => { ls.splice(0, 2); });
      assert(JSON.stringify(types(r)) === '["Missing PR"]', JSON.stringify(types(r)));
      r = baseSet((ls) => { pvA(ls).linkNo = ''; pvB(ls).linkNo = ''; });
      assert(r.exceptions.some((e) => e.type === 'Missing PO' && !e.pending), JSON.stringify(types(r)));
    });
    await test('FR-7 missing line: extra PV line, and PO line not paid', () => {
      let r = baseSet((ls) => { ls.push(L('PV', 'PV1', 'PO1', 'C', 1, 'PCS', 5, 5)); });
      assert(JSON.stringify(types(r)) === '["Missing line"]' && r.exceptions[0].itemCode === 'C', JSON.stringify(types(r)));
      r = baseSet((ls) => { ls.splice(5, 1); });
      assert(JSON.stringify(types(r)) === '["Missing line"]' && r.exceptions[0].itemCode === 'B', JSON.stringify(types(r)));
    });
    await test('FR-7 match by description when there is no item code', () => {
      const r = baseSet((ls) => { ls.forEach((l) => { if (l.itemCode === 'B') { l.itemCode = ''; l.desc = l.docType === 'PV' ? 'Cable, 2m' : 'CABLE 2M'; } }); });
      assert(r.exceptions.length === 0, JSON.stringify(r.exceptions.map((e) => e.type + ' ' + e.diff)));
    });
    await test('FR-8 duplicate payment: same PO line on two PVs', () => {
      const r = baseSet((ls) => { ls.push(L('PV', 'PV2', 'PO1', 'A', 10, 'BOX', 1000, 10000, { date: '2026-11-20' })); });
      const d = r.exceptions.filter((e) => e.type === 'Duplicate payment');
      assert(d.length === 1 && d[0].pvNo === 'PV2' && d[0].atRisk === 10000, JSON.stringify(types(r)));
    });
    await test('FR-9 traceability: exception carries side-by-side values and sources', () => {
      const r = baseSet((ls) => { pvA(ls).qty = 9; pvA(ls).value = 9000; });
      const e = r.exceptions.find((x) => x.type === 'Quantity mismatch');
      assert(e.pr.qty === 10 && e.po.qty === 10 && e.pv.qty === 9 && /PV1/.test(e.pv.source) && /row 1/.test(e.po.source));
    });
    await test('low confidence field -> Extraction needs review, line not compared', () => {
      const r = baseSet((ls) => { pvA(ls).conf.qty = 40; pvA(ls).qty = 99; });
      assert(JSON.stringify(types(r)) === '["Extraction needs review"]', JSON.stringify(types(r)));
      assert(r.stats.review === 1);
    });
    await test('PR vs PO difference is reported once (not again on the PV)', () => {
      const r = baseSet((ls) => { ls[0].qty = 12; ls[0].value = 12000; });
      assert(JSON.stringify(types(r)) === '["Quantity mismatch","Value mismatch"]' && r.exceptions.every((e) => e.pair === 'PR-PO'), JSON.stringify(types(r)));
    });
    await test('re-sent document: latest file replaces the older one', () => {
      const f = files([L('PO', 'PO1', 'PR1', 'A', 10, 'BOX', 1000, 10000), L('PR', 'PR1', '', 'A', 10, 'BOX', 1000, 10000)]);
      f.push({ name: 'PO1-corrected.xlsx', uploadedAt: '2026-12-01', lines: [L('PO', 'PO1', 'PR1', 'A', 11, 'BOX', 1000, 11000)] });
      const r = TWM.match.run(f, settings);
      assert(r.exceptions.some((e) => e.type === 'Quantity mismatch' && e.po.qty === 11), JSON.stringify(types(r)));
    });

    // ---- demo data: seeded errors ----
    await test('demo data: ≥95% of seeded errors caught, 0 exceptions on clean sets', () => {
      const { docs, seeded } = TWM.demo.generate(8, 7);
      const r = TWM.match.run(TWM.demo.asFiles(docs, '2026-11-30'), settings);
      const caught = seeded.filter((s) => r.exceptions.some((e) => e.type === s.type &&
        (!s.pvNo || e.pvNo === s.pvNo) && (!s.poNo || e.poNo === s.poNo) && (!s.prNo || e.prNo === s.prNo) && (!s.itemCode || e.itemCode === s.itemCode)));
      const cleanNos = new Set(); for (let i = 1; i <= 8; i++) ['PR', 'PO', 'PV'].forEach((t) => cleanNos.add(t + '-2026-' + String(i).padStart(4, '0')));
      const falsePos = r.exceptions.filter((e) => cleanNos.has(e.prNo) || cleanNos.has(e.poNo) || cleanNos.has(e.pvNo));
      const missed = seeded.filter((s) => !caught.includes(s)).map((s) => s.type);
      return { ok: caught.length / seeded.length >= 0.95 && falsePos.length === 0,
        detail: caught.length + '/' + seeded.length + ' seeded caught' + (missed.length ? '; missed: ' + missed.join(', ') : '') +
          '; false positives on clean sets: ' + falsePos.length + '; total exceptions ' + r.exceptions.length };
    });
    await test('performance: 1,000+ documents matched quickly', () => {
      const { docs } = TWM.demo.generate(340, 3);
      const t0 = performance.now();
      const r = TWM.match.run(TWM.demo.asFiles(docs), settings);
      const ms = performance.now() - t0;
      return { ok: docs.length >= 1000 && ms < 10000, detail: docs.length + ' documents, ' + r.stats.lines + ' lines in ' + Math.round(ms) + ' ms' };
    });

    // ---- extraction ----
    const sample = TWM.demo.generate(1, 11).docs;
    const same = (a, b) => {
      const pick = (l) => [l.docType, l.docNo, l.linkNo, l.itemCode, l.qty, N.uom(l.uomRaw, N.uomLookup(settings.uomAliases)), l.price, l.value, l.currency].join('|');
      const A = a.map(pick).sort(), B = b.map(pick).sort();
      return { ok: JSON.stringify(A) === JSON.stringify(B), detail: JSON.stringify(A) === JSON.stringify(B) ? b.length + ' lines identical' : 'expected\n' + A.join('\n') + '\ngot\n' + B.join('\n') };
    };
    for (const d of sample) {
      await test('Excel extraction round-trip: ' + d.docNo, async () => {
        const f = TWM.demo.excelFile(d);
        const res = await TWM.extract.excel(f, f.name);
        return same(d.lines, res.lines);
      });
    }
    await test('Excel: flat export with doc numbers per row and Indonesian headers', async () => {
      const aoa = [['No PO', 'No PR', 'Pemasok', 'Kode Barang', 'Nama Barang', 'Jumlah', 'Satuan', 'Harga Satuan', 'Total Harga', 'Mata Uang', 'Tanggal'],
        ['PO-7', 'PR-7', 'PT A', 'X1', 'Item X', 5, 'pcs', 1000, 5000, 'IDR', '03/11/2026'],
        ['PO-8', 'PR-8', 'PT B', 'Y1', 'Item Y', 2, 'box', 25000, 50000, 'IDR', '04/11/2026']];
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1');
      const f = new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 'PO export.xlsx');
      const res = await TWM.extract.excel(f, f.name);
      assert(res.lines.length === 2, JSON.stringify(res));
      assert(res.lines[1].docNo === 'PO-8' && res.lines[1].linkNo === 'PR-8' && res.lines[1].qty === 2 && res.lines[1].date === '2026-11-04', JSON.stringify(res.lines[1]));
    });
    const pv = sample.find((d) => d.docType === 'PV');
    if (window.jspdf && window.pdfjsLib) {
      await test('PDF (text layer) extraction: ' + pv.docNo, async () => {
        const f = TWM.demo.textPdfFile(pv);
        const res = await TWM.extract.pdf(f, f.name);
        assert(res.lines.every((l) => l.supplier === pv.supplier && l.date === pv.date), 'header fields: ' + JSON.stringify(res.lines[0]));
        return same(pv.lines, res.lines);
      });
    } else report('PDF libraries loaded', false, 'jsPDF or pdf.js missing (no internet?)');

    document.getElementById('btn-ocr').addEventListener('click', () => test('OCR on scanned PDF: ' + pv.docNo, async () => {
      const f = TWM.demo.scannedPdfFile(pv);
      const res = await TWM.extract.pdf(f, f.name, (m) => { document.getElementById('sum').textContent = m; });
      const r = same(pv.lines, res.lines);
      const low = res.lines.filter((l) => Object.values(l.conf).some((c) => c < settings.confidenceThreshold)).length;
      r.detail += '\nOCR used: ' + res.ocr + '; lines below confidence threshold (sent to review): ' + low;
      return r;
    }));
    results.done = true;
  }
  run();
})();
