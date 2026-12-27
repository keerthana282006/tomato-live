import test from "node:test";
import assert from "node:assert/strict";
import { classifySupportIssue } from "../src/services/supportClassification.js";

test("delivered orders are not classified as delayed by stale rider GPS", () => {
    const result = classifySupportIssue({ status: "DELIVERED", paymentStatus: "SUCCEEDED", riderId: "rider-1", locationFresh: false, ageMinutes: 90 });
    assert.equal(result.classification, "NO_DELAY_SIGNAL");
});

test("in-progress orders with stale rider GPS are classified", () => {
    const result = classifySupportIssue({ status: "PICKED_UP", paymentStatus: "SUCCEEDED", riderId: "rider-1", locationFresh: false, ageMinutes: 10 });
    assert.equal(result.classification, "RIDER_LOCATION_STALE");
});

test("ready orders without an assignment are classified", () => {
    const result = classifySupportIssue({ status: "READY", paymentStatus: "SUCCEEDED", riderId: null, locationFresh: false, ageMinutes: 2 });
    assert.equal(result.classification, "NO_RIDER_ASSIGNED");
});
