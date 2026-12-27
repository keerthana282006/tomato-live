CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, email text UNIQUE NOT NULL,
 password_hash text, role text NOT NULL CHECK(role IN ('customer','restaurant','rider','admin')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS restaurants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE REFERENCES users(id),
 name text NOT NULL, lat double precision NOT NULL, lng double precision NOT NULL
);
CREATE TABLE IF NOT EXISTS riders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE REFERENCES users(id),
 capacity int NOT NULL DEFAULT 2 CHECK(capacity > 0), active_count int NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES users(id),
 restaurant_id uuid NOT NULL REFERENCES restaurants(id), status text NOT NULL DEFAULT 'PLACED',
 total numeric(12,2) NOT NULL CHECK(total >= 0), dropoff_lat double precision NOT NULL,
 dropoff_lng double precision NOT NULL, idempotency_key text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(customer_id,idempotency_key)
);
CREATE TABLE IF NOT EXISTS order_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
 item_name text NOT NULL, quantity int NOT NULL CHECK(quantity > 0), price numeric(12,2) NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE NOT NULL REFERENCES orders(id),
 amount numeric(12,2) NOT NULL, status text NOT NULL DEFAULT 'PENDING', provider_event_id text
);
CREATE TABLE IF NOT EXISTS webhook_events (
 id text PRIMARY KEY, received_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS offers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES orders(id),
 rider_id uuid NOT NULL REFERENCES riders(id), status text NOT NULL DEFAULT 'PENDING',
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS offers_rider_status_idx ON offers(rider_id,status);
CREATE TABLE IF NOT EXISTS assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES orders(id),
 rider_id uuid NOT NULL REFERENCES riders(id), status text NOT NULL DEFAULT 'ACTIVE',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_assignment_per_order ON assignments(order_id) WHERE status='ACTIVE';
CREATE TABLE IF NOT EXISTS order_events (
 id bigserial PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id), event_type text NOT NULL,
 payload jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS orders_status_created_idx ON orders(status,created_at);
CREATE INDEX IF NOT EXISTS riders_capacity_idx ON riders(active_count,capacity);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_offer_per_order ON offers(order_id) WHERE status='PENDING';
CREATE INDEX IF NOT EXISTS order_events_order_id_idx ON order_events(order_id,id);


-- Transactional outbox: dispatch and offer-expiry jobs are committed with database state changes.
CREATE TABLE IF NOT EXISTS dispatch_outbox (
 id bigserial PRIMARY KEY,
 job_name text NOT NULL CHECK(job_name IN ('dispatch-order', 'expire-offer')),
 job_key text NOT NULL UNIQUE,
 order_id uuid REFERENCES orders(id) ON DELETE CASCADE,
 payload jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now(),
 published_at timestamptz,
 attempts int NOT NULL DEFAULT 0,
 last_error text
);
CREATE UNIQUE INDEX IF NOT EXISTS one_unpublished_dispatch_outbox_per_order
 ON dispatch_outbox(order_id)
 WHERE job_name = 'dispatch-order' AND published_at IS NULL;
CREATE INDEX IF NOT EXISTS dispatch_outbox_pending_idx
 ON dispatch_outbox(created_at)
 WHERE published_at IS NULL;
