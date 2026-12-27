import { Router } from "express";
const router = Router();

// Required: POST /api/riders/:id/location
router.post("/:id/location", (req, res) => {
  res.status(501).json({ error: { code: "NOT_IMPLEMENTED", message: "Rider location ingestion is not implemented yet" } });
});

// Required: GET /api/riders/:id/offers
router.get("/:id/offers", (req, res) => {
  res.status(501).json({ error: { code: "NOT_IMPLEMENTED", message: "Rider offers are not implemented yet" } });
});

// Required: POST /api/riders/:id/offers/:offerId/accept
router.post("/:id/offers/:offerId/accept", (req, res) => {
  res.status(501).json({ error: { code: "NOT_IMPLEMENTED", message: "Offer acceptance is not implemented yet" } });
});

export default router;
