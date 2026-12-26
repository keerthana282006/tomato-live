# Tomato Live – Backend

Node.js + Express starter structure for the Tomato Live order dispatch and live tracking project.

## Stack

- Express REST API
- PostgreSQL for durable transactional data
- Redis GEO for rider locations
- BullMQ + Redis for asynchronous dispatch jobs
- JWT authentication and role-based authorization
- Server-Sent Events (SSE) for order tracking
- Swagger UI at `/docs`
- Jest + Supertest for tests

> This ZIP is a structured starter scaffold. The feature modules are organized and ready for implementation; it is not yet a completed M1–M7 submission. Implement and test each module before deployment.

## Requirements

- Node.js 20+
- Docker Desktop (recommended for local PostgreSQL and Redis)

## Setup

1. Extract the ZIP and open the `tomato-live` folder in VS Code.
2. Copy `.env.example` to `.env`.
3. Install dependencies:

   ```bash
   npm install
   ```

4. Start PostgreSQL and Redis:

   ```bash
   docker compose up -d
   ```

5. Start the API:

   ```bash
   npm run dev
   ```

6. Open:
   - Health: http://localhost:3000/api/health
   - Swagger: http://localhost:3000/docs

## Main API contract to implement

- `POST /api/orders` (Idempotency-Key)
- `POST /api/orders/:id/status`
- `POST /api/riders/:id/location`
- `POST /api/riders/:id/offers/:offerId/accept`
- `GET /api/orders/:id`
- `GET /api/orders/:id/track` (SSE)
- `POST /api/eval/actors`
- `GET /api/riders/:id/offers`
- `POST /api/payments/webhook`
- `POST /api/support/ask`

The required evaluation endpoint paths and webhook secret are represented in the environment template. Do not expose evaluation actor creation in production unless explicitly enabled.

## Suggested implementation order

1. M1: authentication, JWT roles, validation and error format
2. M2: order creation, idempotency and state machine
3. M3: rider location ingestion and offline detection
4. M4: BullMQ dispatch, expiring offers and transaction-safe assignment
5. M5: SSE tracking and ETA
6. M6: raw-body HMAC webhook verification and event idempotency
7. M7: grounded support tools and delay classification
8. Integration/race tests, simulator, deployment and walkthrough

## Important concurrency rule

Do not assign riders using an in-memory check alone. Assignment must run inside a PostgreSQL transaction, lock the order and rider rows, re-check offer expiry and rider capacity, then commit. Add database constraints to enforce one active assignment per order. Late offer acceptance must be rejected.

## Security notes

- Never commit `.env`.
- Replace `JWT_SECRET` with a long random secret.
- Keep the webhook secret in deployment environment variables.
- Verify webhook signatures against the exact raw request body and reject stale timestamps/replayed event IDs.
- Keep `ENABLE_EVAL_ACTORS=false` outside the evaluation environment.
