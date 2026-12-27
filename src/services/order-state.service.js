// M2 TODO: enforce legal transitions:
// PLACED -> ACCEPTED -> READY -> PICKED_UP -> DELIVERED
// Add explicit cancellation rules and payment gating.
export const ORDER_STATUSES = Object.freeze([
  "PLACED", "ACCEPTED", "READY", "PICKED_UP", "DELIVERED", "CANCELLED"
]);

export function assertLegalTransition(currentStatus, nextStatus) {
  throw new Error(`Order state transition not implemented: ${currentStatus} -> ${nextStatus}`);
}
