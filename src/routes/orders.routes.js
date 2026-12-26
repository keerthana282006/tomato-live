import { Router } from "express";
const router = Router();

// Required: POST /api/orders
router.post("/", (req, res) => {
  res.status(501).json({ error: { code: "NOT_IMPLEMENTED", message: "Order creation is the M2 implementation task" } });
});

// Required: POST /api/orders/:id/status
router.post("/:id/status", (req, res) => {
  res.status(501).json({ error: { code: "NOT_IMPLEMENTED", message: "Order state machine is not implemented yet" } });
});

// Required: GET /api/orders/:id
router.get("/:id", (req, res) => {
  res.status(501).json({ error: { code: "NOT_IMPLEMENTED", message: "Order lookup is not implemented yet" } });
});

// Required: GET /api/orders/:id/track (SSE)
router.get("/:id/track", (req, res) => {
  res.status(501).json({ error: { code: "NOT_IMPLEMENTED", message: "SSE tracking is not implemented yet" } });
});

export default router;
