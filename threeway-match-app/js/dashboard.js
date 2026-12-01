// Dashboard charts (Chart.js). Single-series bar charts: one hue, thin rounded bars, recessive grid,
// hover tooltips, and every chart also has the numbers in a table view (accessibility).
window.TWM = window.TWM || {};

TWM.dashboard = (function () {
  const charts = {};

  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

  function countBy(list, f) {
    const m = {};
    list.forEach((e) => { const k = f(e) || '(blank)'; m[k] = (m[k] || 0) + 1; });
    return m;
  }

  function topN(m, n) {
    const entries = Object.entries(m).sort((a, b) => b[1] - a[1]);
    if (entries.length <= n) return entries;
    const head = entries.slice(0, n - 1);
    head.push(['Other', entries.slice(n - 1).reduce((s, e) => s + e[1], 0)]);
    return head;
  }

  function bar(id, entries, label) {
    const el = document.getElementById(id);
    if (!el) return;
    if (charts[id]) charts[id].destroy();
    const ink = css('--ink-2'), grid = css('--grid'), series = css('--series-1');
    el.parentElement.style.height = Math.max(140, entries.length * 30 + 40) + 'px';
    charts[id] = new Chart(el, {
      type: 'bar',
      data: { labels: entries.map((e) => e[0]), datasets: [{ label, data: entries.map((e) => e[1]), backgroundColor: series,
        hoverBackgroundColor: series, borderRadius: 4, borderSkipped: 'start', maxBarThickness: 18 }] },
      options: {
        indexAxis: 'y', responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: { label: (c) => label + ': ' + c.parsed.x } } },
        scales: {
          x: { beginAtZero: true, ticks: { precision: 0, color: ink }, grid: { color: grid }, border: { display: false } },
          y: { ticks: { color: ink, autoSkip: false }, grid: { display: false }, border: { color: grid } },
        },
      },
    });
    const tbl = document.getElementById(id + '-table');
    if (tbl) {
      tbl.innerHTML = '<table class="mini"><thead><tr><th>' + label.split(' by ')[0] + '</th><th class="num">Count</th></tr></thead><tbody>' +
        entries.map((e) => '<tr><td>' + TWM.ui.esc(e[0]) + '</td><td class="num">' + e[1] + '</td></tr>').join('') + '</tbody></table>';
    }
  }

  function render(open) {
    if (typeof Chart === 'undefined') return;
    const order = TWM.EXCEPTION_TYPES;
    const byType = countBy(open, (e) => e.type);
    bar('chart-type', order.filter((t) => byType[t]).map((t) => [t, byType[t]]), 'Open exceptions');
    bar('chart-supplier', topN(countBy(open, (e) => e.supplier), 10), 'Open exceptions');
    bar('chart-category', topN(countBy(open, (e) => e.category), 10), 'Open exceptions');
    const buckets = [['0–7 days', 0], ['8–14 days', 0], ['15–30 days', 0], ['Over 30 days', 0]];
    open.forEach((e) => {
      const d = e.ageDays || 0;
      buckets[d <= 7 ? 0 : d <= 14 ? 1 : d <= 30 ? 2 : 3][1]++;
    });
    bar('chart-ageing', buckets, 'Open exceptions');
  }

  return { render };
})();
