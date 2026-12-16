import { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { JwtPayload } from "jsonwebtoken";

import { config } from "../config/env";
import { prisma } from "../config/prisma";
import { AppError } from "../errorHelpers/AppError";
import { UserRole } from "../modules/auth/auth.interface";
import { verifyToken } from "../utils/jwt";

type AuthUser = NonNullable<Request["user"]>;

const readBearerToken = (req: Request): string | undefined => {
  const authHeader = req.headers.authorization;
  return authHeader?.startsWith("Bearer ") ? authHeader.substring(7) : undefined;
};

/**
 * Verifies an access token and loads the user, enforcing account state.
 * Throws AppError (401/403) when the token or account is not acceptable.
 * Expired or malformed tokens become 401 in the global error handler, which
 * the frontend uses as the signal to refresh the session.
 */
const authenticate = async (token: string): Promise<AuthUser> => {
  const verifiedToken = verifyToken(token, config.jwt.accessSecret) as JwtPayload & {
    userId?: string;
    email?: string;
    role?: UserRole;
  };

  if (!verifiedToken?.userId || !verifiedToken?.email || !verifiedToken?.role) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Invalid token. Please login again.");
  }

  // Load the current account state: a token stays valid for its lifetime,
  // but bans and role changes must apply immediately.
  const user = await prisma.user.findUnique({
    where: { id: verifiedToken.userId },
    select: {
      id: true,
      email: true,
      role: true,
      isEmailVerified: true,
      isApproved: true,
      isBanned: true,
    },
  });

  if (!user) {
    throw new AppError(httpStatus.UNAUTHORIZED, "User not found. Please login again.");
  }

  if (user.isBanned) {
    throw new AppError(httpStatus.FORBIDDEN, "This account has been suspended.");
  }

  if (!user.isEmailVerified) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Email address is not verified. Please verify your email."
    );
  }

  // GUIDE and ADMIN accounts must be approved
  if (user.role !== "TOURIST" && !user.isApproved) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Account is pending approval by an administrator."
    );
  }

  return {
    userId: user.id,
    email: user.email,
    role: user.role as UserRole,
  };
};

/** Requires a valid access token in the Authorization header. */
export const checkAuth = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const token = readBearerToken(req);
    if (!token) {
      throw new AppError(httpStatus.UNAUTHORIZED, "Authentication required; Please login.");
    }
    req.user = await authenticate(token);
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * For public endpoints that show more to signed-in users (e.g. a guide seeing
 * their own draft listings). Attaches req.user when a valid token is sent and
 * otherwise continues as an anonymous request instead of failing.
 */
export const optionalAuth = async (req: Request, _res: Response, next: NextFunction) => {
  const token = readBearerToken(req);
  if (token) {
    try {
      req.user = await authenticate(token);
    } catch {
      // Invalid/expired token on a public endpoint: treat as anonymous.
    }
  }
  next();
};
