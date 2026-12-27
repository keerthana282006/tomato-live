import "dotenv/config";
export const config = {
 port: Number(process.env.PORT || 3000),
 jwtSecret: process.env.JWT_SECRET || "local-only-change-this-secret",
 webhookSecret: process.env.PAYMENT_WEBHOOK_SECRET || "whsec_aiopen_r2_test",
 evalEnabled: process.env.ENABLE_EVAL_ACTORS === "true",
 offerExpiry: Number(process.env.OFFER_EXPIRY_SECONDS || 30),
 staleSeconds: Number(process.env.LOCATION_STALE_SECONDS || 60),
 radiusKm: Number(process.env.DISPATCH_RADIUS_KM || 5)
};
