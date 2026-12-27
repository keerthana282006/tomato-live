import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { verifyPaymentSignature } from "../src/services/webhookSignature.js";

const secret = "unit-test-secret";
const now = 1_800_000_000_000;
const rawBody = '{"id":"evt-1","type":"payment.succeeded"}';
function headerFor(body = rawBody, timestamp = Math.floor(now / 1000), signingSecret = secret) {
    const signature = crypto.createHmac("sha256", signingSecret).update(`${timestamp}.${body}`).digest("hex");
    return `t=${timestamp},v1=${signature}`;
}

test("accepts a valid raw-body HMAC signature", () => {
    assert.equal(verifyPaymentSignature(headerFor(), rawBody, secret, now), true);
});

test("rejects a forged signature", () => {
    assert.equal(verifyPaymentSignature(headerFor(rawBody, Math.floor(now / 1000), "attacker"), rawBody, secret, now), false);
});

test("rejects a stale timestamp", () => {
    assert.equal(verifyPaymentSignature(headerFor(rawBody, Math.floor(now / 1000) - 301), rawBody, secret, now), false);
});

test("rejects malformed signature headers", () => {
    assert.equal(verifyPaymentSignature("not-a-signature", rawBody, secret, now), false);
});
