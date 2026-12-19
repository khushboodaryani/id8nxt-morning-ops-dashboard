'use strict';
const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString('en-IN');

async function load() {
  const params = new URLSearchParams({
    service: $('service').value,
    from: $('from').value,
    to: $('to').value,
  });
  const data = await (await fetch(`/api/summary?${params}`)).json();

  if ($('service').options.length === 1) {
    data.availableServices.forEach((s) => $('service').add(new Option(s, s)));
    $('from').value = data.dateRange.from;
    $('to').value = data.dateRange.to;
  }
  $('range').textContent = `${data.dateRange.from} to ${data.dateRange.to} · ${data.kpis.days} days in view`;

  $('alerts').innerHTML = data.alerts
    .map((a) => `<div class="alert">⚠ ${a.message}</div>`)
    .join('');

  $('k-requests').textContent = fmt(data.kpis.totalRequests);
  $('k-errors').textContent = `${data.kpis.errorRatePct.toFixed(2)}%`;
  $('k-cost').textContent = `$${fmt(data.kpis.totalCostUsd)}`;
  const worst = data.services[0];
  $('k-worst').textContent = worst ? `${worst.service} (${worst.errorRatePct.toFixed(2)}%)` : '–';

  const max = Math.max(...data.daily.map((d) => d.errorRatePct), 0.01);
  $('chart').innerHTML = data.daily
    .map(
      (d) =>
        `<div class="bar" title="${d.date}: ${d.errorRatePct.toFixed(2)}%" style="height:${Math.max(
          2,
          (d.errorRatePct / max) * 100
        )}%"></div>`
    )
    .join('');

  $('rows').innerHTML = data.services
    .map(
      (s) => `<tr>
        <td>${s.service}<br><small>${s.region} · ${s.daysReported} days</small></td>
        <td>${fmt(s.totalRequests)}</td>
        <td>${s.errorRatePct.toFixed(2)}%</td>
        <td>${s.avgP95Ms ?? '–'} ms</td>
        <td>${s.maxP95Ms ?? '–'} ms</td>
        <td>$${fmt(s.totalCostUsd)}</td>
        <td class="${s.trendDeltaPctPoints > 0.2 ? 'bad' : 'ok'}">
          ${s.errorRatePrior7Pct}% → ${s.errorRateLast7Pct}%</td>
      </tr>`
    )
    .join('');

  const q = data.dataQuality;
  $('quality').textContent =
    `Data quality: ${q.inputRows} rows in, ${q.duplicatesRemoved} duplicate removed, ` +
    `${q.nullP95} missing p95 excluded from latency, ${q.negativeCost} negative cost treated as missing, ` +
    `${q.quarantined.length} suspect row quarantined (see README).`;
}

['service', 'from', 'to'].forEach((id) => $(id).addEventListener('change', load));
$('reset').addEventListener('click', () => location.reload());
load();
