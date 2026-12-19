# Morning Ops Dashboard (ID8NXT take-home)

The first page an operations lead opens: 30 days of usage data for 8 services,
built for a ten-minute morning check. Zero dependencies — plain Node.js API
plus a small vanilla-JS page, so it runs anywhere Node 18+ does.

## Run

```bash
npm start        # http://localhost:3000
npm test         # data-cleaning / aggregation tests
```

## What it shows

- **Decision numbers first:** total requests, overall error rate, total cost,
  and the service that most needs attention.
- **It surfaces problems on its own:** any service whose last-7-days error
  rate is ≥1.5× the prior 7 days (and +0.2pp) gets an alert banner.
  In this dataset that fires for **search**: error rate climbs from ~0.7% to
  ~3.6% and p95 from ~250 ms to ~1,389 ms over 22–30 Oct — the clear
  "act on this today" story in the data.
- Daily error-rate chart, per-service table (requests, error rate, avg/max
  p95, cost, 7-day trend), filter by service and date range.
- API: `GET /api/summary?service=search&from=2026-10-01&to=2026-10-30`

## Data rough edges found, and what I did

| Issue | Handling |
|---|---|
| Exact duplicate row (`payments-api`, 2026-10-12) | De-duplicated; counted in the footer |
| `p95_ms: null` on 2 rows | Kept for volume/errors/cost; excluded from latency averages (never 0 ms) |
| Negative `cost_usd` (-130.28, `search`, 2026-10-09) | Treated as missing so it cannot reduce the bill |
| Row labelled `Payments-API` on 2026-10-19 with ~588k requests / 46 ms p95, while `web-gateway` is missing that day | **Quarantined, not merged or reassigned.** Its profile matches web-gateway, not payments (~95k requests / ~180 ms). Silently merging it would distort payments; silently renaming it would invent data. It is excluded from aggregates and reported in `dataQuality.quarantined` for the data owner to confirm |
| `web-gateway` missing 2026-10-19 | Shown as 29 days reported — a gap, not zero traffic |

All cleaning lives in `lib/data.js` and is covered by `test/data.test.js`.

## Structure

```
server.js          zero-dependency HTTP server (API + static files)
lib/data.js        cleaning, aggregation, trend/alert logic
public/            dashboard page (HTML/CSS/vanilla JS)
data/              supplied dataset (service-usage.json)
test/              node:test suite
```

## With more time

- Confirm the quarantined row with the data owner and backfill web-gateway.
- Per-service p95 trend chart (search latency tells the same story as errors).
- Alert thresholds per service instead of one global rule; cost-per-1k-requests
  to spot spend anomalies like the negative-cost row at source.
