import crypto from "node:crypto";

export function verifyPaymentSignature(header, rawBody, secret, nowMs = Date.now()) {
    if (typeof header !== "string" || typeof rawBody !== "string" || !secret) return false;

    const match = header.match(/^t=(\d+),v1=([a-f0-9]{64})$/i);
    if (!match) return false;

    const timestamp = Number(match[1]);
    if (!Number.isSafeInteger(timestamp) || Math.abs(nowMs / 1000 - timestamp) > 300) return false;

    const expected = crypto.createHmac("sha256", secret)
        .update(`${match[1]}.${rawBody}`)
        .digest();
    const received = Buffer.from(match[2], "hex");

    return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}
