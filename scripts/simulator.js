
import crypto from "node:crypto";
import pg from "pg";

const { Client } = pg;

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const WEBHOOK_SECRET =
    process.env.PAYMENT_WEBHOOK_SECRET || "whsec_aiopen_r2_test";
const DATABASE_URL = process.env.DATABASE_URL;

const RIDER_COUNT = Number(process.env.SIM_RIDERS || 100);
const ORDER_COUNT = Number(process.env.SIM_ORDERS || 300);

const RUN_WINDOW_MS = 120_000;
const near = { lat: 13.0827, lng: 80.2707 };

async function api(path, method = "GET", body, token, extraHeaders = {}) {
    const headers = { ...extraHeaders };

    if (body !== undefined) {
        headers["Content-Type"] = "application/json";
    }

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${BASE_URL}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body)
    });

    const responseText = await response.text();

    let data;

    try {
        data = responseText ? JSON.parse(responseText) : null;
    } catch {
        data = responseText;
    }

    if (!response.ok) {
        const error = new Error(
            `${method} ${path} -> ${response.status}: ${responseText}`
        );

        error.status = response.status;
        throw error;
    }

    return data;
}

async function withConcurrency(items, limit, task) {
    let next = 0;

    const workers = Array.from(
        { length: Math.min(limit, items.length) },
        async () => {
            while (true) {
                const index = next++;

                if (index >= items.length) {
                    return;
                }

                await task(items[index], index);
            }
        }
    );

    await Promise.all(workers);
}

const startedAt = Date.now();

const actors = await api("/api/eval/actors", "POST", {
    riders: RIDER_COUNT,
    restaurants: 1,
    customers: ORDER_COUNT,
    near,
    rider_capacity: 2
});

const restaurant = actors.restaurants[0];

let running = true;
let acceptedCount = 0;
let acceptErrors = 0;
let pingErrors = 0;

const riderLoops = actors.riders.flatMap((rider) => [
    // Rider GPS location updates every 5 seconds.
    (async () => {
        while (running) {
            try {
                await api(
                    `/api/riders/${rider.id}/location`,
                    "POST",
                    {
                        lat: near.lat + (Math.random() - 0.5) * 0.01,
                        lng: near.lng + (Math.random() - 0.5) * 0.01
                    },
                    rider.token
                );
            } catch (error) {
                pingErrors++;

                if (pingErrors <= 5) {
                    console.error("GPS ping:", error.message);
                }
            }

            await new Promise((resolve) => setTimeout(resolve, 5000));
        }
    })(),

    // Rider checks and accepts available offers.
    (async () => {
        while (running) {
            try {
                const result = await api(
                    `/api/riders/${rider.id}/offers`,
                    "GET",
                    undefined,
                    rider.token
                );

                for (const offer of result.offers || []) {
                    try {
                        await api(
                            `/api/riders/${rider.id}/offers/${offer.offer_id}/accept`,
                            "POST",
                            {},
                            rider.token
                        );

                        acceptedCount++;
                    } catch (error) {
                        if (error.status !== 409) {
                            acceptErrors++;

                            if (acceptErrors <= 5) {
                                console.error("Offer accept:", error.message);
                            }
                        }
                    }
                }
            } catch (error) {
                acceptErrors++;

                if (acceptErrors <= 5) {
                    console.error("Offer polling:", error.message);
                }
            }

            await new Promise((resolve) => setTimeout(resolve, 1000));
        }
    })()
]);

const customers = actors.customers;
const orderIds = [];
const failures = [];

try {
    await withConcurrency(customers, 25, async (customer, index) => {
        try {
            const key = `stress-${crypto.randomUUID()}`;

            const order = await api(
                "/api/orders",
                "POST",
                {
                    restaurant_id: restaurant.id,
                    total: 100 + (index % 50),
                    dropoff_lat: near.lat + 0.002,
                    dropoff_lng: near.lng + 0.002
                },
                customer.token,
                { "Idempotency-Key": key }
            );

            orderIds.push(order.id);

            // Create payment webhook payload.
            const rawBody = JSON.stringify({
                id: `evt_${crypto.randomUUID()}`,
                type: "payment.succeeded",
                data: {
                    order_id: order.id,
                    amount: order.total
                }
            });

            const timestamp = String(
                Math.floor(Date.now() / 1000)
            );

            const signature = crypto
                .createHmac("sha256", WEBHOOK_SECRET)
                .update(`${timestamp}.${rawBody}`)
                .digest("hex");

            await api(
                "/api/payments/webhook",
                "POST",
                JSON.parse(rawBody),
                undefined,
                {
                    "X-Signature": `t=${timestamp},v1=${signature}`
                }
            );

            // Move order through ACCEPTED and READY.
            await api(
                `/api/orders/${order.id}/status`,
                "POST",
                { status: "ACCEPTED" },
                restaurant.token
            );

            await api(
                `/api/orders/${order.id}/status`,
                "POST",
                { status: "READY" },
                restaurant.token
            );

        } catch (error) {
            failures.push({
                index,
                message: error.message
            });

            if (failures.length <= 10) {
                console.error(
                    "ORDER WORKFLOW ERROR:",
                    error.message
                );
            }
        }
    });

    const creationSeconds =
        (Date.now() - startedAt) / 1000;

    console.log(
        `Order creation phase: ${orderIds.length}/${ORDER_COUNT} orders in ${creationSeconds.toFixed(1)} seconds.`
    );

    if (
        creationSeconds > 120 ||
        orderIds.length !== ORDER_COUNT
    ) {
        console.error(
            "FAIL: Could not create all requested orders within the 2-minute target."
        );
    }

    // Wait for dispatch and rider acceptance.
    const remaining = Math.max(
        0,
        RUN_WINDOW_MS - (Date.now() - startedAt)
    );

    if (remaining > 0) {
        await new Promise((resolve) =>
            setTimeout(resolve, remaining)
        );
    }

} finally {
    running = false;

    await Promise.allSettled(riderLoops);
}

// Skip database invariant checks if DATABASE_URL is unavailable.
if (!DATABASE_URL) {
    console.log(
        "DATABASE_URL is not configured; database invariant checks were skipped."
    );

    console.log(
        `Rider accept successes observed by simulator: ${acceptedCount}`
    );

    process.exit(failures.length ? 1 : 0);
}

// Verify database concurrency invariants.
const db = new Client({
    connectionString: DATABASE_URL
});

await db.connect();

try {
    const ids = orderIds;

    const activeAssignments = await db.query(
        `SELECT
            count(*)::int AS total,
            count(DISTINCT order_id)::int AS distinct_orders
         FROM assignments
         WHERE status = 'ACTIVE'
           AND order_id = ANY($1::uuid[])`,
        [ids]
    );

    const duplicates = await db.query(
        `SELECT
            order_id,
            count(*)::int AS active_count
         FROM assignments
         WHERE status = 'ACTIVE'
           AND order_id = ANY($1::uuid[])
         GROUP BY order_id
         HAVING count(*) > 1`,
        [ids]
    );

    const simulatedRiderIds = actors.riders.map(
        (rider) => rider.id
    );

    const capacity = await db.query(
        `SELECT count(*)::int AS violations
         FROM riders
         WHERE id = ANY($1::uuid[])
           AND (
               active_count < 0
               OR active_count > capacity
           )`,
        [simulatedRiderIds]
    );

    const reservationMismatch = await db.query(
        `SELECT count(*)::int AS mismatches
         FROM riders r
         WHERE r.id = ANY($1::uuid[])
           AND r.active_count <> (
               SELECT count(*)
               FROM assignments a
               WHERE a.rider_id = r.id
                 AND a.status = 'ACTIVE'
           ) + (
               SELECT count(*)
               FROM offers o
               WHERE o.rider_id = r.id
                 AND o.status = 'PENDING'
           )`,
        [simulatedRiderIds]
    );

    const created = await db.query(
        `SELECT count(*)::int AS total
         FROM orders
         WHERE id = ANY($1::uuid[])`,
        [ids]
    );

    console.log("\n=== TOMATO LIVE CONCURRENCY REPORT ===");

    console.log(
        `Orders created: ${created.rows[0].total}/${ORDER_COUNT}`
    );

    console.log(
        `Active assignments: ${activeAssignments.rows[0].total}`
    );

    console.log(
        `Distinct assigned orders: ${activeAssignments.rows[0].distinct_orders}`
    );

    console.log(
        `Duplicate active assignments: ${duplicates.rowCount}`
    );

    console.log(
        `Rider capacity violations: ${capacity.rows[0].violations}`
    );

    console.log(
        `Rider reservation counter mismatches: ${reservationMismatch.rows[0].mismatches}`
    );

    console.log(
        `Rider acceptance successes observed: ${acceptedCount}`
    );

    console.log(
        `GPS / offer polling errors: ${pingErrors + acceptErrors}`
    );

    console.log(
        `Order workflow failures: ${failures.length}`
    );

    console.log(
        `Total elapsed: ${((Date.now() - startedAt) / 1000).toFixed(1)} seconds`
    );

    if (
        duplicates.rowCount ||
        capacity.rows[0].violations ||
        reservationMismatch.rows[0].mismatches ||
        created.rows[0].total !== ORDER_COUNT ||
        failures.length
    ) {
        console.error(
            "FAIL: One or more concurrency invariants were not satisfied."
        );

        process.exitCode = 1;
    } else {
        console.log(
            "PASS: No duplicate active assignments or rider capacity violations were found."
        );
    }

} finally {
    await db.end();
}
