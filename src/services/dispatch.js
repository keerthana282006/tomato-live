import crypto from "node:crypto";
import { pool } from "../db.js";
import { redis } from "../redis.js";
import { config } from "../config.js";

export async function dispatchOrder(orderId) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        // The order row is the serialization point for every dispatch attempt.
        const orderResult = await client.query(
            `SELECT o.*, r.lat AS restaurant_lat, r.lng AS restaurant_lng
             FROM orders o
             JOIN restaurants r ON r.id = o.restaurant_id
             WHERE o.id = $1
             FOR UPDATE OF o`,
            [orderId]
        );

        if (!orderResult.rowCount || orderResult.rows[0].status !== "READY") {
            await client.query("COMMIT");
            return;
        }

        const order = orderResult.rows[0];
        const assignment = await client.query(
            "SELECT 1 FROM assignments WHERE order_id = $1 AND status = 'ACTIVE'",
            [orderId]
        );
        if (assignment.rowCount) {
            await client.query("COMMIT");
            return;
        }

        const pending = await client.query(
            "SELECT 1 FROM offers WHERE order_id = $1 AND status = 'PENDING'",
            [orderId]
        );
        if (pending.rowCount) {
            await client.query("COMMIT");
            return;
        }

        const candidates = await redis.geosearch(
            "riders:geo",
            "FROMLONLAT",
            order.restaurant_lng,
            order.restaurant_lat,
            "BYRADIUS",
            config.radiusKm,
            "km",
            "ASC"
        );

        for (const riderId of candidates) {
            const meta = await redis.hgetall(`rider:${riderId}:meta`);
            if (!meta.last_seen || Date.now() - Number(meta.last_seen) > config.staleSeconds * 1000) {
                continue;
            }

            // Lock each candidate before checking and reserving its capacity.
            const riderResult = await client.query(
                "SELECT id, capacity, active_count FROM riders WHERE id = $1 AND active_count < capacity FOR UPDATE SKIP LOCKED",
                [riderId]
            );
            if (!riderResult.rowCount) {
                continue;
            }

            // Do not repeatedly offer the same order to a rider who already timed out.
            const alreadyTried = await client.query(
                "SELECT 1 FROM offers WHERE order_id = $1 AND rider_id = $2",
                [orderId, riderId]
            );
            if (alreadyTried.rowCount) {
                continue;
            }

            const offer = await client.query(
                `INSERT INTO offers(order_id, rider_id, expires_at)
                 VALUES($1, $2, now() + ($3::text || ' seconds')::interval)
                 RETURNING id`,
                [orderId, riderId, String(config.offerExpiry)]
            );

            // Reserve one capacity slot while the offer is pending.
            await client.query(
                "UPDATE riders SET active_count = active_count + 1 WHERE id = $1",
                [riderId]
            );
            await client.query(
                `INSERT INTO order_events(order_id, event_type, payload)
                 VALUES($1, 'offer_created', $2)`,
                [orderId, JSON.stringify({ offer_id: offer.rows[0].id, rider_id: riderId })]
            );

            // Persist the delayed expiry request in the same transaction as the offer.
            await client.query(
                `INSERT INTO dispatch_outbox(job_name, job_key, order_id, payload)
                 VALUES('expire-offer', $1, $2, $3) ON CONFLICT(job_key) DO NOTHING`,
                [`expire:${offer.rows[0].id}`, orderId, JSON.stringify({ offerId: offer.rows[0].id, orderId })]
            );
            await client.query("COMMIT");

            await redis.publish(
                `rider:${riderId}:offers`,
                JSON.stringify({ offer_id: offer.rows[0].id, order_id: orderId })
            );
            return;
        }

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

export async function expireOffer(offerId, orderId) {
    const client = await pool.connect();
    let shouldRetry = false;

    try {
        await client.query("BEGIN");

        // Keep the same lock order as acceptance and cancellation: order -> offer.
        const order = await client.query(
            "SELECT status FROM orders WHERE id = $1 FOR UPDATE",
            [orderId]
        );
        const offer = await client.query(
            "SELECT rider_id, status FROM offers WHERE id = $1 AND order_id = $2 FOR UPDATE",
            [offerId, orderId]
        );

        if (!offer.rowCount || offer.rows[0].status !== "PENDING") {
            await client.query("COMMIT");
            return;
        }

        await client.query("UPDATE offers SET status = 'EXPIRED' WHERE id = $1", [offerId]);
        await client.query(
            "UPDATE riders SET active_count = GREATEST(active_count - 1, 0) WHERE id = $1",
            [offer.rows[0].rider_id]
        );
        await client.query(
            `INSERT INTO order_events(order_id, event_type, payload)
             VALUES($1, 'offer_expired', $2)`,
            [orderId, JSON.stringify({ offer_id: offerId, rider_id: offer.rows[0].rider_id })]
        );

        shouldRetry = order.rowCount > 0 && order.rows[0].status === "READY";
        if (shouldRetry) {
            await client.query(
                `INSERT INTO dispatch_outbox(job_name, job_key, order_id, payload)
                 VALUES('dispatch-order', $1, $2, $3) ON CONFLICT DO NOTHING`,
                [`dispatch:${orderId}:${crypto.randomUUID()}`, orderId, JSON.stringify({ orderId })]
            );
        }
        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }

}
