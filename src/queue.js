import { Queue } from "bullmq";
import { redis } from "./redis.js";

export const dispatchQueue = new Queue("dispatch", {
    connection: redis,
    defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: true,
        removeOnFail: 1000
    }
});
