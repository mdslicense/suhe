// UI wiring: upload, exceptions log, dashboard, review queue, settings.
window.TWM = window.TWM || {};

TWM.ui = { esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])) };

(function () {
  const N = TWM.norm, S = TWM.store, esc = TWM.ui.esc;
  const $ = (id) => document.getElementById(id);
  const app = { settings: null, files: [], state: new Map(), runs: [], result: null, exceptions: [] };
  TWM.app = app;

  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  // ---------- helpers ----------
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 3500);
  }
  function defaults() { return JSON.parse(JSON.stringify(TWM.DEFAULTS)); }
  function lastMonday() { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; }
  function moneyByCurrency(list) {
    const m = {};
    list.forEach((e) => { if (e.atRisk) m[e.currency || '?'] = (m[e.currency || '?'] || 0) + e.atRisk; });
    const parts = Object.entries(m).map(([c, v]) => c + ' ' + N.fmt(v, N.decimalsFor(c, app.settings)));
    return parts.length ? parts.join(' · ') : '0';
  }
  const isOpen = (e) => e.status !== 'Resolved';

  // ---------- core: re-run matching over everything on file ----------
  async function recompute(trigger, log) {
    app.result = TWM.match.run(app.files, app.settings);
    const now = new Date().toISOString();
    const changed = [];
    let fresh = 0;
    app.exceptions = app.result.exceptions.map((e) => {
      let st = app.state.get(e.key);
      if (!st) { st = { key: e.key, status: 'Open', note: '', firstSeen: now, lastSeen: now }; app.state.set(e.key, st); changed.push(st); fresh++; }
      else if (st.lastSeen !== now) { st.lastSeen = now; changed.push(st); }
      const age = Math.floor((Date.now() - new Date(st.firstSeen).getTime()) / 86400000);
      return Object.assign(e, { status: st.status, note: st.note, firstSeen: st.firstSeen, ageDays: age,
        isNew: !app.settings.lastSummaryAt || st.firstSeen > app.settings.lastSummaryAt });
    });
    if (changed.length) await S.putState(changed);
    if (log) {
      const run = { at: now, trigger, files: app.files.length, pvLines: app.result.stats.pvLines, pvMatched: app.result.stats.pvMatched,
        exceptions: app.exceptions.length, newExceptions: fresh };
      await S.addRun(run);
      app.runs.push(run);
    }
    renderAll();
  }

  // ---------- upload ----------
  async function ingest(fileList) {
    const files = Array.from(fileList).filter((f) => /\.(xlsx|xlsm|xls|csv|pdf)$/i.test(f.name) && !f.name.startsWith('~$'));
    if (!files.length) { toast('No Excel or PDF files found.'); return; }
    const records = [];
    let i = 0;
    for (const f of files) {
      i++;
      const path = f.webkitRelativePath || f.name;
      $('progress').textContent = 'Reading ' + i + ' of ' + files.length + ': ' + f.name;
      const rec = { name: path, kind: /\.pdf$/i.test(f.name) ? 'pdf' : 'excel', uploadedAt: new Date().toISOString(), lines: [], warnings: [], error: '' };
      try {
        // A failed file never stops the batch: it is recorded with its error and can be dropped again.
        const res = rec.kind === 'pdf'
          ? await TWM.extract.pdf(f, path, (m) => { $('progress').textContent = f.name + ': ' + m; })
          : await TWM.extract.excel(f, path);
        rec.lines = res.lines; rec.warnings = res.warnings || []; rec.ocr = !!res.ocr;
        if (!rec.lines.length && !rec.warnings.length) rec.warnings.push('No line items found.');
        rec.docType = rec.lines[0] ? rec.lines[0].docType : '';
      } catch (err) {
        rec.error = String(err && err.message ? err.message : err);
      }
      records.push(rec);
    }
    await S.putFiles(records);
    app.files = await S.getFiles();
    $('progress').textContent = 'Read ' + files.length + ' file(s): ' + records.reduce((s, r) => s + r.lines.length, 0) + ' line items.' +
      (records.some((r) => r.error) ? ' Some files failed — see the list below.' : '');
    await recompute('upload', true);
  }

  function renderFiles() {
    const st = app.result.stats;
    $('docs-summary').textContent = st.docs.PR + ' PR · ' + st.docs.PO + ' PO · ' + st.docs.PV + ' PV documents, ' + st.lines + ' line items from ' + app.files.length + ' file(s).';
    if (!app.files.length) { $('files-table').innerHTML = '<tr><td class="empty">No documents yet. Drop files above or load the demo data.</td></tr>'; return; }
    const rows = app.files.slice().sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || '') || a.name.localeCompare(b.name));
    $('files-table').innerHTML = '<thead><tr><th>File</th><th>Type</th><th>Documents</th><th class="num">Lines</th><th>Read at</th><th>Notes</th><th></th></tr></thead><tbody>' +
      rows.map((f) => {
        const docNos = Array.from(new Set(f.lines.map((l) => l.docNo || '(no number)'))).join(', ');
        const types = Array.from(new Set(f.lines.map((l) => l.docType))).join(', ') || f.docType || '';
        const notes = (f.error ? '<span class="warn-text">Failed: ' + esc(f.error) + '</span>' : '') +
          f.warnings.map((w) => '<span class="warn-text">' + esc(w) + '</span>').join('<br>') + (f.ocr ? ' <span class="muted">OCR used</span>' : '');
        return '<tr><td>' + esc(f.name) + '</td><td>' + esc(types) + '</td><td>' + esc(docNos) + '</td><td class="num">' + f.lines.length +
          '</td><td>' + esc((f.uploadedAt || '').replace('T', ' ').slice(0, 16)) + '</td><td>' + notes +
          '</td><td><button class="btn small" data-remove="' + esc(f.name) + '">Remove</button></td></tr>';
      }).join('') + '</tbody>';
  }

  // ---------- exceptions ----------
  function vals(s) {
    if (!s) return '<span class="muted">—</span>';
    const d = N.decimalsFor(s.currency, app.settings);
    const p = s.price == null ? '' : ' × ' + N.fmt(s.price, d);
    const v = s.value == null ? '' : ' = ' + N.fmt(s.value, d);
    return esc(N.fmt(s.qty) + ' ' + (s.uom || '')) + esc(p) + '<br>' + esc(v) + (s.currency ? ' <span class="muted">' + esc(s.currency) + '</span>' : '') +
      '<span class="src">' + esc(s.source) + '</span>';
  }

  function filtered() {
    const type = $('f-type').value, status = $('f-status').value, q = $('f-search').value.trim().toLowerCase();
    const from = $('f-from').value, to = $('f-to').value, onlyNew = $('f-new').checked;
    return app.exceptions.filter((e) => {
      if (type && e.type !== type) return false;
      if (status === 'open' && !isOpen(e)) return false;
      if (onlyNew && !e.isNew) return false;
      if (from && e.firstSeen.slice(0, 10) < from) return false;
      if (to && e.firstSeen.slice(0, 10) > to) return false;
      if (q && ![e.supplier, e.itemCode, e.desc, e.prNo, e.poNo, e.pvNo, e.category, e.diff].join(' ').toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => (isOpen(b) - isOpen(a)) || TWM.EXCEPTION_TYPES.indexOf(a.type) - TWM.EXCEPTION_TYPES.indexOf(b.type) ||
      (a.pvNo || a.poNo).localeCompare(b.pvNo || b.poNo));
  }

  function renderExceptions() {
    const list = filtered();
    const LIMIT = 500;
    $('ex-count').textContent = list.length + ' exception(s) shown' + (list.length > LIMIT ? ' (first ' + LIMIT + ' — export to see all)' : '') +
      ' · value at risk: ' + moneyByCurrency(list.filter(isOpen));
    if (!list.length) {
      $('ex-table').innerHTML = '<tr><td class="empty">' + (app.exceptions.length ? 'No exceptions match these filters.' : 'No exceptions. Every PV line on file matches its PO and PR.') + '</td></tr>';
      return;
    }
    $('ex-table').innerHTML = '<thead><tr><th>Exception</th><th>Status</th><th>PR / PO / PV</th><th>Supplier · item</th><th>PR</th><th>PO</th><th>PV</th><th>Difference</th><th class="num">Age</th><th>Note</th></tr></thead><tbody>' +
      list.slice(0, LIMIT).map((e) => {
        const cls = e.type === 'Extraction needs review' ? 'review' : e.pending ? 'pending' : '';
        return '<tr class="' + (e.status === 'Resolved' ? 'status-resolved' : '') + '">' +
          '<td><span class="badge ' + cls + '">' + esc(e.type) + '</span>' + (e.pending ? ' <span class="muted small">pending</span>' : '') +
          (e.isNew ? '<span class="tag-new">NEW</span>' : '') + '</td>' +
          '<td><select data-status="' + esc(e.key) + '" aria-label="Status">' + TWM.STATUSES.map((s) => '<option' + (s === e.status ? ' selected' : '') + '>' + s + '</option>').join('') + '</select></td>' +
          '<td class="small docs">' + ['PR ' + (e.prNo || '—'), 'PO ' + (e.poNo || '—'), 'PV ' + (e.pvNo || '—')].map(esc).join('<br>') + '</td>' +
          '<td class="item">' + esc(e.supplier || '—') + '<br><b>' + esc(e.itemCode) + '</b> ' + esc(e.desc) + '<br><span class="muted small">' + esc(e.category) + '</span></td>' +
          '<td class="vals">' + vals(e.pr) + '</td><td class="vals">' + vals(e.po) + '</td><td class="vals">' + vals(e.pv) + '</td>' +
          '<td class="diff">' + esc(e.diff) + '</td>' +
          '<td class="num">' + e.ageDays + 'd</td>' +
          '<td><input class="note" data-note="' + esc(e.key) + '" value="' + esc(e.note) + '" aria-label="Note" placeholder="Note"></td></tr>';
      }).join('') + '</tbody>';
  }

  async function setState(key, patch) {
    const st = app.state.get(key); if (!st) return;
    Object.assign(st, patch);
    await S.putState([st]);
    const e = app.exceptions.find((x) => x.key === key);
    if (e) Object.assign(e, patch);
    renderBadges(); renderDashboard();
  }

  // ---------- dashboard ----------
  function renderDashboard() {
    const st = app.result.stats;
    const open = app.exceptions.filter(isOpen);
    const monday = lastMonday().toISOString();
    const overdue = open.filter((e) => e.firstSeen < monday).length;
    const pending = open.filter((e) => e.pending).length;
    const tiles = [
      ['Match rate', st.matchRate == null ? '—' : (Math.round(st.matchRate * 1000) / 10) + '%', st.pvMatched + ' of ' + st.pvLines + ' PV lines fully matched'],
      ['Open exceptions', open.length, open.filter((e) => e.isNew).length + ' new since last summary'],
      ['Value at risk (open)', moneyByCurrency(open), 'value gaps, unmatched and duplicate payments'],
      ['Waiting for review', st.review, 'lines held from comparison'],
      ['Pending documents', pending, 'PV/PO waiting for its PO/PR'],
      ['Open from before Monday', overdue, 'not resolved at the last Monday review'],
    ];
    $('kpis').innerHTML = tiles.map((t) => '<div class="kpi"><div class="k">' + esc(t[0]) + '</div><div class="v' + (String(t[1]).length > 14 ? ' long' : '') + '">' +
      esc(t[1]).replace(/ · /g, '<br>') + '</div><div class="h">' + esc(t[2]) + '</div></div>').join('');
    if (!$('tab-dashboard').hidden) TWM.dashboard.render(open);
  }

  // ---------- review queue ----------
  const REVIEW_FIELDS = [['docNo', 'Doc no.', 'docNo'], ['linkNo', 'Link no.', null], ['itemCode', 'Item code', 'item'], ['desc', 'Description', 'item'],
    ['qty', 'Qty', 'qty'], ['uomRaw', 'UoM', 'uom'], ['price', 'Unit price', 'price'], ['value', 'Line value', 'value'], ['currency', 'Currency', 'currency']];

  function renderReview() {
    const held = app.result.lines.filter((l) => l.held);
    if (!held.length) { $('review-list').innerHTML = '<div class="empty">Nothing waiting for review.</div>'; return; }
    const thr = app.settings.confidenceThreshold;
    $('review-list').innerHTML = held.slice(0, 200).map((l) => {
      const why = [];
      if (!l.docNo) why.push('No ' + l.docType + ' number found');
      if (l.lowFields.length) why.push('Low confidence: ' + l.lowFields.join(', '));
      (l.notes || []).forEach((n) => why.push(n));
      return '<div class="review-card" data-line="' + esc(l._id) + '"><div class="row space" style="margin:0"><div><b>' + esc(l.docType) + ' ' + esc(l.docNo || '(no number)') +
        '</b> <span class="muted">' + esc(l._file) + ' · ' + esc(l.source ? l.source.loc : '') + '</span></div>' +
        '<button class="btn primary small" data-confirm="' + esc(l._id) + '">Confirm and compare</button></div>' +
        '<div class="warn-text">' + esc(why.join(' · ')) + '</div><div class="fields">' +
        REVIEW_FIELDS.map(([f, label, ck]) => {
          const low = ck && ((l.conf[ck] != null && l.conf[ck] < thr) || (ck === 'docNo' && !l.docNo));
          const v = l[f] == null ? '' : l[f];
          return '<label>' + label + '<input data-f="' + f + '" value="' + esc(v) + '"' + (low ? ' class="low"' : '') + '></label>';
        }).join('') + '</div></div>';
    }).join('') + (held.length > 200 ? '<p class="muted">Showing 200 of ' + held.length + '.</p>' : '');
  }

  async function confirmLine(id) {
    const card = document.querySelector('[data-line="' + CSS.escape(id) + '"]');
    const cut = id.lastIndexOf('#');
    const fname = id.slice(0, cut), idx = Number(id.slice(cut + 1));
    const file = app.files.find((f) => f.name === fname);
    if (!file || !file.lines[idx]) return;
    const l = file.lines[idx];
    card.querySelectorAll('input[data-f]').forEach((inp) => {
      const f = inp.dataset.f, v = inp.value.trim();
      if (['qty', 'price', 'value'].includes(f)) l[f] = N.number(v).value;
      else if (f === 'docNo' || f === 'linkNo') l[f] = N.docNo(v);
      else if (f === 'currency' || f === 'itemCode') l[f] = N.key(v);
      else l[f] = v;
    });
    l.reviewed = true; l.notes = [];
    Object.keys(l.conf).forEach((k) => { l.conf[k] = 100; });
    await S.putFiles([file]);
    toast('Confirmed. Line is now compared.');
    await recompute('review', true);
  }

  // ---------- settings ----------
  function renderSettings() {
    const s = app.settings;
    $('s-uom').value = Object.entries(s.uomAliases).map(([k, v]) => k + ': ' + v.join(', ')).join('\n');
    $('s-cat').value = Object.entries(s.itemCategories || {}).map(([k, v]) => k + ', ' + v).join('\n');
    $('s-dec').value = Object.entries(s.currencyDecimals).map(([k, v]) => k + '=' + v).join('\n');
    $('s-thr').value = s.confidenceThreshold;
    $('s-mail').value = s.emailTo || '';
  }
  function readSettings() {
    const s = Object.assign({}, app.settings);
    s.uomAliases = {};
    $('s-uom').value.split('\n').forEach((line) => {
      const m = line.match(/^\s*([^:]+):(.*)$/); if (!m) return;
      s.uomAliases[m[1].trim().toUpperCase()] = m[2].split(',').map((x) => x.trim()).filter(Boolean);
    });
    s.itemCategories = {};
    $('s-cat').value.split('\n').forEach((line) => {
      const i = line.indexOf(','); if (i < 0) return;
      const code = N.key(line.slice(0, i)), cat = line.slice(i + 1).trim(); if (code && cat) s.itemCategories[code] = cat;
    });
    s.currencyDecimals = {};
    $('s-dec').value.split('\n').forEach((line) => {
      const m = line.match(/^\s*([A-Za-z]{3})\s*=\s*(\d)\s*$/); if (m) s.currencyDecimals[m[1].toUpperCase()] = Number(m[2]);
    });
    const thr = Number($('s-thr').value); s.confidenceThreshold = isFinite(thr) ? Math.min(100, Math.max(0, thr)) : 80;
    s.emailTo = $('s-mail').value.trim();
    return s;
  }

  // ---------- badges + all ----------
  function renderBadges() {
    $('badge-open').textContent = app.exceptions.filter(isOpen).length;
    $('badge-review').textContent = app.result.stats.review;
  }
  function renderAll() {
    renderBadges(); renderFiles(); renderExceptions(); renderDashboard(); renderReview();
  }

  // ---------- summary / email ----------
  function summary() {
    const open = app.exceptions.filter(isOpen);
    return TWM.report.summaryText(open.filter((e) => e.isNew), open, app.result.stats);
  }

  // ---------- events ----------
  function bind() {
    document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('.tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      document.querySelectorAll('.tab').forEach((t) => { t.hidden = t.id !== 'tab-' + b.dataset.tab; });
      if (b.dataset.tab === 'dashboard') TWM.dashboard.render(app.exceptions.filter(isOpen));
    }));

    const drop = $('drop');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => ingest(e.dataTransfer.files));
    $('file-input').addEventListener('change', (e) => { ingest(e.target.files); e.target.value = ''; });
    $('folder-input').addEventListener('change', (e) => { ingest(e.target.files); e.target.value = ''; });

    $('files-table').addEventListener('click', async (e) => {
      const name = e.target.dataset && e.target.dataset.remove; if (!name) return;
      await S.deleteFile(name);
      app.files = await S.getFiles();
      await recompute('remove file', true);
    });

    $('btn-demo').addEventListener('click', async () => {
      const { docs } = TWM.demo.generate(8, 7);
      await S.putFiles(TWM.demo.asFiles(docs));
      app.files = await S.getFiles();
      await recompute('demo data', true);
      toast('Demo data loaded: ' + docs.length + ' documents with one seeded error of each type.');
    });
    $('btn-samples').addEventListener('click', () => {
      if (typeof jspdf === 'undefined') { toast('Sample PDFs need the jsPDF library (internet).'); return; }
      const { files } = TWM.demo.sampleFiles();
      files.forEach((f, i) => setTimeout(() => {
        const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
        document.body.appendChild(a); a.click(); a.remove();
      }, i * 400));
      toast('Downloading 4 sample files (PR and PO as Excel, PV as PDF and as a scan).');
    });
    $('btn-clear').addEventListener('click', async () => {
      if (!confirm('Delete all documents, exception statuses, notes and the run log from this browser? This cannot be undone.')) return;
      await S.clearFiles(); await S.clearState(); await S.clearRuns();
      app.files = []; app.state = new Map(); app.runs = [];
      await recompute('clear', false);
      toast('All data cleared.');
    });

    ['f-type', 'f-status', 'f-from', 'f-to', 'f-new'].forEach((id) => $(id).addEventListener('change', renderExceptions));
    $('f-search').addEventListener('input', renderExceptions);
    $('ex-table').addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.status) setState(t.dataset.status, { status: t.value }).then(() => t.closest('tr').classList.toggle('status-resolved', t.value === 'Resolved'));
      if (t.matches('input.note')) setState(t.dataset.note, { note: t.value });
    });

    $('btn-export').addEventListener('click', () => {
      // Exports exactly what the filters show (set Status to "All" and a date range for an audit export).
      TWM.report.exportWorkbook({ exceptions: filtered(),
        reviewLines: app.result.lines.filter((l) => l.held), stats: app.result.stats, runs: app.runs,
        from: $('f-from').value, to: $('f-to').value });
    });
    $('btn-copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(summary()); toast('Summary copied.'); }
      catch (e) { toast('Could not copy — your browser blocked clipboard access.'); }
    });
    $('btn-mail').addEventListener('click', () => {
      let body = summary();
      if (body.length > 1800) body = body.slice(0, 1800) + '\n… (truncated — attach the Excel export)';
      const subject = 'Three-way match exceptions ' + new Date().toISOString().slice(0, 10);
      window.location.href = 'mailto:' + encodeURIComponent(app.settings.emailTo || '').replace(/%40/g, '@').replace(/%3B/g, ';') +
        '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
    });
    $('btn-sent').addEventListener('click', async () => {
      app.settings.lastSummaryAt = new Date().toISOString();
      await S.putSettings(app.settings);
      app.exceptions.forEach((e) => { e.isNew = false; });
      renderAll();
      toast('Marked as sent. Only exceptions found after now will show as NEW.');
    });

    $('review-list').addEventListener('click', (e) => { const id = e.target.dataset && e.target.dataset.confirm; if (id) confirmLine(id); });

    $('btn-save-settings').addEventListener('click', async () => {
      app.settings = readSettings();
      await S.putSettings(app.settings);
      $('settings-msg').textContent = 'Saved ' + new Date().toLocaleTimeString();
      await recompute('settings changed', true);
    });
    $('btn-reset-settings').addEventListener('click', async () => {
      const keep = { lastSummaryAt: app.settings.lastSummaryAt, emailTo: app.settings.emailTo };
      app.settings = Object.assign(defaults(), keep);
      await S.putSettings(app.settings);
      renderSettings();
      await recompute('settings reset', true);
    });
  }

  async function init() {
    const saved = await S.getSettings();
    app.settings = Object.assign(defaults(), saved || {});
    delete app.settings.id;
    app.files = await S.getFiles();
    (await S.getState()).forEach((s) => app.state.set(s.key, s));
    app.runs = (await S.getRuns()).sort((a, b) => (a.at || '').localeCompare(b.at || ''));
    TWM.EXCEPTION_TYPES.forEach((t) => { const o = document.createElement('option'); o.textContent = t; $('f-type').appendChild(o); });
    renderSettings();
    bind();
    await recompute('open', false);
    if (typeof XLSX === 'undefined') toast('Could not load the Excel library — check the internet connection.');
    if (!(await S.isPersistent())) toast('This browser blocks local storage; data will be lost when the page closes.');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
