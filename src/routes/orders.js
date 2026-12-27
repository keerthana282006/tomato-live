
import { Router } from "express";
import { pool } from "../db.js";
import { auth, roles } from "../middleware.js";
import { canTransition } from "../services/orderState.js";

const r = Router();
r.use(auth);

// CREATE ORDER
r.post("/", roles("customer"), async (req, res, next) => {
    const c = await pool.connect();

    try {
        const key = req.get("Idempotency-Key");
        const body = req.body || {};

        const restaurant_id = body.restaurant_id;
        const items = Array.isArray(body.items) ? body.items : [];

        const dropoff_lat = body.dropoff_lat ?? body.lat;
        const dropoff_lng = body.dropoff_lng ?? body.lng;

        if (
            !key ||
            !restaurant_id ||
            !Number.isFinite(dropoff_lat) ||
            !Number.isFinite(dropoff_lng) ||
            Math.abs(dropoff_lat) > 90 ||
            Math.abs(dropoff_lng) > 180
        ) {
            return res.status(400).json({
                error: {
                    code: "INVALID_INPUT",
                    message: "Idempotency-Key, restaurant_id and valid dropoff coordinates required"
                }
            });
        }

        let totalCents = 0;

        if (items.length) {
            for (const it of items) {
                if (
                    typeof it.name !== "string" ||
                    !it.name.trim() ||
                    !Number.isInteger(it.quantity) ||
                    it.quantity < 1 ||
                    !Number.isFinite(it.price) ||
                    it.price < 0
                ) {
                    return res.status(400).json({
                        error: {
                            code: "INVALID_ITEM",
                            message: "Each item needs name, positive integer quantity and nonnegative price"
                        }
                    });
                }

                totalCents += Math.round(it.price * 100) * it.quantity;
            }
        } else if (Number.isFinite(body.total) && body.total > 0) {
            totalCents = Math.round(body.total * 100);
        } else {
            return res.status(400).json({
                error: {
                    code: "INVALID_INPUT",
                    message: "Provide a positive total or a non-empty items array"
                }
            });
        }

        await c.query("BEGIN");

        const ins = await c.query(
            `INSERT INTO orders
            (customer_id, restaurant_id, total, dropoff_lat, dropoff_lng, idempotency_key)
            VALUES($1,$2,$3,$4,$5,$6)
            ON CONFLICT(customer_id,idempotency_key) DO NOTHING
            RETURNING *`,
            [
                req.user.id,
                restaurant_id,
                (totalCents / 100).toFixed(2),
                dropoff_lat,
                dropoff_lng,
                key
            ]
        );

        let order = ins.rows[0];
        const duplicate = !order;

        if (!order) {
            const old = await c.query(
                "SELECT * FROM orders WHERE customer_id=$1 AND idempotency_key=$2",
                [req.user.id, key]
            );
            order = old.rows[0];
        } else {
            for (const it of items) {
                await c.query(
                    "INSERT INTO order_items(order_id,item_name,quantity,price) VALUES($1,$2,$3,$4)",
                    [order.id, it.name, it.quantity, it.price]
                );
            }

            await c.query(
                "INSERT INTO payments(order_id,amount,status) VALUES($1,$2,'PENDING')",
                [order.id, order.total]
            );
        }

        await c.query("COMMIT");

        res.status(duplicate ? 200 : 201).json({
            id: order.id,
            status: order.status,
            total: Number(order.total),
            duplicate,
            payment_status: duplicate ? "existing" : "PENDING"
        });

    } catch (e) {
        await c.query("ROLLBACK");
        next(e);
    } finally {
        c.release();
    }
});


// GET ORDER
r.get("/:id", async (req, res, next) => {
    try {
        const q = await pool.query(
            "SELECT * FROM orders WHERE id=$1",
            [req.params.id]
        );

        if (!q.rowCount) {
            return res.status(404).json({
                error: { code: "NOT_FOUND", message: "Order not found" }
            });
        }

        const o = q.rows[0];

        if (req.user.role === "customer" && o.customer_id !== req.user.id) {
            return res.status(403).json({
                error: { code: "FORBIDDEN", message: "Access denied" }
            });
        }

        if (req.user.role === "restaurant") {
            const own = await pool.query(
                "SELECT 1 FROM restaurants WHERE id=$1 AND user_id=$2",
                [o.restaurant_id, req.user.id]
            );

            if (!own.rowCount) {
                return res.status(403).json({
                    error: { code: "FORBIDDEN", message: "Access denied" }
                });
            }
        }

        if (req.user.role === "rider") {
            const own = await pool.query(
                `SELECT 1 FROM assignments a
                 JOIN riders r ON r.id=a.rider_id
                 WHERE a.order_id=$1 AND r.user_id=$2`,
                [o.id, req.user.id]
            );

            if (!own.rowCount) {
                return res.status(403).json({
                    error: { code: "FORBIDDEN", message: "Access denied" }
                });
            }
        }

        res.json({
            id: o.id,
            status: o.status,
            total: Number(o.total),
            restaurant_id: o.restaurant_id,
            dropoff_lat: o.dropoff_lat,
            dropoff_lng: o.dropoff_lng
        });

    } catch (e) {
        next(e);
    }
});


// UPDATE ORDER STATUS
r.post("/:id/status", roles("restaurant", "rider", "admin"), async (req, res, next) => {
    const c = await pool.connect();

    try {
        const nextStatus = req.body?.status;

        await c.query("BEGIN");

        const q = await c.query(
            `SELECT o.* FROM orders o
             JOIN restaurants r ON r.id=o.restaurant_id
             WHERE o.id=$1
             FOR UPDATE OF o`,
            [req.params.id]
        );

        if (!q.rowCount) {
            await c.query("ROLLBACK");
            return res.status(404).json({
                error: { code: "NOT_FOUND", message: "Resource not found" }
            });
        }

        const o = q.rows[0];

        if (req.user.role === "restaurant") {
            const rr = await c.query(
                "SELECT user_id FROM restaurants WHERE id=$1",
                [o.restaurant_id]
            );

            if (rr.rows[0].user_id !== req.user.id) {
                await c.query("ROLLBACK");
                return res.status(403).json({
                    error: { code: "FORBIDDEN", message: "Access denied" }
                });
            }
        }

        if (req.user.role === "rider") {
            const ar = await c.query(
                `SELECT 1 FROM assignments a
                 JOIN riders r ON r.id=a.rider_id
                 WHERE a.order_id=$1 AND a.status='ACTIVE' AND r.user_id=$2`,
                [o.id, req.user.id]
            );

            if (!ar.rowCount) {
                await c.query("ROLLBACK");
                return res.status(403).json({
                    error: { code: "FORBIDDEN", message: "Access denied" }
                });
            }

            if (!["PICKED_UP", "DELIVERED"].includes(nextStatus)) {
                await c.query("ROLLBACK");
                return res.status(403).json({
                    error: {
                        code: "FORBIDDEN",
                        message: "Riders may only update pickup and delivery status"
                    }
                });
            }
        }

        if (!canTransition(o.status, nextStatus)) {
            await c.query("ROLLBACK");
            return res.status(409).json({
                error: {
                    code: "INVALID_TRANSITION",
                    message: `Cannot move ${o.status} to ${nextStatus}`
                }
            });
        }

        if (nextStatus === "ACCEPTED") {
            const p = await c.query(
                "SELECT status FROM payments WHERE order_id=$1",
                [o.id]
            );

            if (p.rows[0]?.status !== "SUCCEEDED") {
                await c.query("ROLLBACK");
                return res.status(409).json({
                    error: {
                        code: "PAYMENT_REQUIRED",
                        message: "Payment must succeed before acceptance"
                    }
                });
            }
        }

        await c.query(
            "UPDATE orders SET status=$1,updated_at=now() WHERE id=$2",
            [nextStatus, o.id]
        );

        if (nextStatus === "DELIVERED" || nextStatus === "CANCELLED") {
            const ar = await c.query(
                "UPDATE assignments SET status='COMPLETED' WHERE order_id=$1 AND status='ACTIVE' RETURNING rider_id",
                [o.id]
            );

            if (ar.rowCount) {
                await c.query(
                    "UPDATE riders SET active_count=GREATEST(active_count-1,0) WHERE id=$1",
                    [ar.rows[0].rider_id]
                );
            }

            if (nextStatus === "CANCELLED") {
                const pending = await c.query(
                    "UPDATE offers SET status='EXPIRED' WHERE order_id=$1 AND status='PENDING' RETURNING rider_id",
                    [o.id]
                );

                for (const offer of pending.rows) {
                    await c.query(
                        "UPDATE riders SET active_count=GREATEST(active_count-1,0) WHERE id=$1",
                        [offer.rider_id]
                    );
                }
            }
        }

        await c.query(
            "INSERT INTO order_events(order_id,event_type,payload) VALUES($1,'status_changed',$2)",
            [o.id, JSON.stringify({ status: nextStatus })]
        );

        // FIX: Use separate SQL parameters for text and UUID values.
        if (nextStatus === "READY") {
            await c.query(
                `INSERT INTO dispatch_outbox
                 (job_name, job_key, order_id, payload)
                 VALUES (
                    'dispatch-order',
                    'dispatch:' || $1::text || ':' || gen_random_uuid()::text,
                    $2::uuid,
                    jsonb_build_object('orderId', $2::uuid)
                 )
                 ON CONFLICT DO NOTHING`,
                [o.id, o.id]
            );
        }

        await c.query("COMMIT");

        res.json({
            id: o.id,
            status: nextStatus,
            total: Number(o.total)
        });

    } catch (e) {
        await c.query("ROLLBACK");
        next(e);
    } finally {
        c.release();
    }
});


// ORDER TRACKING - SERVER SENT EVENTS
r.get("/:id/track", async (req, res, next) => {
    try {
        const q = await pool.query(
            "SELECT * FROM orders WHERE id=$1",
            [req.params.id]
        );

        if (!q.rowCount) {
            return res.status(404).json({
                error: { code: "NOT_FOUND", message: "Resource not found" }
            });
        }

        const o = q.rows[0];

        if (req.user.role === "customer" && o.customer_id !== req.user.id) {
            return res.status(403).json({
                error: { code: "FORBIDDEN", message: "Access denied" }
            });
        }

        if (req.user.role === "restaurant") {
            const own = await pool.query(
                "SELECT 1 FROM restaurants WHERE id=$1 AND user_id=$2",
                [o.restaurant_id, req.user.id]
            );

            if (!own.rowCount) {
                return res.status(403).json({
                    error: { code: "FORBIDDEN", message: "Access denied" }
                });
            }
        }

        if (req.user.role === "rider") {
            const own = await pool.query(
                `SELECT 1 FROM assignments a
                 JOIN riders r ON r.id=a.rider_id
                 WHERE a.order_id=$1 AND r.user_id=$2`,
                [o.id, req.user.id]
            );

            if (!own.rowCount) {
                return res.status(403).json({
                    error: { code: "FORBIDDEN", message: "Access denied" }
                });
            }
        }

        res.set({
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        });

        res.flushHeaders();

        res.write(
            `event: snapshot\ndata: ${JSON.stringify({
                id: o.id,
                status: o.status,
                total: Number(o.total)
            })}\n\n`
        );

        let last = Number.parseInt(req.get("Last-Event-ID") || "0", 10);

        if (!Number.isSafeInteger(last) || last < 0) {
            last = 0;
        }

        const timer = setInterval(async () => {
            try {
                const ev = await pool.query(
                    `SELECT id,event_type,payload FROM order_events
                     WHERE order_id=$1 AND id>$2
                     ORDER BY id LIMIT 100`,
                    [o.id, last]
                );

                for (const e of ev.rows) {
                    last = Number(e.id);

                    res.write(
                        `id: ${e.id}\nevent: ${e.event_type}\ndata: ${JSON.stringify(e.payload)}\n\n`
                    );
                }

                const state = await pool.query(
                    "SELECT status FROM orders WHERE id=$1",
                    [o.id]
                );

                if (
                    !state.rowCount ||
                    ["DELIVERED", "CANCELLED"].includes(state.rows[0]?.status)
                ) {
                    clearInterval(timer);
                    res.end();
                }

            } catch (err) {
                clearInterval(timer);
                res.end();
            }
        }, 1000);

        req.on("close", () => clearInterval(timer));

    } catch (e) {
        next(e);
    }
});

export default r;
