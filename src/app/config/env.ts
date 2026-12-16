import "dotenv/config";
import { z } from "zod";

/**
 * Environment variables are validated once at startup.
 *
 * - In development, missing optional services (Stripe, R2, Resend) only disable
 *   that feature, and missing JWT secrets fall back to throwaway dev values.
 * - In production, the server refuses to start without the secrets it needs,
 *   so a misconfigured deploy fails loudly instead of running insecurely.
 */

const duration = z
  .string()
  .regex(/^\d+[smhd]$/, 'must look like "15m", "12h" or "7d"');

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(5000),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  JWT_ACCESS_SECRET: optionalString,
  JWT_ACCESS_EXPIRES_IN: duration.default("15m"),
  JWT_REFRESH_EXPIRES_IN: duration.default("7d"),

  // Comma-separated list of allowed browser origins, e.g.
  // "http://localhost:3000,https://tourguide.vercel.app"
  FRONTEND_URL: z.string().default("http://localhost:3000"),

  // Failed login/sign-up/code attempts allowed per IP per 15 minutes.
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),

  OTP_EXPIRES_IN: z.coerce.number().int().positive().default(600), // seconds

  RESEND_API_KEY: optionalString,
  RESEND_FROM_EMAIL: z.string().default("onboarding@resend.dev"),

  R2_ENDPOINT: optionalString,
  R2_ACCESS_KEY_ID: optionalString,
  R2_SECRET_ACCESS_KEY: optionalString,
  R2_BUCKET_NAME: optionalString,
  R2_PUBLIC_URL: optionalString,

  STRIPE_SECRET_KEY: optionalString,
  STRIPE_PUBLISHABLE_KEY: optionalString,
  STRIPE_WEBHOOK_SECRET: optionalString,
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  throw new Error(`Invalid environment variables:\n${issues}`);
}

const env = parsed.data;
const isProduction = env.NODE_ENV === "production";

if (isProduction) {
  const problems: string[] = [];
  if (!env.JWT_ACCESS_SECRET || env.JWT_ACCESS_SECRET.length < 32) {
    problems.push("JWT_ACCESS_SECRET must be set to at least 32 characters");
  }
  if (!process.env.FRONTEND_URL) {
    problems.push("FRONTEND_URL must be set to the deployed frontend origin");
  }
  if (problems.length > 0) {
    throw new Error(
      `Refusing to start in production:\n${problems
        .map((p) => `  - ${p}`)
        .join("\n")}`
    );
  }
} else if (!env.JWT_ACCESS_SECRET) {
  console.warn(
    "[env] JWT_ACCESS_SECRET is not set; using an insecure development secret."
  );
}

/** Converts "15m" / "12h" / "7d" / "30s" to milliseconds. */
export const durationToMs = (value: string): number => {
  const amount = Number(value.slice(0, -1));
  const unit = value.slice(-1);
  const factor = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[unit];
  if (!factor) throw new Error(`Unsupported duration: ${value}`);
  return amount * factor;
};

export const config = {
  env: env.NODE_ENV,
  nodeEnv: env.NODE_ENV,
  isProduction,
  port: env.PORT,
  databaseUrl: env.DATABASE_URL,
  jwt: {
    accessSecret: env.JWT_ACCESS_SECRET ?? "tourguide-insecure-dev-access-secret",
    accessExpiresIn: env.JWT_ACCESS_EXPIRES_IN,
    refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN,
  },
  authRateLimitMax: env.AUTH_RATE_LIMIT_MAX,
  frontendUrl: env.FRONTEND_URL.split(",")[0].trim(),
  corsOrigins: env.FRONTEND_URL.split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean),
  resend: {
    apiKey: env.RESEND_API_KEY,
    fromEmail: env.RESEND_FROM_EMAIL,
  },
  otp: {
    expiresIn: env.OTP_EXPIRES_IN,
    length: 6,
    maxAttempts: 5, // wrong guesses allowed per code
    maxResendsPerHour: 3,
  },
  r2: {
    endpoint: env.R2_ENDPOINT ?? "",
    accessKeyId: env.R2_ACCESS_KEY_ID ?? "",
    secretAccessKey: env.R2_SECRET_ACCESS_KEY ?? "",
    bucketName: env.R2_BUCKET_NAME ?? "",
    publicUrl: env.R2_PUBLIC_URL ?? "",
  },
  stripe: {
    secretKey: env.STRIPE_SECRET_KEY ?? "",
    publishableKey: env.STRIPE_PUBLISHABLE_KEY ?? "",
    webhookSecret: env.STRIPE_WEBHOOK_SECRET ?? "",
  },
} as const;
