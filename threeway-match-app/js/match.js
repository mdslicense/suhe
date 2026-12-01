// Linking and comparison rules (PRD FR-1 .. FR-9). Pure function: files + settings -> exceptions + stats.
// Three-way equality is checked as two pairs: PR <-> PO (once per PO line) and PO <-> PV (once per PV line).
// PR = PO = PV holds exactly when both pairs match, and no difference is reported twice.
window.TWM = window.TWM || {};

TWM.match = (function () {
  const N = TWM.norm;
  const KEY_FIELDS = ['docNo', 'item', 'qty', 'uom', 'price', 'value', 'currency'];

  function prepare(files, settings) {
    const uomMap = N.uomLookup(settings.uomAliases || {});
    const threshold = settings.confidenceThreshold != null ? settings.confidenceThreshold : 80;
    const cats = settings.itemCategories || {};
    const all = [];
    for (const f of files) {
      (f.lines || []).forEach((l, i) => {
        const line = Object.assign({}, l);
        line._file = f.name;
        line._uploadedAt = f.uploadedAt || '';
        line._id = f.name + '#' + i;
        line.uom = N.uom(l.uomRaw, uomMap);
        line.itemKey = l.itemCode ? N.key(l.itemCode) : 'D:' + N.descKey(l.desc);
        line.category = l.category || cats[N.key(l.itemCode)] || 'Uncategorized';
        const low = KEY_FIELDS.filter((k) => l.conf && l.conf[k] != null && l.conf[k] < threshold);
        line.lowFields = low.map((k) => k + ' (' + Math.round(l.conf[k]) + '%)');
        line.held = !l.reviewed && (low.length > 0 || !l.docNo || (l.notes && l.notes.length > 0));
        all.push(line);
      });
    }
    return all;
  }

  // Group lines into documents. If the same document number arrives in several files, the most
  // recently uploaded file wins (a corrected re-send replaces the old one).
  function groupDocs(lines) {
    const docs = { PR: {}, PO: {}, PV: {} };
    const latest = {};
    for (const l of lines) {
      if (!l.docNo || !docs[l.docType]) continue;
      const k = l.docType + '|' + l.docNo;
      if (!latest[k] || l._uploadedAt > latest[k].at) latest[k] = { at: l._uploadedAt, file: l._file };
    }
    for (const l of lines) {
      if (!l.docNo || !docs[l.docType]) continue;
      const k = l.docType + '|' + l.docNo;
      if (latest[k].file !== l._file) { l.superseded = true; continue; }
      const d = docs[l.docType][l.docNo] || (docs[l.docType][l.docNo] = {
        type: l.docType, docNo: l.docNo, linkNo: '', supplier: '', currency: '', date: '', lines: [], byKey: {}, file: l._file,
      });
      d.linkNo = d.linkNo || l.linkNo;
      d.supplier = d.supplier || l.supplier;
      d.currency = d.currency || l.currency;
      d.date = d.date || l.date;
      // nth occurrence of the same item in one document pairs with the nth occurrence in the other.
      let k2 = l.itemKey, n = 1;
      while (d.byKey[k2]) { n++; k2 = l.itemKey + '#' + n; }
      l.matchKey = k2;
      d.byKey[k2] = l;
      d.lines.push(l);
    }
    return docs;
  }

  function snap(l) {
    if (!l) return null;
    return {
      qty: l.qty, uom: l.uom, uomRaw: l.uomRaw, price: l.price, value: l.value, currency: l.currency,
      source: l._file + (l.source && l.source.loc ? ' · ' + l.source.loc : ''),
    };
  }

  function run(files, settings) {
    const all = prepare(files, settings);
    const docs = groupDocs(all);
    const lines = all.filter((l) => !l.superseded); // older copies of re-sent documents are ignored
    const exceptions = [];
    const dec = (cur) => N.decimalsFor(cur, settings);
    const flagged = new Set(); // line ids involved in an exception

    function add(ex, involved) {
      ex.key = [ex.type, ex.pair, ex.prNo || '', ex.poNo || '', ex.pvNo || '', ex.itemKey || '', ex.extraKey || ''].join('|');
      delete ex.extraKey;
      ex.atRisk = ex.atRisk || 0;
      exceptions.push(ex);
      (involved || []).forEach((l) => l && flagged.add(l._id));
    }

    function base(prL, poL, pvL, prNo, poNo, pvNo, pair) {
      const any = pvL || poL || prL;
      return {
        pair, prNo: prNo || '', poNo: poNo || '', pvNo: pvNo || '',
        supplier: (pvL && pvL.supplier) || (poL && poL.supplier) || (prL && prL.supplier) || '',
        itemKey: any ? any.matchKey || any.itemKey : '',
        itemCode: any ? any.itemCode : '', desc: any ? any.desc : '', category: any ? any.category : 'Uncategorized',
        currency: (pvL && pvL.currency) || (poL && poL.currency) || (prL && prL.currency) || '',
        pr: snap(prL), po: snap(poL), pv: snap(pvL), diff: '', diffAmount: null, pending: false,
      };
    }

    // Compare one pair of lines: a = earlier document, b = later document.
    function comparePair(a, b, ctx) {
      if (a.held || b.held) return;
      const A = a.docType, B = b.docType;
      const mk = (type, diff, amount, atRisk) => {
        const ex = base(ctx.pr, ctx.po, ctx.pv, ctx.prNo, ctx.poNo, ctx.pvNo, A + '-' + B);
        ex.type = type; ex.diff = diff; ex.diffAmount = amount; ex.atRisk = atRisk || 0;
        add(ex, [a, b]);
      };
      const cur = b.currency || a.currency;
      const d = dec(cur);
      const money = (x) => N.fmt(x, d);
      const toPay = B === 'PV';

      // FR-5 currency (PR currency optional)
      if (a.currency && b.currency && a.currency !== b.currency) {
        mk('Currency mismatch', A + ' in ' + a.currency + ', ' + B + ' in ' + b.currency, null, toPay ? Math.abs(b.value || 0) : 0);
      }
      // FR-2 unit of measure, after alias normalization; always an exception even if numbers match
      if (a.uom !== b.uom) {
        mk('UoM mismatch', 'Unit differs: ' + A + ' in ' + (a.uom || '(blank)') + ', ' + B + ' in ' + (b.uom || '(blank)') +
          (N.eq(a.qty, b.qty) ? ' (same quantity ' + N.fmt(a.qty) + ')' : ''), null, toPay ? Math.abs(b.value || 0) : 0);
      }
      // FR-1 quantity, exact
      if (!N.eq(a.qty, b.qty)) {
        const gap = N.canon((b.qty || 0) - (a.qty || 0));
        mk('Quantity mismatch', B + ' qty ' + N.fmt(b.qty) + ' vs ' + A + ' qty ' + N.fmt(a.qty) + ' (' + (gap > 0 ? '+' : '') + N.fmt(gap) + ' ' + (b.uom || '') + ')', null, 0);
      }
      // FR-3 unit price, exact; PR price only when present
      if (a.price != null && b.price != null && !N.eq(a.price, b.price)) {
        const gap = N.canon(b.price - a.price);
        mk('Price mismatch', B + ' price ' + money(b.price) + ' vs ' + A + ' ' + money(a.price) + ' (' + (gap > 0 ? '+' : '') + money(gap) + ' per unit)', gap, 0);
      } else if (a.price == null && b.price != null && A !== 'PR') {
        mk('Price mismatch', A + ' has no unit price', null, 0);
      }
      // FR-4 value: qty x price = value on each document, and values equal, to currency decimals
      const notes = [];
      for (const l of [a, b]) {
        if (l.price != null && l.value != null && l.qty != null) {
          const calc = N.roundDec(l.qty * l.price, d);
          if (calc !== N.roundDec(l.value, d)) notes.push(l.docType + ' line value ' + money(l.value) + ' ≠ qty × price ' + money(calc));
        }
      }
      let gap = null;
      if (a.value != null && b.value != null) {
        gap = N.roundDec(b.value - a.value, d);
        if (gap !== 0) notes.push(B + ' value ' + money(b.value) + ' vs ' + A + ' ' + money(a.value) + ' (' + (gap > 0 ? '+' : '') + money(gap) + ')');
      }
      if (notes.length) mk('Value mismatch', notes.join('; '), gap, toPay ? Math.abs(gap || 0) : 0);
    }

    // ---- PR <-> PO ----
    const prOfPoLine = {};
    for (const po of Object.values(docs.PO)) {
      const pr = po.linkNo ? docs.PR[po.linkNo] : null;
      if (!po.linkNo || !pr) {
        const ex = base(null, po.lines[0], null, po.linkNo, po.docNo, '', 'PR-PO');
        ex.type = 'Missing PR';
        ex.itemKey = ''; ex.itemCode = ''; ex.desc = po.lines.length + ' line(s)'; ex.po = null;
        ex.pending = !!po.linkNo;
        ex.diff = po.linkNo ? 'PO refers to ' + po.linkNo + ', which is not on file yet (pending)' : 'PO has no PR number';
        add(ex, po.lines);
        continue;
      }
      const used = new Set();
      for (const l of po.lines) {
        const p = pr.byKey[l.matchKey];
        if (!p) {
          if (l.held) continue;
          const ex = base(null, l, null, pr.docNo, po.docNo, '', 'PR-PO');
          ex.type = 'Missing line'; ex.diff = 'On PO but not on PR ' + pr.docNo;
          add(ex, [l]);
          continue;
        }
        used.add(p.matchKey);
        prOfPoLine[l._id] = p;
        comparePair(p, l, { pr: p, po: l, pv: null, prNo: pr.docNo, poNo: po.docNo, pvNo: '' });
      }
      for (const p of pr.lines) {
        if (used.has(p.matchKey) || p.held) continue;
        const ex = base(p, null, null, pr.docNo, po.docNo, '', 'PR-PO');
        ex.type = 'Missing line'; ex.diff = 'On PR but not on PO ' + po.docNo;
        add(ex, [p]);
      }
    }

    // ---- PO <-> PV ----
    const payments = {}; // poNo|lineKey -> [{pv, line}]
    const pvsOfPo = {};
    for (const pv of Object.values(docs.PV)) {
      const po = pv.linkNo ? docs.PO[pv.linkNo] : null;
      if (!pv.linkNo || !po) {
        const total = pv.lines.reduce((s, l) => s + (l.value || 0), 0);
        const ex = base(null, null, pv.lines[0], '', pv.linkNo, pv.docNo, 'PO-PV');
        ex.type = 'Missing PO';
        ex.itemKey = ''; ex.itemCode = ''; ex.desc = pv.lines.length + ' line(s)'; ex.pv = null;
        ex.pending = !!pv.linkNo;
        ex.diff = pv.linkNo ? 'PV refers to ' + pv.linkNo + ', which is not on file yet (pending)' : 'PV has no PO number';
        ex.diffAmount = N.roundDec(total, dec(pv.currency)); ex.atRisk = Math.abs(ex.diffAmount || 0);
        add(ex, pv.lines);
        continue;
      }
      (pvsOfPo[po.docNo] = pvsOfPo[po.docNo] || []).push(pv);
      for (const l of pv.lines) {
        const o = po.byKey[l.matchKey];
        if (!o) {
          if (l.held) continue;
          const ex = base(null, null, l, po.linkNo, po.docNo, pv.docNo, 'PO-PV');
          ex.type = 'Missing line'; ex.diff = 'Paid on PV but not on PO ' + po.docNo;
          ex.diffAmount = l.value; ex.atRisk = Math.abs(l.value || 0);
          add(ex, [l]);
          continue;
        }
        const k = po.docNo + '|' + o.matchKey;
        (payments[k] = payments[k] || []).push({ pv, line: l, poLine: o });
        comparePair(o, l, { pr: prOfPoLine[o._id] || null, po: o, pv: l, prNo: po.linkNo, poNo: po.docNo, pvNo: pv.docNo });
      }
    }
    // PO lines not paid on any of the PO's PVs (only for POs that have at least one PV).
    for (const [poNo, pvs] of Object.entries(pvsOfPo)) {
      const po = docs.PO[poNo];
      for (const o of po.lines) {
        if (o.held || payments[poNo + '|' + o.matchKey]) continue;
        const ex = base(prOfPoLine[o._id] || null, o, null, po.linkNo, poNo, pvs.map((p) => p.docNo).join(', '), 'PO-PV');
        ex.type = 'Missing line'; ex.diff = 'On PO but not paid on ' + (pvs.length > 1 ? 'any PV' : 'PV ' + pvs[0].docNo);
        add(ex, [o]);
      }
    }
    // FR-8 duplicate payment: same PO line on more than one PV.
    for (const list of Object.values(payments)) {
      const distinct = [];
      for (const p of list) if (!distinct.some((d) => d.pv.docNo === p.pv.docNo)) distinct.push(p);
      if (distinct.length < 2) continue;
      distinct.sort((x, y) => String(x.pv.date).localeCompare(String(y.pv.date)) || x.pv.docNo.localeCompare(y.pv.docNo));
      for (let i = 1; i < distinct.length; i++) {
        const p = distinct[i];
        const ex = base(prOfPoLine[p.poLine._id] || null, p.poLine, p.line, p.poLine.linkNo, p.poLine.docNo, p.pv.docNo, 'PO-PV');
        ex.type = 'Duplicate payment';
        ex.diff = 'PO line already paid on ' + distinct.slice(0, i).map((d) => d.pv.docNo).join(', ');
        ex.diffAmount = p.line.value; ex.atRisk = Math.abs(p.line.value || 0);
        add(ex, [p.line]);
      }
    }

    // Extraction needs review: held lines (low confidence, ambiguous numbers, missing doc no.).
    for (const l of lines) {
      if (!l.held) continue;
      const ex = base(l.docType === 'PR' ? l : null, l.docType === 'PO' ? l : null, l.docType === 'PV' ? l : null,
        l.docType === 'PR' ? l.docNo : (l.docType === 'PO' ? l.linkNo : ''),
        l.docType === 'PO' ? l.docNo : (l.docType === 'PV' ? l.linkNo : ''),
        l.docType === 'PV' ? l.docNo : '', l.docType);
      ex.type = 'Extraction needs review';
      ex.extraKey = l._id;
      const why = [];
      if (!l.docNo) why.push('no ' + l.docType + ' number found');
      if (l.lowFields.length) why.push('low confidence: ' + l.lowFields.join(', '));
      (l.notes || []).forEach((n) => why.push(n));
      ex.diff = why.join('; ');
      ex.lineId = l._id;
      add(ex, [l]);
    }

    const pvLines = lines.filter((l) => l.docType === 'PV');
    const pvMatched = pvLines.filter((l) => {
      if (flagged.has(l._id) || l.held) return false;
      const pv = docs.PV[l.docNo];
      const po = pv && docs.PO[pv.linkNo];
      const o = po && po.byKey[l.matchKey];
      if (!o || flagged.has(o._id)) return false;
      const p = prOfPoLine[o._id];
      return !!p && !flagged.has(p._id);
    }).length;

    return {
      exceptions,
      lines,
      docs,
      stats: {
        docs: { PR: Object.keys(docs.PR).length, PO: Object.keys(docs.PO).length, PV: Object.keys(docs.PV).length },
        lines: lines.length,
        pvLines: pvLines.length,
        pvMatched,
        matchRate: pvLines.length ? pvMatched / pvLines.length : null,
        review: lines.filter((l) => l.held).length,
      },
    };
  }

  return { run };
})();
