import { Router } from "express";
const router = Router();

// Required: POST /api/payments/webhook
// M6 TODO: verify X-Signature against req.rawBody using timingSafeEqual,
// enforce timestamp tolerance, and persist event IDs idempotently.
router.post("/webhook", (req, res) => {
  res.status(501).json({ error: { code: "NOT_IMPLEMENTED", message: "Payment webhook verification is not implemented yet" } });
});

export default router;
