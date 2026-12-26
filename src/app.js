
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import swaggerJsdoc from "swagger-jsdoc";
import swaggerUi from "swagger-ui-express";

import healthRoutes from "./routes/health.routes.js";
import authRoutes from "./routes/auth.routes.js";
import orderRoutes from "./routes/orders.routes.js";
import riderRoutes from "./routes/riders.routes.js";
import paymentRoutes from "./routes/payments.routes.js";
import supportRoutes from "./routes/support.routes.js";
import evalRoutes from "./routes/eval.routes.js";

import {
  notFoundHandler,
  errorHandler
} from "./middleware/error.middleware.js";

const app = express();
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Welcome to Tomato Live API",
    documentation: "/docs",
    health: "/api/health"
  });
});

app.use(helmet());
app.use(cors());
app.use(morgan("dev"));

app.use(express.json({
  limit: "1mb",
  verify: (req, res, buffer) => {
    req.rawBody = buffer.toString("utf8");
  }
}));

const swaggerSpec = swaggerJsdoc({
  definition: {
    openapi: "3.0.3",
    info: {
      title: "Tomato Live API",
      version: "1.0.0",
      description: "Order dispatch and live tracking backend"
    },
    servers: [
      {
        url: process.env.API_BASE_URL || "http://localhost:3000"
      }
    ]
  },
  apis: ["./src/routes/*.js"]
});

app.use("/docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// API routes
app.use("/api/auth", authRoutes);
app.use("/api", healthRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/riders", riderRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/support", supportRoutes);
app.use("/api/eval", evalRoutes);

app.use(notFoundHandler);
app.use(errorHandler);


export default app;
