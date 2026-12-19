'use strict';
/**
 * Data cleaning + aggregation for the service-usage dataset.
 *
 * Rough edges found in the supplied file (see README for the full list):
 *  1. One exact duplicate row (payments-api, 2026-10-12) -> de-duplicated.
 *  2. Two rows with p95_ms = null -> kept for requests/errors/cost,
 *     excluded from latency averages (never treated as 0 ms).
 *  3. One negative cost_usd (-130.28, search 2026-10-09) -> treated as
 *     missing for cost totals, row otherwise kept.
 *  4. One row labelled "Payments-API" on 2026-10-19 whose volume/latency
 *     profile matches web-gateway, and web-gateway is missing that day.
 *     We do NOT silently reassign or merge it into payments-api (that would
 *     badly distort payments); it is quarantined and reported in
 *     dataQuality so a human can confirm with the data owner.
 *  5. web-gateway has no row on 2026-10-19 -> shown as a gap, not zero.
 */

function isValidDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}

function cleanRows(rawRows) {
  const quality = {
    inputRows: rawRows.length,
    duplicatesRemoved: 0,
    nullP95: 0,
    negativeCost: 0,
    quarantined: [],
    invalidRows: 0,
  };
  const seen = new Set();
  const rows = [];

  for (const raw of rawRows) {
    if (!raw || !isValidDate(raw.date) || typeof raw.service !== 'string' || !raw.service.trim()) {
      quality.invalidRows += 1;
      continue;
    }
    // Exact-duplicate guard (same date+service+all metrics).
    const key = JSON.stringify(raw);
    if (seen.has(key)) {
      quality.duplicatesRemoved += 1;
      continue;
    }
    seen.add(key);

    const service = raw.service.trim();
    // Case-variant service names are suspicious in this dataset: every real
    // service is lower-case, and the single "Payments-API" row does not look
    // like payments traffic at all. Quarantine instead of guessing.
    if (service !== service.toLowerCase()) {
      quality.quarantined.push({
        date: raw.date,
        service,
        reason:
          'Case-variant service name; volume/latency profile matches web-gateway (which is missing this day), not payments-api. Excluded from aggregates pending confirmation.',
        requests: raw.requests,
      });
      continue;
    }

    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const requests = num(raw.requests);
    const errors = num(raw.errors);
    let p95 = num(raw.p95_ms);
    let cost = num(raw.cost_usd);
    if (p95 === null) quality.nullP95 += 1;
    if (cost !== null && cost < 0) {
      quality.negativeCost += 1;
      cost = null; // treat as missing, do not let it reduce the bill
    }
    if (requests === null || errors === null || requests < 0 || errors < 0) {
      quality.invalidRows += 1;
      continue;
    }
    rows.push({
      date: raw.date,
      service,
      region: raw.region || 'unknown',
      requests,
      errors: Math.min(errors, requests),
      p95_ms: p95,
      cost_usd: cost,
    });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));
  return { rows, quality };
}

function aggregate(rows) {
  const totalRequests = rows.reduce((s, r) => s + r.requests, 0);
  const totalErrors = rows.reduce((s, r) => s + r.errors, 0);
  const costs = rows.filter((r) => r.cost_usd !== null);
  const totalCost = costs.reduce((s, r) => s + r.cost_usd, 0);
  return {
    totalRequests,
    totalErrors,
    errorRatePct: totalRequests ? (totalErrors / totalRequests) * 100 : 0,
    totalCostUsd: Math.round(totalCost * 100) / 100,
    days: new Set(rows.map((r) => r.date)).size,
  };
}

function byService(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.service)) map.set(r.service, []);
    map.get(r.service).push(r);
  }
  return [...map.entries()]
    .map(([service, rs]) => {
      const agg = aggregate(rs);
      const p95s = rs.filter((r) => r.p95_ms !== null).map((r) => r.p95_ms);
      // Trend: error rate of the last 7 days present vs the 7 before that.
      const sorted = [...rs].sort((a, b) => a.date.localeCompare(b.date));
      const rate = (xs) => {
        const req = xs.reduce((s, r) => s + r.requests, 0);
        return req ? (xs.reduce((s, r) => s + r.errors, 0) / req) * 100 : 0;
      };
      const last7 = rate(sorted.slice(-7));
      const prior7 = rate(sorted.slice(-14, -7));
      return {
        service,
        region: rs[0].region,
        daysReported: rs.length,
        ...agg,
        avgP95Ms: p95s.length ? Math.round(p95s.reduce((a, b) => a + b, 0) / p95s.length) : null,
        maxP95Ms: p95s.length ? Math.max(...p95s) : null,
        errorRateLast7Pct: round3(last7),
        errorRatePrior7Pct: round3(prior7),
        trendDeltaPctPoints: round3(last7 - prior7),
      };
    })
    .sort((a, b) => b.errorRatePct - a.errorRatePct);
}

function dailySeries(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.date)) map.set(r.date, []);
    map.get(r.date).push(r);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rs]) => ({ date, ...aggregate(rs) }));
}

/** Surface services getting worse on their own: last-7d error rate at
 *  least 1.5x the prior 7 days AND at least +0.2 percentage points. */
function alerts(services) {
  return services
    .filter(
      (s) =>
        s.errorRatePrior7Pct > 0 &&
        s.errorRateLast7Pct >= s.errorRatePrior7Pct * 1.5 &&
        s.trendDeltaPctPoints >= 0.2
    )
    .map((s) => ({
      service: s.service,
      message: `${s.service} error rate rose from ${s.errorRatePrior7Pct}% to ${s.errorRateLast7Pct}% (last 7 days vs prior 7).`,
    }));
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function summarise(rawRows, { service = 'all', from = null, to = null } = {}) {
  const { rows, quality } = cleanRows(rawRows);
  const filtered = rows.filter(
    (r) =>
      (service === 'all' || r.service === service) &&
      (!from || r.date >= from) &&
      (!to || r.date <= to)
  );
  const services = byService(filtered);
  return {
    filters: { service, from, to },
    kpis: aggregate(filtered),
    services,
    daily: dailySeries(filtered),
    alerts: alerts(services),
    dataQuality: quality,
    availableServices: [...new Set(rows.map((r) => r.service))].sort(),
    dateRange: rows.length ? { from: rows[0].date, to: rows[rows.length - 1].date } : null,
  };
}

module.exports = { cleanRows, aggregate, byService, dailySeries, alerts, summarise };
