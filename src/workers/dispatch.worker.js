import { Worker } from "bullmq";
import { redis } from "../redis.js";
import { dispatchOrder, expireOffer } from "../services/dispatch.js";
import { publishOutboxBatch } from "../services/outbox.js";

const worker = new Worker(
    "dispatch",
    async job => {
        if (job.name === "dispatch-order") {
            await dispatchOrder(job.data.orderId);
        } else if (job.name === "expire-offer") {
            await expireOffer(job.data.offerId, job.data.orderId);
        }
    },
    { connection: redis, concurrency: Number(process.env.DISPATCH_WORKER_CONCURRENCY || 20) }
);

worker.on("failed", (job, error) => {
    console.error(`Dispatch job ${job?.id || "unknown"} failed:`, error);
});

let publishing = false;
const outboxTimer = setInterval(async () => {
    if (publishing) return;
    publishing = true;
    try {
        await publishOutboxBatch(100);
    } catch (error) {
        console.error("Dispatch outbox publisher error:", error);
    } finally {
        publishing = false;
    }
}, 500);
outboxTimer.unref();

publishOutboxBatch(100).catch(error => console.error("Initial outbox publish failed:", error));
console.log(`Tomato Live dispatch worker started (concurrency=${process.env.DISPATCH_WORKER_CONCURRENCY || 20})`);
