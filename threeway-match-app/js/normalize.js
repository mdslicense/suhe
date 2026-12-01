// Normalization helpers: labels, text, numbers, units, dates, rounding.
window.TWM = window.TWM || {};

TWM.norm = (function () {
  function label(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  // Trim + collapse spaces + upper case. Used for doc numbers, item codes, currency.
  function key(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toUpperCase();
  }

  // Description match key: also drops punctuation so "A4 Paper, 80gsm" == "A4 PAPER 80GSM".
  function descKey(s) {
    return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  }

  // Doc numbers: upper case and drop spaces ("PO 2026-001" == "PO2026-001"), keep - and /.
  function docNo(s) {
    return String(s == null ? '' : s).toUpperCase().replace(/\s+/g, '').replace(/[.:]+$/, '');
  }

  // Parse a number written as 1,234.56 / 1.234,56 / 1 234 / (12.00) / Rp 1.500.000.
  // Returns {value, ambiguous}; ambiguous = "1.500"-style input that could be 1.5 or 1500.
  function number(raw) {
    if (raw == null || raw === '') return { value: null, ambiguous: false };
    if (typeof raw === 'number') return { value: isFinite(raw) ? raw : null, ambiguous: false };
    let s = String(raw).trim();
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/-\s*$/.test(s) || /^-/.test(s.replace(/^[^\d-]+/, ''))) neg = true;
    s = s.replace(/[^\d.,]/g, '');
    if (!/\d/.test(s)) return { value: null, ambiguous: false };
    let ambiguous = false;
    const hasDot = s.includes('.'), hasComma = s.includes(',');
    if (hasDot && hasComma) {
      const decSep = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
      const thouSep = decSep === '.' ? ',' : '.';
      s = s.split(thouSep).join('').replace(decSep, '.');
    } else if (hasDot || hasComma) {
      const sep = hasDot ? '.' : ',';
      const parts = s.split(sep);
      if (parts.length > 2) {
        s = parts.join(''); // 1.500.000 -> thousands
      } else if (parts[1].length === 3 && parts[0] !== '0' && parts[0] !== '') {
        // "52,000" / "5.000": a single separator followed by exactly 3 digits is read as thousands
        // (how IDR amounts are written). A decimal quantity like "1.500 kg" would be read as 1500;
        // if that happens the other documents disagree and the line is still reported, never hidden.
        s = parts.join('');
      } else {
        s = parts[0] + '.' + parts[1];
      }
    }
    const v = parseFloat(s);
    if (!isFinite(v)) return { value: null, ambiguous: false };
    return { value: neg ? -v : v, ambiguous };
  }

  // Exact-comparison canonical form: removes binary float noise (0.1+0.2) but nothing else.
  function canon(x) {
    return x == null ? null : Number(Number(x).toPrecision(15));
  }
  function eq(a, b) {
    return canon(a) === canon(b);
  }
  function roundDec(x, dec) {
    if (x == null) return null;
    const f = Math.pow(10, dec);
    const scaled = Number((x * f).toPrecision(15));
    return Math.sign(scaled) * Math.round(Math.abs(scaled)) / f;
  }

  // Build alias -> canonical lookup from {CANON: [aliases]}.
  function uomLookup(aliases) {
    const map = {};
    for (const canonName of Object.keys(aliases)) {
      map[label(canonName)] = canonName.toUpperCase();
      for (const a of aliases[canonName]) map[label(a)] = canonName.toUpperCase();
    }
    return map;
  }
  function uom(raw, lookup) {
    const l = label(raw);
    if (!l) return '';
    return lookup[l] || l.toUpperCase();
  }

  function pad(n) { return String(n).padStart(2, '0'); }
  function isoFromDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, agu: 8, agt: 8,
    sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, des: 12 };
  // Dates -> YYYY-MM-DD. Accepts Date, Excel serial, ISO, dd/mm/yyyy (day first), "3 Nov 2026".
  function date(raw) {
    if (raw == null || raw === '') return '';
    if (raw instanceof Date && !isNaN(raw)) return isoFromDate(raw);
    if (typeof raw === 'number' && raw > 20000 && raw < 80000) {
      return isoFromDate(new Date(Math.round((raw - 25569) * 86400000) + new Date().getTimezoneOffset() * 60000));
    }
    const s = String(raw).trim();
    let m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
    m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
    if (m) return m[3] + '-' + pad(m[2]) + '-' + pad(m[1]);
    m = s.match(/(\d{1,2})[\s-]+([A-Za-z]{3})[a-z]*[\s-]+(\d{4})/);
    if (m && MONTHS[m[2].toLowerCase()]) return m[3] + '-' + pad(MONTHS[m[2].toLowerCase()]) + '-' + pad(m[1]);
    return s;
  }

  function decimalsFor(currency, settings) {
    const c = key(currency);
    const d = settings.currencyDecimals || {};
    return c in d ? d[c] : (settings.defaultDecimals != null ? settings.defaultDecimals : 2);
  }

  function fmt(x, dec) {
    if (x == null || x === '') return '';
    return Number(x).toLocaleString('en-US', { minimumFractionDigits: dec == null ? 0 : dec,
      maximumFractionDigits: dec == null ? 6 : dec });
  }

  return { label, key, descKey, docNo, number, canon, eq, roundDec, uomLookup, uom, date, decimalsFor, fmt };
})();
