import bcrypt from "bcryptjs";
import httpStatus from "http-status";

import { prisma } from "../../config/prisma";
import { AppError } from "../../errorHelpers/AppError";
import { sendOTPEmail } from "../../utils/email";
import {
  assertCanResendOTP,
  generateOTP,
  recordOTPResend,
  storeOTP,
  verifyOTP as verifyOTPCode,
} from "../../utils/otp";
import {
  createUserTokens,
  revokeRefreshToken,
  rotateRefreshToken,
} from "../../utils/userTokens";
import {
  IAuthCredentials,
  IAuthTokens,
  IRegisterPayload,
  IVerifyOTPResult,
  UserRole,
} from "./auth.interface";

type PublicUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isApproved: boolean;
  isEmailVerified: boolean;
};

const sendNewCode = async (email: string, name: string) => {
  const otp = generateOTP();
  await storeOTP(email, otp);
  // Email delivery is best-effort: a provider outage must not fail sign-up.
  sendOTPEmail(email, otp, name).catch((error) => {
    console.error("[Auth] Failed to send OTP email:", error);
  });
};

export const AuthService = {
  async register(payload: IRegisterPayload): Promise<{ user: PublicUser }> {
    const { name, email, password } = payload;
    // Admin accounts are never self-registered (see prisma/seed.ts).
    const role: UserRole = payload.role === "GUIDE" ? "GUIDE" : "TOURIST";

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new AppError(httpStatus.CONFLICT, "Email is already registered");
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const created = await prisma.user.create({
      data: {
        name,
        email,
        password: passwordHash,
        role,
        // Guides must be approved by an admin before they can sign in.
        isApproved: role === "TOURIST",
        isEmailVerified: false,
      },
    });

    await sendNewCode(email, name);

    return {
      user: {
        id: created.id,
        name: created.name,
        email: created.email,
        role: created.role as UserRole,
        isApproved: created.isApproved,
        isEmailVerified: created.isEmailVerified,
      },
    };
  },

  async login(payload: IAuthCredentials): Promise<IAuthTokens> {
    const { email, password } = payload;

    const user = await prisma.user.findUnique({
      where: { email },
      omit: { password: false }, // needed to check the password
    });

    // Same message for unknown email and wrong password, so the endpoint
    // can't be used to discover which emails are registered.
    if (!user || !(await bcrypt.compare(password, user.password))) {
      throw new AppError(httpStatus.UNAUTHORIZED, "Invalid credentials");
    }

    if (user.isBanned) {
      throw new AppError(httpStatus.FORBIDDEN, "This account has been suspended");
    }

    if (!user.isEmailVerified) {
      throw new AppError(httpStatus.FORBIDDEN, "Email address is not verified");
    }

    if (user.role !== "TOURIST" && !user.isApproved) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "Account is pending approval by an administrator"
      );
    }

    return createUserTokens({
      userId: user.id,
      email: user.email,
      role: user.role,
    });
  },

  async verifyOTP(email: string, otp: string): Promise<IVerifyOTPResult> {
    const user = await prisma.user.findUnique({ where: { email } });

    // Generic message: don't reveal whether the email exists.
    if (!user || user.isEmailVerified) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired code");
    }

    const isValid = await verifyOTPCode(email, otp);
    if (!isValid) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired code");
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { isEmailVerified: true },
    });

    // Guides still need admin approval, so they get no session yet.
    if (user.role !== "TOURIST" && !user.isApproved) {
      return { needsApproval: true };
    }

    const tokens = await createUserTokens({
      userId: user.id,
      email: user.email,
      role: user.role,
    });
    return { needsApproval: false, tokens };
  },

  async resendOTP(email: string): Promise<void> {
    const user = await prisma.user.findUnique({ where: { email } });

    // Respond the same way whether or not the email exists or is verified,
    // so this endpoint can't be used to discover accounts.
    if (!user || user.isEmailVerified) {
      return;
    }

    await assertCanResendOTP(email);
    await sendNewCode(email, user.name);
    await recordOTPResend(email);
  },

  async refresh(refreshToken: string | undefined): Promise<IAuthTokens> {
    if (!refreshToken) {
      throw new AppError(httpStatus.UNAUTHORIZED, "No session. Please log in.");
    }
    return rotateRefreshToken(refreshToken);
  },

  async logout(refreshToken: string | undefined): Promise<void> {
    if (refreshToken) {
      await revokeRefreshToken(refreshToken);
    }
  },

  async getMe(userId: string): Promise<PublicUser> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isApproved: true,
        isEmailVerified: true,
      },
    });

    if (!user) {
      throw new AppError(httpStatus.NOT_FOUND, "User not found");
    }

    return { ...user, role: user.role as UserRole };
  },
};
