
import { Router } from "express";
import { pool } from "../db.js";
import { config } from "../config.js";
import { verifyPaymentSignature } from "../services/webhookSignature.js";

const router = Router();

// Payment webhook endpoint
router.post("/webhook", async (req, res, next) => {
    try {
        const signatureHeader = req.get("X-Signature");
        const rawBody = req.rawBody;

        // 1. Verify signature
        if (!verifyPaymentSignature(signatureHeader, rawBody, config.webhookSecret)) {
            return res.status(401).json({
                error: {
                    code: "BAD_SIGNATURE",
                    message: "Invalid payment signature"
                }
            });
        }

        // 2. Read payment event
        const { id, type, data } = req.body || {};

        if (
            !id ||
            type !== "payment.succeeded" ||
            !data?.order_id ||
            data.amount === undefined
        ) {
            return res.status(400).json({
                error: {
                    code: "INVALID_EVENT",
                    message: "Invalid payment event data"
                }
            });
        }

        // 3. Start database transaction
        const client = await pool.connect();

        try {
            await client.query("BEGIN");

            // Prevent duplicate webhook processing
            const inserted = await client.query(
                `INSERT INTO webhook_events(id)
                 VALUES($1)
                 ON CONFLICT DO NOTHING
                 RETURNING id`,
                [id]
            );

            if (inserted.rowCount === 0) {
                await client.query("COMMIT");

                return res.json({
                    received: true,
                    duplicate: true
                });
            }

            // 4. Check payment record
            const payment = await client.query(
                `SELECT *
                 FROM payments
                 WHERE order_id = $1
                 FOR UPDATE`,
                [data.order_id]
            );

            if (
                payment.rowCount === 0 ||
                Number(payment.rows[0].amount) !== Number(data.amount)
            ) {
                await client.query("ROLLBACK");

                return res.status(409).json({
                    error: {
                        code: "PAYMENT_MISMATCH",
                        message: "Payment record or amount mismatch"
                    }
                });
            }

            // A second, different provider event must not overwrite a completed payment.
            if (payment.rows[0].status === "SUCCEEDED") {
                await client.query("ROLLBACK");
                return res.status(409).json({
                    error: {
                        code: "PAYMENT_ALREADY_COMPLETED",
                        message: "A successful payment is already recorded for this order"
                    }
                });
            }

            // 5. Mark payment successful exactly once.
            await client.query(
                `UPDATE payments
                 SET status = 'SUCCEEDED', provider_event_id = $1
                 WHERE order_id = $2 AND status = 'PENDING'`,
                [id, data.order_id]
            );

            await client.query("COMMIT");

            return res.json({
                received: true,
                duplicate: false
            });

        } catch (error) {
            await client.query("ROLLBACK");
            throw error;

        } finally {
            client.release();
        }

    } catch (error) {
        next(error);
    }
});

export default router;
