import bcrypt from "bcryptjs";
import httpStatus from "http-status";

import { prisma } from "../../config/prisma";
import { AppError } from "../../errorHelpers/AppError";
// [OTP DISABLED] OTP verification is paused (Redis is unavailable).
// Uncomment these imports together with the blocks below to restore it.
// import { sendOTPEmail } from "../../utils/email";
// import {
//   canResendOTP,
//   deleteOTP,
//   generateOTP,
//   recordOTPResend,
//   storeOTP,
//   verifyOTP as verifyOTPUtil,
// } from "../../utils/otp";
import { createUserTokens } from "../../utils/userTokens";
import {
  IAuthCredentials,
  IAuthTokens,
  IRegisterPayload,
  UserRole,
} from "./auth.interface";

export const AuthService = {
  async register(payload: IRegisterPayload): Promise<{
    user: {
      id: string;
      name: string;
      email: string;
      role: UserRole;
      isApproved: boolean;
      isEmailVerified: boolean;
    };
  }> {
    const { name, email, password } = payload;
    const role: UserRole = payload.role ?? "TOURIST";

    const existing = await prisma.user.findUnique({
      where: { email },
    });

    if (existing) {
      throw new AppError(httpStatus.CONFLICT, "Email is already registered");
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const requiresApproval = role !== "TOURIST";

    const created = await prisma.user.create({
      data: {
        name,
        email,
        password: passwordHash,
        role,
        isApproved: !requiresApproval,
        // [OTP DISABLED] Users are marked verified on sign-up while OTP is paused.
        // Restore: isEmailVerified: false,
        isEmailVerified: true,
      },
    });

    // [OTP DISABLED] Generate, store and email the OTP.
    // // Generate and store OTP in Redis
    // const otp = generateOTP();
    // await storeOTP(email, otp);
    //
    // // Send OTP email (non-blocking, errors are handled internally)
    // sendOTPEmail(email, otp, name).catch((error) => {
    //   // Additional error handling if needed
    //   console.error("[Auth] Failed to send OTP email:", error);
    // });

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

    if (!email || !password) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "Email and password are required"
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new AppError(httpStatus.UNAUTHORIZED, "Invalid credentials");
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      throw new AppError(httpStatus.UNAUTHORIZED, "Invalid credentials");
    }

    if (user.role !== "TOURIST" && !user.isApproved) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "Account is pending approval by an administrator"
      );
    }

    // [OTP DISABLED] Let users who signed up before the pause log in too.
    // if (!user.isEmailVerified) {
    //   throw new AppError(httpStatus.FORBIDDEN, "Email address is not verified");
    // }

    const tokens = createUserTokens({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    return tokens;
  },

  // [OTP DISABLED] Both methods are stubbed while OTP is paused; their routes are
  // also commented out in auth.route.ts. The original code is kept below.
  async verifyOTP(_email: string, _otp: string): Promise<IAuthTokens> {
    throw new AppError(
      httpStatus.SERVICE_UNAVAILABLE,
      "OTP verification is temporarily disabled"
    );
  },

  async resendOTP(_email: string): Promise<void> {
    throw new AppError(
      httpStatus.SERVICE_UNAVAILABLE,
      "OTP verification is temporarily disabled"
    );
  },

  // async verifyOTP(email: string, otp: string): Promise<IAuthTokens> {
  //   const user = await prisma.user.findUnique({
  //     where: { email },
  //   });
  //
  //   if (!user) {
  //     throw new AppError(httpStatus.NOT_FOUND, "User not found");
  //   }
  //
  //   if (user.isEmailVerified) {
  //     throw new AppError(httpStatus.BAD_REQUEST, "Email is already verified");
  //   }
  //
  //   const isValid = await verifyOTPUtil(email, otp);
  //
  //   if (!isValid) {
  //     throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired OTP");
  //   }
  //
  //   // Mark email as verified
  //   await prisma.user.update({
  //     where: { id: user.id },
  //     data: {
  //       isEmailVerified: true,
  //     },
  //   });
  //
  //   // Delete OTP from Redis
  //   await deleteOTP(email);
  //
  //   // Generate and return tokens
  //   const tokens = createUserTokens({
  //     userId: user.id,
  //     email: user.email,
  //     role: user.role,
  //   });
  //
  //   return tokens;
  // },
  //
  // async resendOTP(email: string): Promise<void> {
  //   const user = await prisma.user.findUnique({
  //     where: { email },
  //   });
  //
  //   if (!user) {
  //     throw new AppError(httpStatus.NOT_FOUND, "User not found");
  //   }
  //
  //   if (user.isEmailVerified) {
  //     throw new AppError(httpStatus.BAD_REQUEST, "Email is already verified");
  //   }
  //
  //   // Check rate limiting
  //   const canResend = await canResendOTP(email);
  //   if (!canResend) {
  //     throw new AppError(
  //       httpStatus.TOO_MANY_REQUESTS,
  //       "Too many resend requests. Please try again later."
  //     );
  //   }
  //
  //   // Generate and store new OTP
  //   const otp = generateOTP();
  //   await storeOTP(email, otp);
  //
  //   // Record resend attempt
  //   await recordOTPResend(email);
  //
  //   // Send OTP email (non-blocking, errors are handled internally)
  //   sendOTPEmail(email, otp, user.name).catch((error) => {
  //     // Additional error handling if needed
  //     console.error("[Auth] Failed to resend OTP email:", error);
  //   });
  // },

  async getMe(userId: string): Promise<{
    id: string;
    name: string;
    email: string;
    role: UserRole;
    isApproved: boolean;
    isEmailVerified: boolean;
  }> {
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

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role as UserRole,
      isApproved: user.isApproved,
      isEmailVerified: user.isEmailVerified,
    };
  },
};
