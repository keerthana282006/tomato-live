
import { pool } from "../db.js";
import { redis } from "../redis.js";

// Retrieve the latest assignment, including completed assignments.
export async function findCustomerOrder(customerId, orderId) {
    let query;
    let params;

    if (orderId) {
        query = `
            SELECT
                o.id,
                o.status,
                o.created_at,
                o.updated_at,
                o.customer_id,
                p.status AS payment_status,
                a.rider_id
            FROM orders o
            LEFT JOIN payments p ON p.order_id = o.id
            LEFT JOIN LATERAL (
                SELECT rider_id
                FROM assignments
                WHERE order_id = o.id
                ORDER BY created_at DESC
                LIMIT 1
            ) a ON TRUE
            WHERE o.id = $1
        `;
        params = [orderId];
    } else {
        query = `
            SELECT
                o.id,
                o.status,
                o.created_at,
                o.updated_at,
                o.customer_id,
                p.status AS payment_status,
                a.rider_id
            FROM orders o
            LEFT JOIN payments p ON p.order_id = o.id
            LEFT JOIN LATERAL (
                SELECT rider_id
                FROM assignments
                WHERE order_id = o.id
                ORDER BY created_at DESC
                LIMIT 1
            ) a ON TRUE
            WHERE o.customer_id = $1
            ORDER BY o.created_at DESC
            LIMIT 1
        `;
        params = [customerId];
    }

    const result = await pool.query(query, params);
    return result.rows[0] || null;
}

export async function getRiderLocationFreshness(riderId) {
    const meta = await redis.hgetall(`rider:${riderId}:meta`);

    const ageMs = meta.last_seen
        ? Date.now() - Number(meta.last_seen)
        : null;

    return {
        available: Boolean(meta.last_seen),
        fresh: ageMs !== null && ageMs <= 60000,
        age_seconds: ageMs === null
            ? null
            : Math.floor(ageMs / 1000),
        lat: meta.lat ? Number(meta.lat) : null,
        lng: meta.lng ? Number(meta.lng) : null
    };
}
