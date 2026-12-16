import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Application } from "express";
import helmet from "helmet";
import httpStatus from "http-status";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import swaggerUi from "swagger-ui-express";

import { config } from "./app/config/env";
import { buildOpenApiDocument } from "./app/docs/openapi";
import { globalErrorHandler } from "./app/middlewares/globalErrorHandler";
import { notFoundHandler } from "./app/middlewares/notFound";
import healthRouter from "./app/modules/health/health.route";
import apiRouter from "./app/routes";

const app: Application = express();

// Render/Vercel put a proxy in front of the app. Without this, every request
// appears to come from the proxy's IP and all users share one rate limit.
if (config.isProduction) {
  app.set("trust proxy", 1);
}

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300, // Limit each IP to 300 requests per windowMs (pages make several calls each)
  message: "Too many requests from this IP, please try again later.",
  standardHeaders: true,
  legacyHeaders: false,
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: config.authRateLimitMax, // failed attempts per IP per window (default 5)
  // Only failed attempts count, so normal logins/registrations don't lock users out.
  skipSuccessfulRequests: true,
  message: "Too many authentication attempts, please try again later.",
});

// Only the configured frontend origins may call the API from a browser.
// Requests without an Origin header (curl, Stripe webhooks) are not affected.
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || config.corsOrigins.includes(origin.replace(/\/+$/, ""))) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true, // the refresh token is an httpOnly cookie
  })
);
// Interactive API docs. Swagger UI needs inline styles/scripts, so it gets its
// own relaxed Content-Security-Policy; every other route keeps helmet's default.
const openApiDocument = buildOpenApiDocument("/api/v1");
app.get("/api/docs.json", (_req, res) => {
  res.json(openApiDocument);
});
app.use(
  "/api/docs",
  helmet({
    contentSecurityPolicy: {
      directives: {
        "script-src": ["'self'", "'unsafe-inline'"],
        "style-src": ["'self'", "'unsafe-inline'"],
        "img-src": ["'self'", "data:"],
      },
    },
  }),
  swaggerUi.serve,
  swaggerUi.setup(openApiDocument, {
    customSiteTitle: "TourGuide API docs",
    swaggerOptions: { persistAuthorization: true },
  })
);

app.use(helmet());
app.use(morgan(config.isProduction ? "combined" : "dev"));
app.use("/api/v1", limiter);
// Brute-force protection on the credential and code endpoints only.
// (Not on /auth/refresh, which every page load may call.)
app.use(
  ["/api/v1/auth/login", "/api/v1/auth/register", "/api/v1/auth/verify-otp", "/api/v1/auth/resend-otp"],
  authLimiter
);

// Stripe webhook needs raw body for signature verification
app.use(
  "/api/v1/payments/webhook",
  express.raw({ type: "application/json" })
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Health check
app.get("/health", (_req, res) => {
  res.status(httpStatus.OK).json({
    success: true,
    message: "TourGuide API is running",
  });
});

// Detailed health (database status, uptime, memory) for monitoring
app.use("/api/v1/health", healthRouter);

// Versioned API
app.use("/api/v1", apiRouter);

// Not found & error handlers
app.use(notFoundHandler);
app.use(globalErrorHandler);

export default app;
