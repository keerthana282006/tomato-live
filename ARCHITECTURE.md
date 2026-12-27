# Tomato Live Architecture

```text
Customer / Restaurant / Rider
          |
     Express REST API
     JWT + validation
          |
   PostgreSQL transaction
    |       |        |
  orders  offers  assignments
    |                 |
    +---- order_events +----> SSE tracking
    |
 BullMQ queue (Redis)
    |
 Dispatch worker
    |
 Redis GEO nearest rider candidates
    |
 PostgreSQL order + rider row locks
    |
 one expiring offer / rider capacity reservation
```

## Implemented invariants
- Customer idempotency keys are unique per customer in PostgreSQL.
- Payment webhook validates timestamp and raw-body HMAC; webhook event IDs are unique.
- Payment must be `SUCCEEDED` before `PLACED -> ACCEPTED`.
- Order transitions are checked against an explicit transition table.
- READY dispatch is queued; the worker, not the HTTP request, selects a rider.
- The worker locks the order and candidate rider rows. Capacity is reserved before an offer is issued.
- A partial unique index limits an order to one pending offer and one active assignment.
- Offers expire after 30 seconds through delayed BullMQ jobs; expiry releases reserved capacity and retries.
- Location pings are written to Redis GEO and freshness metadata; dispatch ignores pings older than 60 seconds.
- Location, offer, assignment and status events are persisted and streamed through SSE.

## Known hardening still required
- Add a true multi-process PostgreSQL/Redis integration test that races hundreds of orders and accepts.
- Add automatic cleanup/retention for location GEO members and order events.
- Replace straight-line ETA with road-routing estimates.
- The support endpoint is deterministic and database-grounded; it is not an LLM-based tool-calling agent.
- Batch routing and surge pricing are not implemented.

## Concurrency and tracking hardening
- Rider acceptance, offer expiry, and order cancellation acquire locks in the consistent order `order -> offer -> rider` where applicable.
- Candidate riders are selected from Redis GEO and locked with `FOR UPDATE SKIP LOCKED`, so concurrent dispatch workers do not wait on a rider already being reserved by another transaction.
- Rider GPS updates trigger a Redis-throttled, bounded scan of up to 100 READY orders instead of enqueueing every READY order for every rider ping.
- BullMQ jobs use retry/backoff defaults and a stable dispatch job ID to reduce duplicate queue work.
- SSE uses actual event-stream line breaks and honors `Last-Event-ID` when a client reconnects.
- Support classification ignores stale GPS as a delay cause once an order is DELIVERED or CANCELLED.
- Payment signature verification is isolated and covered by unit tests for valid, forged, malformed, and stale signatures.

## Remaining limitations to disclose
- The outbox publisher is at-least-once; dispatch handlers must remain idempotent, and published outbox rows need retention/cleanup in a long-running production deployment.
- The 100-rider / 300-order simulator is included, but it must be run against the user's Docker environment before claiming the required load result.
- ETA remains a straight-line distance estimate at a configured average speed, not a road-network routing ETA.
- Support is deterministic and database-grounded; it is not yet a generative LLM tool-calling agent.
- Batch routing and surge pricing are not implemented.
