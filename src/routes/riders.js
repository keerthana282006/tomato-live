import { Router } from "express";
import { pool } from "../db.js";
import { redis } from "../redis.js";
import { auth, roles } from "../middleware.js";

const r = Router();
r.use(auth, roles("rider", "admin"));

r.post("/:id/location", async (req, res, next) => {
    try {
        const riderId = req.params.id;

        if (req.user.role === "rider") {
            const own = await pool.query(
                "SELECT id FROM riders WHERE id = $1 AND user_id = $2",
                [riderId, req.user.id]
            );
            if (!own.rowCount) {
                return res.status(403).json({ error: { code: "FORBIDDEN", message: "Access denied" } });
            }
        }

        const { lat, lng } = req.body || {};
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
            return res.status(400).json({ error: { code: "INVALID_LOCATION", message: "Valid lat and lng required" } });
        }

        const rider = await pool.query("SELECT id FROM riders WHERE id = $1", [riderId]);
        if (!rider.rowCount) {
            return res.status(404).json({ error: { code: "NOT_FOUND", message: "Rider not found" } });
        }

        const now = Date.now();
        await redis.geoadd("riders:geo", lng, lat, riderId);
        await redis.hset(`rider:${riderId}:meta`, { lat, lng, last_seen: now });

        // Persist a location event only for this rider's active deliveries.
        const active = await pool.query(
            `SELECT o.id, o.dropoff_lat, o.dropoff_lng
             FROM assignments a
             JOIN orders o ON o.id = a.order_id
             WHERE a.rider_id = $1 AND a.status = 'ACTIVE'`,
            [riderId]
        );

        for (const order of active.rows) {
            const eta = estimateEtaSeconds(lat, lng, Number(order.dropoff_lat), Number(order.dropoff_lng));
            await pool.query(
                `INSERT INTO order_events(order_id, event_type, payload)
                 VALUES($1, 'rider_location', $2)`,
                [order.id, JSON.stringify({ rider_id: riderId, lat, lng, eta_seconds: eta })]
            );
        }

        // Avoid the previous N-riders x N-orders queue amplification.
        // At most one bounded READY-order scan is enqueued every 2 seconds.
        const scanLock = await redis.set("dispatch:wakeup:scan", "1", "EX", 2, "NX");
        if (scanLock === "OK") {
            const ready = await pool.query(
                `SELECT o.id
                 FROM orders o
                 WHERE o.status = 'READY'
                   AND NOT EXISTS (
                       SELECT 1 FROM assignments a
                       WHERE a.order_id = o.id AND a.status = 'ACTIVE'
                   )
                   AND NOT EXISTS (
                       SELECT 1 FROM offers f
                       WHERE f.order_id = o.id AND f.status = 'PENDING'
                   )
                 ORDER BY o.created_at
                 LIMIT 100`
            );

            for (const order of ready.rows) {
                await pool.query(
                    "INSERT INTO dispatch_outbox(job_name,job_key,order_id,payload) VALUES('dispatch-order','dispatch:' || $1::text || ':' || gen_random_uuid()::text,$1,jsonb_build_object('orderId',$1)) ON CONFLICT DO NOTHING",
                    [order.id]
                );
            }
        }

        return res.json({
            success: true,
            last_seen: new Date(now).toISOString(),
            tracked_orders: active.rowCount
        });
    } catch (error) {
        next(error);
    }
});

r.get("/:id/offers", async (req, res, next) => {
    try {
        if (req.user.role === "rider") {
            const own = await pool.query(
                "SELECT id FROM riders WHERE id = $1 AND user_id = $2",
                [req.params.id, req.user.id]
            );
            if (!own.rowCount) {
                return res.status(403).json({ error: { code: "FORBIDDEN", message: "Access denied" } });
            }
        }

        const result = await pool.query(
            `SELECT id AS offer_id, order_id
             FROM offers
             WHERE rider_id = $1 AND status = 'PENDING' AND expires_at > now()
             ORDER BY created_at`,
            [req.params.id]
        );
        return res.json({ offers: result.rows });
    } catch (error) {
        next(error);
    }
});

r.post("/:id/offers/:offerId/accept", async (req, res, next) => {
    const client = await pool.connect();
    try {
        const riderId = req.params.id;
        const offerId = req.params.offerId;

        if (req.user.role === "rider") {
            const own = await client.query(
                "SELECT id FROM riders WHERE id = $1 AND user_id = $2",
                [riderId, req.user.id]
            );
            if (!own.rowCount) {
                return res.status(403).json({ error: { code: "FORBIDDEN", message: "Access denied" } });
            }
        }

        await client.query("BEGIN");

        // Read the order id first, then always lock order -> offer -> rider.
        // This lock order matches expiry/cancellation and avoids lock inversion.
        const offerRef = await client.query(
            "SELECT order_id FROM offers WHERE id = $1 AND rider_id = $2",
            [offerId, riderId]
        );
        if (!offerRef.rowCount) {
            await client.query("ROLLBACK");
            return res.status(409).json({ error: { code: "OFFER_EXPIRED", message: "Offer is unavailable or expired" } });
        }

        const orderResult = await client.query(
            "SELECT id, status FROM orders WHERE id = $1 FOR UPDATE",
            [offerRef.rows[0].order_id]
        );
        const offerResult = await client.query(
            "SELECT * FROM offers WHERE id = $1 AND rider_id = $2 FOR UPDATE",
            [offerId, riderId]
        );

        if (!orderResult.rowCount || !offerResult.rowCount ||
            offerResult.rows[0].status !== "PENDING" ||
            new Date(offerResult.rows[0].expires_at).getTime() <= Date.now()) {
            await client.query("ROLLBACK");
            return res.status(409).json({ error: { code: "OFFER_EXPIRED", message: "Offer is unavailable or expired" } });
        }

        if (orderResult.rows[0].status !== "READY") {
            await client.query("ROLLBACK");
            return res.status(409).json({ error: { code: "ORDER_UNAVAILABLE", message: "Order is no longer ready for dispatch" } });
        }

        const rider = await client.query(
            "SELECT id, capacity, active_count FROM riders WHERE id = $1 FOR UPDATE",
            [riderId]
        );
        if (!rider.rowCount || rider.rows[0].active_count > rider.rows[0].capacity) {
            await client.query("ROLLBACK");
            return res.status(409).json({ error: { code: "CAPACITY_FULL", message: "Rider capacity reached" } });
        }

        const active = await client.query(
            "SELECT 1 FROM assignments WHERE order_id = $1 AND status = 'ACTIVE'",
            [offerRef.rows[0].order_id]
        );
        if (active.rowCount) {
            await client.query("ROLLBACK");
            return res.status(409).json({ error: { code: "ALREADY_ASSIGNED", message: "Order already assigned" } });
        }

        await client.query(
            "INSERT INTO assignments(order_id, rider_id) VALUES($1, $2)",
            [offerRef.rows[0].order_id, riderId]
        );
        await client.query("UPDATE offers SET status = 'ACCEPTED' WHERE id = $1", [offerId]);
        await client.query(
            "INSERT INTO order_events(order_id, event_type, payload) VALUES($1, 'rider_assigned', $2)",
            [offerRef.rows[0].order_id, JSON.stringify({ rider_id: riderId })]
        );

        await client.query("COMMIT");
        return res.json({ success: true, order_id: offerRef.rows[0].order_id, offer_id: offerId });
    } catch (error) {
        await client.query("ROLLBACK");
        if (error.code === "23505") {
            return res.status(409).json({ error: { code: "ALREADY_ASSIGNED", message: "Order already assigned" } });
        }
        return next(error);
    } finally {
        client.release();
    }
});

function estimateEtaSeconds(fromLat, fromLng, toLat, toLng) {
    const radians = value => value * Math.PI / 180;
    const earthRadiusKm = 6371;
    const dLat = radians(toLat - fromLat);
    const dLng = radians(toLng - fromLng);
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(radians(fromLat)) * Math.cos(radians(toLat)) * Math.sin(dLng / 2) ** 2;
    const distanceKm = 2 * earthRadiusKm * Math.asin(Math.sqrt(a));
    return Math.max(1, Math.round(distanceKm / 25 * 3600));
}

export default r;
