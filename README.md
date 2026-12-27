# Tomato Live – Dispatch Backend (rectified)

Node.js 22 / Express API, PostgreSQL, Redis GEO, BullMQ asynchronous dispatch worker, JWT role auth, signed payment webhook, SSE event tracking.

## Run on Windows PowerShell
1. Install/start Docker Desktop in Linux-container mode.
2. Copy env: `Copy-Item .env.example .env`
3. Set a long random `JWT_SECRET` in `.env`. Keep `PAYMENT_WEBHOOK_SECRET=whsec_aiopen_r2_test` for the evaluator.
4. Start all services: `docker compose up --build`
5. Open `http://localhost:3000/docs` and `http://localhost:3000/api/health`.

Compose sets the internal container addresses (`postgres` and `redis`) automatically. The API runs the SQL schema on startup. Do not manually run the schema a second time unless needed.

Stop: `Ctrl+C`, then `docker compose down`. Reset local database: `docker compose down -v`.

## Authentication and evaluator actors
`POST /api/eval/actors` is enabled by `ENABLE_EVAL_ACTORS=true`. Body:
```json
{"riders":2,"restaurants":1,"customers":1,"near":{"lat":13.0827,"lng":80.2707},"rider_capacity":2}
```
It returns the required `{riders:[{id,token,capacity}],restaurants:[{id,token}],customers:[{id,token}]}` shape. Use `Authorization: Bearer <token>`.

## API endpoints
- `POST /api/orders` — customer JWT, `Idempotency-Key`; accepts `{restaurant_id,total,lat,lng}` or `{restaurant_id,items:[{name,quantity,price}],dropoff_lat,dropoff_lng}`.
- `POST /api/orders/{id}/status` — restaurant advances `PLACED -> ACCEPTED -> READY`; assigned rider advances `READY -> PICKED_UP -> DELIVERED`; admin can manage transitions.
- `POST /api/riders/{id}/location` — rider GPS ping; send every 5 seconds.
- `GET /api/riders/{id}/offers`
- `POST /api/riders/{id}/offers/{offerId}/accept`
- `GET /api/orders/{id}`
- `GET /api/orders/{id}/track` — SSE stream with status, assignment, offer and location events.
- `POST /api/payments/webhook` — signed HMAC event.
- `POST /api/support/ask` — grounded order/payment/assignment/location lookup and operational delay classification.
- `GET /docs` — OpenAPI UI.

## Payment webhook
Set `PAYMENT_WEBHOOK_SECRET=whsec_aiopen_r2_test`. Signature is HMAC-SHA256 over the exact raw request bytes prefixed by `<unix-seconds>.`. Header: `X-Signature: t=<seconds>,v1=<hex>`. Timestamp tolerance is 300 seconds; event IDs are persisted to reject replay; amount must match the pending payment.

## Dispatch guarantees and behaviour
READY-order dispatch and delayed offer-expiry requests are written to a PostgreSQL transactional outbox in the same transaction as their state changes; the separate worker publishes outbox rows to BullMQ with at-least-once semantics. It locks the order row, checks active assignments and pending offers, then locks a candidate rider row and reserves capacity by incrementing `active_count` before creating one pending offer. A partial unique index permits only one pending offer per order and another partial unique index permits only one active assignment per order. Offers expire after 30 seconds using delayed BullMQ jobs; expiration releases reserved capacity and requeues the order. A late accept is rejected because the offer is no longer pending or its expiry timestamp has passed. Location freshness is checked against Redis metadata; pings older than 60 seconds are excluded from dispatch. A new rider ping re-enqueues READY orders that have no active assignment or pending offer.

## Live tracking and ETA
SSE polls persisted `order_events` and streams status, rider assignment and rider-location events. Rider location pings calculate a straight-line ETA at 25 km/h; this is an estimate, not road-routing ETA.

## Concurrency simulator
Run the simulator inside the running API container so it can use the Compose database address: `docker compose exec api node scripts/simulator.js`. It creates 100 riders and 300 customers, sends rider GPS pings every 5 seconds, creates and pays 300 orders, advances them to READY, polls rider offers, and automatically accepts available offers. It runs for a 2-minute evaluation window and queries PostgreSQL for duplicate active assignments and rider capacity violations. The test uses a disposable database because it creates hundreds of evaluator actors and orders. The expected capacity ceiling is 200 active assignments (100 riders x capacity 2); the remaining orders can legitimately stay unassigned. The report must show zero duplicate active assignments and zero capacity violations.

## Tests
`npm test` runs Node's built-in test runner. `tests/smoke.ps1` can check the health endpoint:
```powershell
.	ests\smoke.ps1
```
For load evaluation, run the simulator against a disposable database and monitor both API and worker logs. `scripts/verify-dispatch.sql` contains additional database invariant queries.

## Deployment
Deploy API and worker as separate always-on services using this same repository/image. Configure managed PostgreSQL and Redis. Set `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `ENABLE_EVAL_ACTORS=true`, `DISPATCH_RADIUS_KM=5`, `LOCATION_STALE_SECONDS=60`, and `OFFER_EXPIRY_SECONDS=30`. Keep API and worker running through the evaluation window. Never commit `.env`.

## Honest implementation scope
This project implements the API, JWT roles, order idempotency/state transitions, Redis GEO rider location freshness, queued dispatch, capacity reservation, expiring offers, PostgreSQL assignment constraints, HMAC webhook, SSE events, and database-grounded support classifications. The support endpoint is deterministic/database-grounded rather than a generative LLM agent. Road-network ETA, batch routing and surge pricing are not included. The 300-order simulator is included but must be executed against the Docker environment before claiming a measured load-test result.
