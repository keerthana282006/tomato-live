import { Router } from "express";
const router = Router();

// Required: POST /api/support/ask
// M7 TODO: answer only from order lookup / delay classification tool results.
router.post("/ask", (req, res) => {
  res.status(501).json({ error: { code: "NOT_IMPLEMENTED", message: "Grounded support assistant is not implemented yet" } });
});

export default router;
