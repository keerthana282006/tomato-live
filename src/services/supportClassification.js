const TERMINAL_STATES = new Set(["DELIVERED", "CANCELLED"]);

export function classifySupportIssue({ status, paymentStatus, riderId, locationFresh, ageMinutes }) {
    if (status === "PLACED" && paymentStatus !== "SUCCEEDED") {
        return { classification: "PAYMENT_PENDING", details: ["Payment has not been confirmed in the payment record."] };
    }
    if (["READY", "ACCEPTED"].includes(status) && !riderId) {
        return { classification: "NO_RIDER_ASSIGNED", details: ["No active rider assignment exists for this order."] };
    }
    if (riderId && !TERMINAL_STATES.has(status) && !locationFresh) {
        return { classification: "RIDER_LOCATION_STALE", details: ["The rider location ping is older than 60 seconds or unavailable."] };
    }
    if (!TERMINAL_STATES.has(status) && ageMinutes > 45) {
        return { classification: "LONG_RUNNING_ORDER", details: [`The order has been open for ${ageMinutes} minutes.`] };
    }
    return { classification: "NO_DELAY_SIGNAL", details: [] };
}
