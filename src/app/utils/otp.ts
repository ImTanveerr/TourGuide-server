import crypto from "crypto";
import httpStatus from "http-status";

import { config } from "../config/env";
import { prisma } from "../config/prisma";
import { AppError } from "../errorHelpers/AppError";

/**
 * Email verification codes, stored in Postgres (table "EmailOtp").
 *
 * - Only a SHA-256 hash of the code is stored.
 * - A code expires after config.otp.expiresIn seconds.
 * - A code is burned after config.otp.maxAttempts wrong guesses, so a 6-digit
 *   code cannot be brute-forced.
 * - Resends are limited to config.otp.maxResendsPerHour per email.
 */

const RESEND_WINDOW_MS = 60 * 60 * 1000;

const hashCode = (code: string): string =>
  crypto.createHash("sha256").update(code).digest("hex");

export function generateOTP(length: number = config.otp.length): string {
  let otp = "";
  for (let i = 0; i < length; i++) {
    otp += crypto.randomInt(0, 10).toString();
  }
  return otp;
}

/** Creates (or replaces) the active code for an email. */
export async function storeOTP(email: string, otp: string): Promise<void> {
  const expiresAt = new Date(Date.now() + config.otp.expiresIn * 1000);
  await prisma.emailOtp.upsert({
    where: { email },
    create: { email, codeHash: hashCode(otp), expiresAt },
    update: { codeHash: hashCode(otp), expiresAt, attempts: 0 },
  });
}

/**
 * Checks a code. Returns true and deletes the code on success.
 * Wrong guesses are counted; after too many the code is invalidated.
 */
export async function verifyOTP(email: string, otp: string): Promise<boolean> {
  const record = await prisma.emailOtp.findUnique({ where: { email } });

  if (!record || record.expiresAt < new Date()) {
    return false;
  }

  if (record.attempts >= config.otp.maxAttempts) {
    throw new AppError(
      httpStatus.TOO_MANY_REQUESTS,
      "Too many wrong codes. Please request a new code."
    );
  }

  const expected = Buffer.from(record.codeHash, "hex");
  const actual = Buffer.from(hashCode(otp), "hex");
  const matches =
    expected.length === actual.length &&
    crypto.timingSafeEqual(expected, actual);

  if (!matches) {
    await prisma.emailOtp.update({
      where: { email },
      data: { attempts: { increment: 1 } },
    });
    return false;
  }

  await prisma.emailOtp.delete({ where: { email } });
  return true;
}

/** Throws 429 if this email has used up its resends for the current hour. */
export async function assertCanResendOTP(email: string): Promise<void> {
  const record = await prisma.emailOtp.findUnique({ where: { email } });
  if (!record) return;

  const windowActive =
    Date.now() - record.resendWindowStart.getTime() < RESEND_WINDOW_MS;

  if (windowActive && record.resendCount >= config.otp.maxResendsPerHour) {
    throw new AppError(
      httpStatus.TOO_MANY_REQUESTS,
      "Too many resend requests. Please try again later."
    );
  }
}

/** Records a resend, starting a new one-hour window when the old one ended. */
export async function recordOTPResend(email: string): Promise<void> {
  const record = await prisma.emailOtp.findUnique({ where: { email } });
  if (!record) return;

  const windowActive =
    Date.now() - record.resendWindowStart.getTime() < RESEND_WINDOW_MS;

  await prisma.emailOtp.update({
    where: { email },
    data: windowActive
      ? { resendCount: { increment: 1 } }
      : { resendCount: 1, resendWindowStart: new Date() },
  });
}
