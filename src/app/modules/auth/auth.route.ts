import { Router } from "express";
import { checkAuth } from "../../middlewares/checkAuth";
import { validateRequest } from "../../middlewares/validateRequest";
import { AuthController } from "./auth.controller";
import {
  loginSchema,
  registerSchema,
  resendOTPSchema,
  verifyOTPSchema,
} from "./auth.validation";

const router = Router();

// Endpoint details (bodies, responses) are documented in /api/docs.

router.post("/register", validateRequest(registerSchema), AuthController.register);
router.post("/login", validateRequest(loginSchema), AuthController.login);
router.post("/verify-otp", validateRequest(verifyOTPSchema), AuthController.verifyOTP);
router.post("/resend-otp", validateRequest(resendOTPSchema), AuthController.resendOTP);

// Uses the httpOnly refresh cookie; returns a new access token and rotates the cookie.
router.post("/refresh", AuthController.refresh);
router.post("/logout", AuthController.logout);

router.get("/me", checkAuth, AuthController.getMe);

export const AuthRoutes = router;
