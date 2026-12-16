import { Request, Response } from "express";
import httpStatus from "http-status";

import { config } from "../../config/env";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import {
  REFRESH_COOKIE_NAME,
  refreshCookieOptions,
} from "../../utils/userTokens";
import { AuthService } from "./auth.service";

/**
 * The refresh token only ever travels in an httpOnly cookie. Responses carry
 * just the short-lived access token, which the client keeps in memory/storage.
 */
const sendSession = (
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
  message: string
) => {
  res.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, refreshCookieOptions());
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message,
    data: {
      accessToken: tokens.accessToken,
      expiresIn: config.jwt.accessExpiresIn,
    },
  });
};

const clearSessionCookie = (res: Response) => {
  // maxAge must not be passed to clearCookie
  const { maxAge: _maxAge, ...options } = refreshCookieOptions();
  res.clearCookie(REFRESH_COOKIE_NAME, options);
};

export const AuthController = {
  register: catchAsync(async (req: Request, res: Response) => {
    const result = await AuthService.register(req.body);

    sendResponse(res, {
      statusCode: httpStatus.CREATED,
      success: true,
      message:
        "Registration successful. Please verify your email with the code sent to your inbox.",
      data: { user: result.user },
    });
  }),

  login: catchAsync(async (req: Request, res: Response) => {
    const tokens = await AuthService.login(req.body);
    sendSession(res, tokens, "Login successful");
  }),

  verifyOTP: catchAsync(async (req: Request, res: Response) => {
    const { email, otp } = req.body as { email: string; otp: string };

    const result = await AuthService.verifyOTP(email, otp);

    if (result.needsApproval) {
      sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message:
          "Email verified. Your account is pending approval by an administrator.",
        data: { needsApproval: true },
      });
      return;
    }

    sendSession(res, result.tokens, "Email verified successfully");
  }),

  resendOTP: catchAsync(async (req: Request, res: Response) => {
    const { email } = req.body as { email: string };

    await AuthService.resendOTP(email);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: "If the account needs verification, a new code has been sent.",
      data: null,
    });
  }),

  refresh: catchAsync(async (req: Request, res: Response) => {
    try {
      const tokens = await AuthService.refresh(
        req.cookies?.[REFRESH_COOKIE_NAME]
      );
      sendSession(res, tokens, "Session refreshed");
    } catch (error) {
      clearSessionCookie(res);
      throw error;
    }
  }),

  logout: catchAsync(async (req: Request, res: Response) => {
    await AuthService.logout(req.cookies?.[REFRESH_COOKIE_NAME]);
    clearSessionCookie(res);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: "Logged out",
      data: null,
    });
  }),

  getMe: catchAsync(async (req: Request, res: Response) => {
    // req.user is set by checkAuth middleware
    const user = await AuthService.getMe(req.user!.userId);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: "User profile retrieved successfully",
      data: { user },
    });
  }),
};
