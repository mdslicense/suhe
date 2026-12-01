// Excel (.xlsx/.xls/.csv) extraction via SheetJS: header-row mapping, one line item per row.
window.TWM = window.TWM || {};
TWM.extract = TWM.extract || {};

TWM.extract.excel = async function (file, path) {
  const X = TWM.extract;
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const lines = [];
  const warnings = [];
  const fileType = X.detectDocType(path || file.name, '');
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws || !ws['!ref']) continue;
    const start = XLSX.utils.decode_range(ws['!ref']).s.r;
    const raw = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
    const txt = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true });
    const rows = raw.map((r, i) => r.map((v, j) => ({
      raw: v,
      text: v instanceof Date ? TWM.norm.date(v) : (txt[i] && txt[i][j] != null ? String(txt[i][j]) : String(v)),
      conf: 100,
    })));
    const sheetText = txt.slice(0, 15).map((r) => r.join(' ')).join(' ');
    const docType = fileType || X.detectDocType(sheetName, '') || X.detectDocType('', sheetText);
    if (!docType) {
      warnings.push('Sheet "' + sheetName + '": cannot tell if this is a PR, PO or PV. Put PR/PO/PV in the file name or folder.');
      continue;
    }
    const res = X.parseGrid(rows, {
      docType,
      fileName: file.name,
      locFor: (r) => (wb.SheetNames.length > 1 ? sheetName + ' ' : '') + 'row ' + (start + r + 1),
    });
    if (res.warning && wb.SheetNames.length === 1) warnings.push(res.warning);
    lines.push(...res.lines);
  }
  return { lines, warnings };
};
