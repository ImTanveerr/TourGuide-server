import { Prisma } from "@prisma/client";
import Stripe from "stripe";
import httpStatus from "http-status";
import { prisma } from "../../config/prisma";
import { config } from "../../config/env";
import { AppError } from "../../errorHelpers/AppError";
import { NotificationService } from "../notification/notification.service";
import { NotificationType } from "../notification/notification.interface";
import {
  IPaymentResponse,
  PaymentStatus,
} from "./payment.interface";
import { PaymentRecord } from "../../interfaces/prisma.types";
import { fromCents } from "../../utils/money";

// Initialize Stripe
const stripe = config.stripe.secretKey
  ? new Stripe(config.stripe.secretKey, {
      apiVersion: "2025-11-17.clover",
    })
  : null;

export const PaymentService = {
  async createPaymentSession(
    bookingId: string,
    touristId: string
  ): Promise<IPaymentResponse> {
    if (!stripe) {
      throw new AppError(
        httpStatus.INTERNAL_SERVER_ERROR,
        "Stripe is not configured"
      );
    }
    // Get booking details
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        listing: true,
        tourist: true,
        payment: true,
      },
    });

    if (!booking) {
      throw new AppError(httpStatus.NOT_FOUND, "Booking not found");
    }

    // Authorization check
    if (booking.touristId !== touristId) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "You can only create payment for your own bookings"
      );
    }

    // Validate booking status
    if (booking.status !== "ACCEPTED") {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "Booking must be accepted before payment"
      );
    }

    // Check if payment already exists and succeeded
    if (booking.payment && booking.payment.status === "SUCCEEDED") {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "Payment already completed for this booking"
      );
    }

    // Validate booking date is in the future
    const now = new Date();
    if (booking.date <= now) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "Cannot pay for past bookings"
      );
    }

    // Create or update payment record
    let payment = booking.payment;
    if (!payment) {
      payment = await prisma.payment.create({
        data: {
          bookingId,
          amountCents: booking.totalPriceCents,
          currency: "USD",
          status: "PENDING",
        },
      });
    }

    // Create Stripe Checkout Session
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: booking.listing.title,
              description: `Tour booking for ${booking.date.toLocaleDateString()} - ${booking.groupSize} person(s)`,
            },
            unit_amount: booking.totalPriceCents, // Stripe also counts in cents
          },
          quantity: 1,
        },
      ],
      success_url: `${config.frontendUrl}/dashboard/tourist/bookings?payment=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${config.frontendUrl}/dashboard/tourist/bookings?payment=cancelled`,
      client_reference_id: bookingId,
      metadata: {
        bookingId,
        touristId: booking.touristId,
        guideId: booking.guideId,
        listingId: booking.listingId,
      },
      customer_email: booking.tourist.email,
    });

    // Update payment record with Stripe session ID
    const updatedPayment = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        stripeCheckoutSessionId: session.id,
      },
    });

    return {
      ...this.mapPaymentToResponse(updatedPayment),
      checkoutUrl: session.url || undefined,
    };
  },

  async handleWebhook(
    signature: string,
    body: string | Buffer
  ): Promise<void> {
    if (!stripe) {
      throw new AppError(
        httpStatus.INTERNAL_SERVER_ERROR,
        "Stripe is not configured"
      );
    }

    let event: Stripe.Event;

    try {
      event = stripe.webhooks.constructEvent(
        body,
        signature,
        config.stripe.webhookSecret
      );
    } catch (err) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `Webhook signature verification failed: ${err}`
      );
    }

    // Handle different event types
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;
        await this.handleCheckoutCompleted(session);
        break;
      }

      case "payment_intent.succeeded": {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        await this.handlePaymentIntentSucceeded(paymentIntent);
        break;
      }

      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge;
        await this.handleRefund(charge);
        break;
      }

      case "checkout.session.async_payment_failed": {
        const session = event.data.object as Stripe.Checkout.Session;
        await this.handlePaymentFailed(session);
        break;
      }

      default:
        console.log(`Unhandled event type: ${event.type}`);
    }
  },

  /**
   * Marks the payment SUCCEEDED and the booking PAID in one transaction.
   * Stripe may deliver the same event more than once; the conditional updates
   * make a repeat delivery a no-op, so notifications are only sent once.
   */
  async markBookingPaid(
    bookingId: string,
    paymentWhere: Prisma.PaymentWhereInput,
    paymentData: Prisma.PaymentUpdateManyMutationInput
  ): Promise<void> {
    const result = await prisma.$transaction(async (tx) => {
      const paymentUpdate = await tx.payment.updateMany({
        where: { bookingId, status: { not: "SUCCEEDED" }, ...paymentWhere },
        data: { ...paymentData, status: "SUCCEEDED", paidAt: new Date() },
      });

      if (paymentUpdate.count === 0) {
        return { changed: false as const };
      }

      // Only an ACCEPTED booking becomes PAID. If it was cancelled meanwhile,
      // the money must be refunded manually, so log it loudly.
      const bookingUpdate = await tx.booking.updateMany({
        where: { id: bookingId, status: "ACCEPTED" },
        data: { status: "PAID" },
      });
      if (bookingUpdate.count === 0) {
        console.error(
          `[Payment] Payment succeeded for booking ${bookingId}, but the booking is no longer ACCEPTED. Refund required.`
        );
      }

      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { listing: { select: { title: true } } },
      });
      return { changed: true as const, booking };
    });

    if (!result.changed || !result.booking) {
      console.log(`[Payment] Event for booking ${bookingId} already processed`);
      return;
    }

    const { booking } = result;
    const notify = (userId: string, title: string, message: string) =>
      NotificationService.createNotification({
        userId,
        type: NotificationType.PAYMENT_RECEIVED,
        title,
        message,
        dataJson: { bookingId, listingId: booking.listingId },
      }).catch((error: unknown) => {
        console.error("[Payment] Failed to send notification:", error);
      });

    await Promise.all([
      notify(
        booking.touristId,
        "Payment Successful!",
        `Your payment for "${booking.listing.title}" has been confirmed. Your tour is booked!`
      ),
      notify(
        booking.guideId,
        "Payment Received",
        `Payment has been received for booking "${booking.listing.title}".`
      ),
    ]);
  },

  async handleCheckoutCompleted(
    session: Stripe.Checkout.Session
  ): Promise<void> {
    const bookingId = session.client_reference_id || session.metadata?.bookingId;

    if (!bookingId) {
      console.error("No booking ID found in Stripe session");
      return;
    }

    // Async payment methods complete later (async_payment_succeeded).
    if (session.payment_status !== "paid") {
      return;
    }

    const paymentIntentId =
      typeof session.payment_intent === "string" ? session.payment_intent : undefined;
    const customerId =
      typeof session.customer === "string" ? session.customer : undefined;

    await this.markBookingPaid(
      bookingId,
      { stripeCheckoutSessionId: session.id },
      {
        stripePaymentIntentId: paymentIntentId,
        stripePaymentId: paymentIntentId,
        stripeCustomerId: customerId,
      }
    );
  },

  async handlePaymentIntentSucceeded(
    paymentIntent: Stripe.PaymentIntent
  ): Promise<void> {
    const bookingId = paymentIntent.metadata?.bookingId;

    if (!bookingId) {
      // Checkout sessions don't copy metadata onto the PaymentIntent; those
      // payments are handled by checkout.session.completed instead.
      return;
    }

    await this.markBookingPaid(
      bookingId,
      { stripePaymentIntentId: paymentIntent.id },
      {
        stripePaymentId: paymentIntent.id,
        stripeCustomerId:
          typeof paymentIntent.customer === "string"
            ? paymentIntent.customer
            : undefined,
      }
    );
  },

  async handleRefund(charge: Stripe.Charge): Promise<void> {
    const paymentIntentId =
      typeof charge.payment_intent === "string" ? charge.payment_intent : undefined;
    const paymentId = paymentIntentId || charge.id;

    // Payment and booking change together or not at all.
    await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findFirst({
        where: {
          OR: [
            { stripePaymentId: paymentId },
            { stripePaymentIntentId: paymentId },
          ],
        },
      });

      if (!payment) {
        console.error(`Payment not found for refund: ${paymentId}`);
        return;
      }

      if (payment.status === "REFUNDED") {
        return; // repeat delivery
      }

      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "REFUNDED", refundedAt: new Date() },
      });

      await tx.booking.update({
        where: { id: payment.bookingId },
        data: { status: "CANCELLED", cancelledAt: new Date() },
      });
    });
  },

  async handlePaymentFailed(
    session: Stripe.Checkout.Session
  ): Promise<void> {
    const bookingId = session.client_reference_id || session.metadata?.bookingId;

    if (!bookingId) {
      return;
    }

    // Get booking for notification
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { listing: true },
    });

    // Update payment status to FAILED
    await prisma.payment.updateMany({
      where: {
        bookingId,
        stripeCheckoutSessionId: session.id,
      },
      data: {
        status: "FAILED",
      },
    });

    // Booking stays as ACCEPTED (tourist can retry)
    // Send notification to tourist
    if (booking) {
      await NotificationService.createNotification({
        userId: booking.touristId,
        type: NotificationType.PAYMENT_FAILED,
        title: "Payment Failed",
        message: `Your payment for "${booking.listing.title}" failed. Please try again.`,
        dataJson: { bookingId, listingId: booking.listingId },
      }).catch((error: unknown) => {
        console.error("[Payment] Failed to send notification:", error);
      });
    }
  },

  async getPaymentByBookingId(
    bookingId: string,
    userId: string,
    userRole: string
  ): Promise<IPaymentResponse | null> {
    // Get booking to verify authorization
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
    });

    if (!booking) {
      throw new AppError(httpStatus.NOT_FOUND, "Booking not found");
    }

    // Authorization check
    if (userRole !== "ADMIN") {
      if (
        userRole === "TOURIST" &&
        booking.touristId !== userId
      ) {
        throw new AppError(
          httpStatus.FORBIDDEN,
          "You can only view payment for your own bookings"
        );
      }
      if (userRole === "GUIDE" && booking.guideId !== userId) {
        throw new AppError(
          httpStatus.FORBIDDEN,
          "You can only view payment for bookings on your listings"
        );
      }
    }

    // Get payment
    const payment = await prisma.payment.findUnique({
      where: { bookingId },
    });

    if (!payment) {
      return null;
    }

    return this.mapPaymentToResponse(payment);
  },

  // Helper method to map Prisma payment to response format
  mapPaymentToResponse(payment: PaymentRecord): IPaymentResponse {
    return {
      id: payment.id,
      bookingId: payment.bookingId,
      amount: fromCents(payment.amountCents),
      currency: payment.currency,
      status: payment.status as PaymentStatus,
      stripeCheckoutSessionId: payment.stripeCheckoutSessionId,
      stripePaymentIntentId: payment.stripePaymentIntentId,
      stripeCustomerId: payment.stripeCustomerId,
      stripePaymentId: payment.stripePaymentId,
      paidAt: payment.paidAt,
      refundedAt: payment.refundedAt,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };
  },
};

