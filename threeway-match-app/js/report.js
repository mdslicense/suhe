// Excel export of the exceptions log (PRD "Exceptions report"), review queue, summary and run log.
window.TWM = window.TWM || {};

TWM.report = (function () {
  const N = TWM.norm;

  function side(s, f) { return s ? (s[f] == null ? '' : s[f]) : ''; }

  function exceptionRows(list) {
    return list.map((e) => ({
      'Exception type': e.type + (e.pending ? ' (pending)' : ''),
      'Status': e.status,
      'PR no.': e.prNo, 'PO no.': e.poNo, 'PV no.': e.pvNo,
      'Supplier': e.supplier, 'Item code': e.itemCode, 'Description': e.desc, 'Category': e.category,
      'Currency': e.currency,
      'PR qty': side(e.pr, 'qty'), 'PR UoM': side(e.pr, 'uom'), 'PR unit price': side(e.pr, 'price'), 'PR line value': side(e.pr, 'value'),
      'PO qty': side(e.po, 'qty'), 'PO UoM': side(e.po, 'uom'), 'PO unit price': side(e.po, 'price'), 'PO line value': side(e.po, 'value'),
      'PV qty': side(e.pv, 'qty'), 'PV UoM': side(e.pv, 'uom'), 'PV unit price': side(e.pv, 'price'), 'PV line value': side(e.pv, 'value'),
      'Difference': e.diff,
      'Value gap': e.diffAmount == null ? '' : e.diffAmount,
      'Value at risk': e.atRisk || 0,
      'PR source': side(e.pr, 'source'), 'PO source': side(e.po, 'source'), 'PV source': side(e.pv, 'source'),
      'First seen': (e.firstSeen || '').slice(0, 10),
      'Age (days)': e.ageDays,
      'Note': e.note || '',
    }));
  }

  function sheet(rows, widths) {
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ '': 'No rows' }]);
    if (rows.length) {
      const keys = Object.keys(rows[0]);
      ws['!cols'] = keys.map((k) => ({ wch: Math.min(60, Math.max(k.length + 2, ...rows.slice(0, 200).map((r) => String(r[k] == null ? '' : r[k]).length + 1))) }));
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: keys.length - 1 } }) };
    }
    return ws;
  }

  function exportWorkbook(opts) {
    const { exceptions, reviewLines, stats, runs, from, to } = opts;
    const inRange = (e) => (!from || (e.firstSeen || '') >= from) && (!to || (e.firstSeen || '').slice(0, 10) <= to);
    const list = exceptions.filter(inRange);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet(exceptionRows(list)), 'Exceptions');

    XLSX.utils.book_append_sheet(wb, sheet(reviewLines.map((l) => ({
      'Doc type': l.docType, 'Doc no.': l.docNo || '(missing)', 'Link no.': l.linkNo, 'Item code': l.itemCode, 'Description': l.desc,
      'Qty': l.qty, 'UoM': l.uomRaw, 'Unit price': l.price, 'Line value': l.value, 'Currency': l.currency,
      'Why': [l.lowFields.length ? 'low confidence: ' + l.lowFields.join(', ') : '', ...(l.notes || [])].filter(Boolean).join('; '),
      'Source': l._file + ' · ' + (l.source ? l.source.loc : ''),
    }))), 'Review queue');

    const byType = {};
    list.forEach((e) => { byType[e.type] = (byType[e.type] || 0) + 1; });
    const summary = [
      { Metric: 'Exported at', Value: new Date().toLocaleString() },
      { Metric: 'Period (first seen)', Value: (from || 'start') + ' to ' + (to || 'today') },
      { Metric: 'PR / PO / PV documents', Value: stats.docs.PR + ' / ' + stats.docs.PO + ' / ' + stats.docs.PV },
      { Metric: 'PV lines', Value: stats.pvLines },
      { Metric: 'PV lines fully matched', Value: stats.pvMatched },
      { Metric: 'Match rate', Value: stats.matchRate == null ? '' : Math.round(stats.matchRate * 1000) / 10 + '%' },
      { Metric: 'Exceptions (all statuses)', Value: list.length },
      { Metric: 'Open exceptions', Value: list.filter((e) => e.status !== 'Resolved').length },
    ].concat(Object.entries(list.filter((e) => e.status !== 'Resolved').reduce((m, e) => {
      if (e.atRisk) m[e.currency || '?'] = (m[e.currency || '?'] || 0) + e.atRisk;
      return m;
    }, {})).map(([cur, v]) => ({ Metric: 'Value at risk (open), ' + cur, Value: v })), [
      { Metric: 'Waiting in review queue', Value: reviewLines.length },
    ]).concat(Object.keys(byType).sort().map((t) => ({ Metric: 'Count: ' + t, Value: byType[t] })));
    XLSX.utils.book_append_sheet(wb, sheet(summary), 'Summary');

    XLSX.utils.book_append_sheet(wb, sheet((runs || []).slice().reverse().map((r) => ({
      'Run at': r.at, 'Trigger': r.trigger, 'Files': r.files, 'PV lines': r.pvLines, 'Matched': r.pvMatched,
      'Exceptions': r.exceptions, 'New': r.newExceptions,
    }))), 'Run log');

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    XLSX.writeFile(wb, 'exceptions_' + stamp + '.xlsx');
  }

  // Plain-text summary for the daily email.
  function summaryText(newOnes, openOnes, stats) {
    const lines = [];
    lines.push('Three-way match summary — ' + new Date().toLocaleDateString());
    lines.push('');
    lines.push('Match rate: ' + (stats.matchRate == null ? 'n/a' : Math.round(stats.matchRate * 1000) / 10 + '%') +
      ' (' + stats.pvMatched + ' of ' + stats.pvLines + ' PV lines)');
    lines.push('Open exceptions: ' + openOnes.length + '; waiting for review: ' + stats.review);
    lines.push('');
    lines.push('New exceptions since last summary: ' + newOnes.length);
    for (const e of newOnes.slice(0, 60)) {
      lines.push('- ' + e.type + ' | PV ' + (e.pvNo || '-') + ' | PO ' + (e.poNo || '-') + ' | PR ' + (e.prNo || '-') +
        ' | ' + (e.itemCode || e.desc || '') + ' | ' + e.diff);
    }
    if (newOnes.length > 60) lines.push('… and ' + (newOnes.length - 60) + ' more (see the Excel report).');
    return lines.join('\n');
  }

  return { exportWorkbook, summaryText, exceptionRows };
})();
