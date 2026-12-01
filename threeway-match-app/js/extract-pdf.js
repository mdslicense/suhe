// PDF extraction: pdf.js text layer for digital PDFs; tesseract.js OCR for scanned pages.
// Text is grouped into visual rows, a header row is found by column synonyms, and every
// cell below it is assigned to the nearest header column.
window.TWM = window.TWM || {};
TWM.extract = TWM.extract || {};

(function (X) {
  let ocrWorker = null;
  async function getOcr() {
    if (!ocrWorker) ocrWorker = await Tesseract.createWorker('eng');
    return ocrWorker;
  }

  function median(a) { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 10; }

  // items: [{str, x, w, cy, h, conf}] in page units, cy grows downward.
  function itemsToRows(items, page) {
    const h = median(items.map((i) => i.h)) || 10;
    const tol = Math.max(2, h * 0.5);
    const sorted = items.filter((i) => i.str.trim()).sort((a, b) => a.cy - b.cy || a.x - b.x);
    const rows = [];
    for (const it of sorted) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last.cy - it.cy) <= tol) { last.items.push(it); last.cy = (last.cy * (last.items.length - 1) + it.cy) / last.items.length; }
      else rows.push({ cy: it.cy, items: [it] });
    }
    return rows.map((r) => {
      r.items.sort((a, b) => a.x - b.x);
      const cells = [];
      for (const it of r.items) {
        const c = cells[cells.length - 1];
        const gap = c ? it.x - (c.x + c.w) : Infinity;
        if (c && gap < Math.max(2, h * 0.6)) {
          c.text += (gap > h * 0.15 ? ' ' : '') + it.str.trim();
          c.w = it.x + it.w - c.x;
          c.conf = Math.min(c.conf, it.conf);
        } else {
          cells.push({ text: it.str.trim(), x: it.x, w: it.w, conf: it.conf });
        }
      }
      cells.forEach((c) => { c.raw = c.text; });
      cells.page = page;
      return cells;
    });
  }

  async function pageItems(page, pageNo, onProgress) {
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items = tc.items.filter((i) => i.str && i.str.trim()).map((i) => {
      const h = Math.abs(i.transform[3]) || Math.abs(i.height) || 10;
      return { str: i.str, x: i.transform[4], w: i.width, cy: vp.height - i.transform[5] - h / 2, h, conf: 100 };
    });
    if (items.length >= 3) return { items, ocr: false };
    // Scanned page -> OCR.
    if (typeof Tesseract === 'undefined') throw new Error('OCR library not loaded (needs internet the first time).');
    if (onProgress) onProgress('OCR page ' + pageNo);
    const scale = 2.5;
    const v2 = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(v2.width); canvas.height = Math.ceil(v2.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: v2 }).promise;
    const worker = await getOcr();
    const { data } = await worker.recognize(canvas);
    const words = data.words || [];
    return {
      ocr: true,
      items: words.map((w) => ({
        str: w.text,
        x: w.bbox.x0 / scale,
        w: (w.bbox.x1 - w.bbox.x0) / scale,
        cy: (w.bbox.y0 + w.bbox.y1) / 2 / scale,
        h: (w.bbox.y1 - w.bbox.y0) / scale,
        conf: Math.round(w.confidence),
      })),
    };
  }

  // Re-shape rows below the header so cell i lines up with header column i.
  function alignToHeader(rows, headerIdx) {
    const header = rows[headerIdx];
    const centers = header.map((c) => c.x + c.w / 2);
    const out = rows.slice(0, headerIdx + 1);
    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      const aligned = header.map(() => null);
      for (const c of row) {
        // Prefer a header column whose span overlaps the cell; else nearest center.
        let best = -1, bestD = Infinity;
        header.forEach((h, i) => {
          const overlap = Math.min(c.x + c.w, h.x + h.w) - Math.max(c.x, h.x);
          const d = overlap > 0 ? -overlap : Math.abs(c.x + c.w / 2 - centers[i]);
          if (d < bestD) { bestD = d; best = i; }
        });
        const a = aligned[best];
        if (a) { a.text += ' ' + c.text; a.raw = a.text; a.conf = Math.min(a.conf, c.conf); }
        else aligned[best] = { text: c.text, raw: c.text, conf: c.conf, x: c.x, w: c.w };
      }
      const filled = aligned.map((c) => c || { text: '', raw: '', conf: 100 });
      filled.page = row.page;
      // Keep the original (unaligned) cells for footer/header scanning when the row is not a line.
      filled.original = row;
      out.push(filled);
    }
    return out;
  }

  // OCR gives short tokens ("4", "pk") low word confidence even when read correctly. Raise confidence
  // only when the value is independently confirmed: a unit that is in the alias table, or numbers where
  // qty x price equals the line value exactly. A misread digit breaks that arithmetic, so it stays low.
  const CONFIRMED = 90;
  function crossCheckOcr(lines) {
    const settings = (TWM.app && TWM.app.settings) || TWM.DEFAULTS;
    const known = TWM.norm.uomLookup(settings.uomAliases || {});
    for (const l of lines) {
      if (known[TWM.norm.label(l.uomRaw)]) l.conf.uom = Math.max(l.conf.uom, CONFIRMED);
      if (l.qty != null && l.price != null && l.value != null &&
          TWM.norm.roundDec(l.qty * l.price, 2) === TWM.norm.roundDec(l.value, 2)) {
        for (const f of ['qty', 'price', 'value']) l.conf[f] = Math.max(l.conf[f], CONFIRMED);
      }
    }
  }

  X.pdf = async function (file, path, onProgress) {
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    let rows = [];
    let usedOcr = false;
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const { items, ocr } = await pageItems(page, p, onProgress);
      usedOcr = usedOcr || ocr;
      rows = rows.concat(itemsToRows(items, p));
    }
    const fullText = rows.map((r) => r.map((c) => c.text).join(' ')).join('\n');
    const docType = X.detectDocType(path || file.name, fullText);
    if (!docType) return { lines: [], warnings: ['Cannot tell if this PDF is a PR, PO or PV. Put PR/PO/PV in the file name or folder.'], ocr: usedOcr };
    const idx = X.labelIndex(docType);
    let headerIdx = -1;
    for (let r = 0; r < rows.length; r++) if (X.mapHeader(rows[r], idx)) { headerIdx = r; break; }
    if (headerIdx < 0) return { lines: [], warnings: ['No line-item table header found in PDF.'], ocr: usedOcr };
    const aligned = alignToHeader(rows, headerIdx);
    // Header fields can sit above the table or in the footer; scan original rows (not aligned).
    const res = X.parseGrid(aligned, {
      docType,
      fileName: file.name,
      locFor: (r, row) => 'page ' + (row.page || 1) + (usedOcr ? ' (OCR)' : ''),
    });
    // parseGrid scanned aligned rows; also scan original rows below the header for "Label: value".
    const extra = X.scanHeaderFields(aligned.slice(headerIdx + 1).map((r) => r.original || r), idx);
    for (const l of res.lines) {
      if (!l.docNo && extra.values.docNo) { l.docNo = TWM.norm.docNo(extra.values.docNo); l.conf.docNo = extra.conf.docNo; }
      if (!l.linkNo && extra.values.linkNo) l.linkNo = TWM.norm.docNo(extra.values.linkNo);
      if (!l.supplier && extra.values.supplier) l.supplier = String(extra.values.supplier).trim();
      if (!l.currency && extra.values.currency) { l.currency = TWM.norm.key(extra.values.currency); l.conf.currency = extra.conf.currency; }
      if (!l.date && extra.values.date) l.date = TWM.norm.date(extra.values.date);
    }
    if (usedOcr) crossCheckOcr(res.lines);
    return { lines: res.lines, warnings: res.warning ? [res.warning] : [], ocr: usedOcr };
  };
})(TWM.extract);
