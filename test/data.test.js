'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { cleanRows, aggregate, summarise } = require('../lib/data');

const row = (over = {}) => ({
  date: '2026-10-01', service: 'auth-api', region: 'ap-south-1',
  requests: 1000, errors: 10, p95_ms: 100, cost_usd: 10, ...over,
});

test('exact duplicate rows are removed once', () => {
  const { rows, quality } = cleanRows([row(), row()]);
  assert.equal(rows.length, 1);
  assert.equal(quality.duplicatesRemoved, 1);
});

test('null p95 is excluded from latency, not counted as zero', () => {
  const s = summarise([row(), row({ date: '2026-10-02', p95_ms: null })]);
  assert.equal(s.services[0].avgP95Ms, 100);
  assert.equal(s.dataQuality.nullP95, 1);
});

test('negative cost is treated as missing', () => {
  const { rows, quality } = cleanRows([row({ cost_usd: -5 })]);
  assert.equal(rows[0].cost_usd, null);
  assert.equal(quality.negativeCost, 1);
  assert.equal(aggregate(rows).totalCostUsd, 0);
});

test('case-variant service row is quarantined, not merged', () => {
  const { rows, quality } = cleanRows([row(), row({ service: 'Payments-API', requests: 999999 })]);
  assert.equal(rows.length, 1);
  assert.equal(quality.quarantined.length, 1);
});

test('error rate is errors/requests as a percentage', () => {
  assert.equal(aggregate(cleanRows([row()]).rows).errorRatePct, 1);
});

test('worsening service raises an alert', () => {
  const rows = [];
  for (let d = 1; d <= 14; d++) {
    rows.push(row({
      date: `2026-10-${String(d).padStart(2, '0')}`,
      service: 'search',
      errors: d <= 7 ? 10 : 50, // 1% -> 5%
    }));
  }
  const s = summarise(rows);
  assert.equal(s.alerts.length, 1);
  assert.equal(s.alerts[0].service, 'search');
});

test('service and date filters apply', () => {
  const s = summarise(
    [row(), row({ service: 'ledger' }), row({ date: '2026-10-05' })],
    { service: 'auth-api', from: '2026-10-02', to: '2026-10-31' }
  );
  assert.equal(s.kpis.totalRequests, 1000);
});
