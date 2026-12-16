import crypto from "crypto";
import { CookieOptions } from "express";
import httpStatus from "http-status";
import { JwtPayload } from "jsonwebtoken";

import { config, durationToMs } from "../config/env";
import { prisma } from "../config/prisma";
import { AppError } from "../errorHelpers/AppError";
import { generateToken } from "./jwt";

/**
 * Auth tokens
 *
 * - Access token: short-lived JWT (config.jwt.accessExpiresIn), sent by the
 *   client in the Authorization header.
 * - Refresh token: opaque random string in an httpOnly cookie, so page scripts
 *   can never read it. Only its SHA-256 hash is stored (table "RefreshToken").
 *   Every refresh rotates it; presenting an already-rotated token means it was
 *   stolen, so all of that user's sessions are revoked.
 */

export type TokenUserPayload = {
  userId: string;
  email: string;
  role: string;
};

export const REFRESH_COOKIE_NAME = "tg_refresh";

const hashToken = (token: string): string =>
  crypto.createHash("sha256").update(token).digest("hex");

export const createAccessToken = (user: TokenUserPayload): string => {
  const payload: JwtPayload = {
    userId: user.userId,
    email: user.email,
    role: user.role,
  };
  return generateToken(
    payload,
    config.jwt.accessSecret,
    config.jwt.accessExpiresIn
  );
};

const createRefreshToken = async (userId: string) => {
  const token = crypto.randomBytes(48).toString("base64url");
  const record = await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + durationToMs(config.jwt.refreshExpiresIn)),
    },
  });
  return { token, id: record.id };
};

/** Issues a new access token and refresh token (used at login). */
export const createUserTokens = async (user: TokenUserPayload) => {
  const accessToken = createAccessToken(user);
  const { token: refreshToken } = await createRefreshToken(user.userId);
  return { accessToken, refreshToken };
};

/**
 * Exchanges a refresh token for a new access token and a new refresh token.
 * The old refresh token is revoked.
 */
export const rotateRefreshToken = async (presentedToken: string) => {
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(presentedToken) },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          role: true,
          isBanned: true,
          isApproved: true,
          isEmailVerified: true,
        },
      },
    },
  });

  if (!existing) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Invalid refresh token");
  }

  if (existing.revokedAt) {
    // A rotated token was used again: treat as theft and end every session.
    await revokeAllUserTokens(existing.userId);
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "Session is no longer valid. Please log in again."
    );
  }

  if (existing.expiresAt < new Date()) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "Session expired. Please log in again."
    );
  }

  const { user } = existing;
  if (
    user.isBanned ||
    !user.isEmailVerified ||
    (user.role !== "TOURIST" && !user.isApproved)
  ) {
    await revokeAllUserTokens(user.id);
    throw new AppError(httpStatus.FORBIDDEN, "Account is not active");
  }

  const next = await createRefreshToken(user.id);

  // Only revoke if nobody else rotated it in the meantime (concurrent refresh).
  const { count } = await prisma.refreshToken.updateMany({
    where: { id: existing.id, revokedAt: null },
    data: { revokedAt: new Date(), replacedBy: next.id },
  });
  if (count === 0) {
    await prisma.refreshToken.delete({ where: { id: next.id } });
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "Session is no longer valid. Please log in again."
    );
  }

  const accessToken = createAccessToken({
    userId: user.id,
    email: user.email,
    role: user.role,
  });

  return { accessToken, refreshToken: next.token };
};

export const revokeRefreshToken = async (presentedToken: string) => {
  await prisma.refreshToken.updateMany({
    where: { tokenHash: hashToken(presentedToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
};

export const revokeAllUserTokens = async (userId: string) => {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
};

/**
 * Cookie settings for the refresh token.
 * In production the frontend and API are on different sites (Vercel/Render),
 * so the cookie must be SameSite=None; Secure to be sent cross-site.
 */
export const refreshCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: config.isProduction,
  sameSite: config.isProduction ? "none" : "lax",
  path: "/api/v1/auth",
  maxAge: durationToMs(config.jwt.refreshExpiresIn),
});
