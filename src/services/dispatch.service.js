// M4 TODO
// Dispatch must run asynchronously via BullMQ, not inside the order HTTP request.
// Use PostgreSQL transactions and row locks to ensure:
// - one active assignment per order
// - rider active_load never exceeds capacity
// - expired offers cannot be accepted
// - concurrent workers cannot double-assign an order.
export async function dispatchReadyOrder(orderId) {
  throw new Error(`Dispatch service not implemented for order ${orderId}`);
}
