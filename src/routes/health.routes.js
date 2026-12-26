import { Router } from "express";
const router = Router();

/**
 * @swagger
 * /api/health:
 *   get:
 *     summary: Check API health
 *     responses:
 *       200:
 *         description: API is running
 */
router.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Tomato Live backend is running",
    service: "Tomato Live API",
    timestamp: new Date().toISOString()
  });
});

export default router;
