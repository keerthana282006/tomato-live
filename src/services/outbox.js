import { pool } from "../db.js";
import { dispatchQueue } from "../queue.js";
import { config } from "../config.js";

// At-least-once publisher: enqueue first, then mark published.
// Re-publishing after a crash is safe because queue jobs and handlers are idempotent.
export async function publishOutboxBatch(batchSize = 100) {
    const client = await pool.connect();
    let published = 0;

    try {
        await client.query("BEGIN");
        const pending = await client.query(
            `SELECT id, job_name, payload
             FROM dispatch_outbox
             WHERE published_at IS NULL
             ORDER BY created_at, id
             LIMIT $1
             FOR UPDATE SKIP LOCKED`,
            [batchSize]
        );

        for (const row of pending.rows) {
            try {
                const options = { jobId: `outbox-${row.id}` };
                if (row.job_name === "expire-offer") {
                    options.delay = config.offerExpiry * 1000;
                }
                await dispatchQueue.add(row.job_name, row.payload, options);
                await client.query(
                    "UPDATE dispatch_outbox SET published_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = $1",
                    [row.id]
                );
                published++;
            } catch (error) {
                await client.query(
                    "UPDATE dispatch_outbox SET attempts = attempts + 1, last_error = $2 WHERE id = $1",
                    [row.id, String(error.message || error).slice(0, 1000)]
                );
            }
        }

        await client.query("COMMIT");
        return published;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}
