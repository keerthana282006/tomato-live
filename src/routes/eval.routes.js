import { Router } from "express";
const router = Router();

// Required test hook: POST /api/eval/actors
router.post("/actors", (req, res) => {
  if (process.env.ENABLE_EVAL_ACTORS !== "true") {
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Not found" } });
  }
  return res.status(501).json({
    error: { code: "NOT_IMPLEMENTED", message: "Evaluation actor creation is not implemented yet" }
  });
});

export default router;
