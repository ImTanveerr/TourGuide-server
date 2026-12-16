import { Resend } from "resend";
import { config } from "../config/env";
import { SendOTPEmail } from "../templates/send-otp";

// Create Resend client lazily to ensure config is loaded
function getResendClient() {
  if (!config.resend.apiKey) {
    return null;
  }
  return new Resend(config.resend.apiKey);
}

/**
 * Send OTP verification email
 */
export async function sendOTPEmail(
  email: string,
  otp: string,
  name: string
): Promise<void> {
  // TEMP: print the email and OTP in the terminal so sign-up can be tested
  // without checking the inbox. Remove this block before going live.
  console.log(
    `\n==================== OTP ====================\n` +
      `  Email: ${email}\n` +
      `  OTP:   ${otp}\n` +
      `=============================================\n`
  );
  // END TEMP

  const resend = getResendClient();
  if (!resend) {
    console.warn("[Email] RESEND_API_KEY is not configured; OTP email not sent.");
    return;
  }

  // Free email providers cannot be used as a Resend sender
  const fromEmail = config.resend.fromEmail;
  if (/@(gmail|yahoo|hotmail)\.com$/i.test(fromEmail)) {
    console.error(
      `[Email] Invalid from email: ${fromEmail}. Use onboarding@resend.dev or a verified domain.`
    );
    return;
  }

  const verificationUrl = `${
    config.frontendUrl
  }/verify-otp?email=${encodeURIComponent(email)}`;

  try {
    const { data, error } = await resend.emails.send({
      from: fromEmail,
      to: email,
      subject: "Verify Your Email - TourGuide",
      html: SendOTPEmail({
        otp,
        verificationUrl,
        name,
      }),
    });

    if (error) {
      console.error("[Email] Failed to send OTP email:", error);
      // Don't throw - allow registration to succeed even if email fails
      return;
    }

    console.log(`[Email] OTP email sent (id: ${data?.id})`);
  } catch (error) {
    console.error("[Email] Error sending OTP email:", error);
    // Don't throw - allow registration to succeed even if email fails
  }
}
