import { z, ZodType } from "zod";

import * as admin from "../modules/admin/admin.validation";
import * as auth from "../modules/auth/auth.validation";
import * as availability from "../modules/availability/availability.validation";
import * as booking from "../modules/booking/booking.validation";
import * as listing from "../modules/listing/listing.validation";
import * as message from "../modules/message/message.validation";
import * as notification from "../modules/notification/notification.validation";
import * as payment from "../modules/payment/payment.validation";
import * as review from "../modules/review/review.validation";
import * as user from "../modules/user/user.validation";
import * as wishlist from "../modules/wishlist/wishlist.validation";

/**
 * OpenAPI 3.1 document served at /api/docs.
 *
 * Request bodies and query parameters are generated from the same Zod schemas
 * the routes use for validation, so the docs cannot drift from the code.
 * Only the endpoint list below (path, method, summary, auth) is hand-written.
 */

type Auth = "public" | "optional" | "required";
type Method = "get" | "post" | "patch" | "delete";

type Endpoint = {
  method: Method;
  path: string; // Express style, e.g. /listings/:id
  tag: string;
  summary: string;
  auth: Auth;
  roles?: string[];
  schema?: ZodType; // z.object({ body?, query?, params? })
  multipart?: boolean;
};

const endpoints: Endpoint[] = [
  // Auth
  { method: "post", path: "/auth/register", tag: "Auth", summary: "Create a tourist or guide account; emails a 6-digit verification code", auth: "public", schema: auth.registerSchema },
  { method: "post", path: "/auth/verify-otp", tag: "Auth", summary: "Verify the email code. Tourists are signed in; guides wait for admin approval", auth: "public", schema: auth.verifyOTPSchema },
  { method: "post", path: "/auth/resend-otp", tag: "Auth", summary: "Send a new verification code (max 3 per hour)", auth: "public", schema: auth.resendOTPSchema },
  { method: "post", path: "/auth/login", tag: "Auth", summary: "Sign in. Returns an access token and sets the httpOnly refresh cookie", auth: "public", schema: auth.loginSchema },
  { method: "post", path: "/auth/refresh", tag: "Auth", summary: "Exchange the refresh cookie for a new access token (rotates the cookie)", auth: "public" },
  { method: "post", path: "/auth/logout", tag: "Auth", summary: "Revoke the refresh token and clear the cookie", auth: "public" },
  { method: "get", path: "/auth/me", tag: "Auth", summary: "Current user", auth: "required" },

  // Users
  { method: "get", path: "/users/me", tag: "Users", summary: "My full profile", auth: "required" },
  { method: "patch", path: "/users/me/profile", tag: "Users", summary: "Update my profile", auth: "required", schema: user.updateProfileSchema },
  { method: "post", path: "/users/me/profile", tag: "Users", summary: "Create my profile", auth: "required", schema: user.createProfileSchema },
  { method: "patch", path: "/users/me/guide-profile", tag: "Users", summary: "Update my guide profile", auth: "required", roles: ["GUIDE"], schema: user.updateGuideProfileSchema },
  { method: "post", path: "/users/me/guide-profile", tag: "Users", summary: "Create my guide profile", auth: "required", roles: ["GUIDE"], schema: user.createGuideProfileSchema },
  { method: "patch", path: "/users/me/change-password", tag: "Users", summary: "Change my password", auth: "required", schema: user.changePasswordSchema },
  { method: "get", path: "/users/:id", tag: "Users", summary: "Another user's public profile", auth: "required" },

  // Listings
  { method: "get", path: "/listings", tag: "Listings", summary: "Search tours (paginated). Guides signed in may see their own drafts with ?guideId=<self>", auth: "optional", schema: listing.getListingsQuerySchema },
  { method: "get", path: "/listings/:id", tag: "Listings", summary: "Tour details (non-active tours only for their guide or admins)", auth: "optional" },
  { method: "post", path: "/listings", tag: "Listings", summary: "Create a tour", auth: "required", roles: ["GUIDE"], schema: listing.createListingSchema },
  { method: "patch", path: "/listings/:id", tag: "Listings", summary: "Update a tour", auth: "required", roles: ["GUIDE", "ADMIN"], schema: listing.updateListingSchema },
  { method: "delete", path: "/listings/:id", tag: "Listings", summary: "Delete a tour (soft delete)", auth: "required", roles: ["GUIDE", "ADMIN"] },

  // Bookings
  { method: "post", path: "/bookings", tag: "Bookings", summary: "Request a booking. Rejected if the guide already has a confirmed tour at that time", auth: "required", roles: ["TOURIST"], schema: booking.createBookingSchema },
  { method: "get", path: "/bookings/me", tag: "Bookings", summary: "My bookings (as tourist or guide; admins see all)", auth: "required", schema: booking.getBookingsQuerySchema },
  { method: "get", path: "/bookings/:id", tag: "Bookings", summary: "Booking details", auth: "required", schema: booking.getBookingByIdSchema },
  { method: "patch", path: "/bookings/:id/status", tag: "Bookings", summary: "Change status. Guide: PENDING→ACCEPTED/DECLINED, ACCEPTED/PAID→CANCELLED, PAID→COMPLETED. Tourist: PENDING/ACCEPTED→CANCELLED", auth: "required", schema: booking.updateBookingStatusSchema },

  // Messages
  { method: "post", path: "/bookings/:bookingId/messages", tag: "Messages", summary: "Send a message about a booking", auth: "required", schema: message.createMessageSchema },
  { method: "get", path: "/bookings/:bookingId/messages", tag: "Messages", summary: "Conversation for a booking", auth: "required", schema: message.getMessagesByBookingSchema },
  { method: "patch", path: "/bookings/:bookingId/messages/read", tag: "Messages", summary: "Mark messages as read", auth: "required", schema: message.markMessagesAsReadSchema },

  // Payments
  { method: "post", path: "/payments/booking/:bookingId", tag: "Payments", summary: "Start Stripe Checkout for an accepted booking", auth: "required", roles: ["TOURIST"], schema: payment.createPaymentSchema },
  { method: "get", path: "/payments/booking/:bookingId", tag: "Payments", summary: "Payment status for a booking", auth: "required", schema: payment.getPaymentByBookingSchema },
  { method: "post", path: "/payments/webhook", tag: "Payments", summary: "Stripe webhook (verified by Stripe signature, not by login)", auth: "public" },

  // Reviews
  { method: "post", path: "/reviews", tag: "Reviews", summary: "Review a completed booking", auth: "required", roles: ["TOURIST"], schema: review.createReviewSchema },
  { method: "get", path: "/reviews/featured", tag: "Reviews", summary: "Recent 4-5 star reviews for the homepage", auth: "public", schema: review.getFeaturedReviewsSchema },
  { method: "get", path: "/reviews/listings/:id", tag: "Reviews", summary: "Reviews for a tour (paginated)", auth: "public", schema: review.getReviewsByListingSchema },

  // Availability
  { method: "get", path: "/availability", tag: "Availability", summary: "A guide's availability slots (?guideId=...)", auth: "optional", schema: availability.getAvailabilitySlotsSchema },
  { method: "get", path: "/availability/check", tag: "Availability", summary: "Check whether a guide is available", auth: "public", schema: availability.checkAvailabilitySchema },
  { method: "post", path: "/availability", tag: "Availability", summary: "Add an availability slot", auth: "required", roles: ["GUIDE"], schema: availability.createAvailabilitySlotSchema },
  { method: "patch", path: "/availability/:id", tag: "Availability", summary: "Update an availability slot", auth: "required", roles: ["GUIDE"], schema: availability.updateAvailabilitySlotSchema },
  { method: "delete", path: "/availability/:id", tag: "Availability", summary: "Delete an availability slot", auth: "required", roles: ["GUIDE"], schema: availability.deleteAvailabilitySlotSchema },

  // Guides
  { method: "get", path: "/guide", tag: "Guides", summary: "Public guide directory (paginated)", auth: "public" },
  { method: "get", path: "/guide/:id", tag: "Guides", summary: "Public guide profile with stats", auth: "public" },
  { method: "get", path: "/guide/analytics", tag: "Guides", summary: "My dashboard numbers", auth: "required", roles: ["GUIDE"] },
  { method: "get", path: "/guide/badges", tag: "Guides", summary: "My badges", auth: "required", roles: ["GUIDE"] },

  // Wishlist
  { method: "get", path: "/wishlist", tag: "Wishlist", summary: "My saved tours", auth: "required" },
  { method: "post", path: "/wishlist", tag: "Wishlist", summary: "Save a tour", auth: "required", schema: wishlist.addToWishlistSchema },
  { method: "delete", path: "/wishlist/:listingId", tag: "Wishlist", summary: "Remove a saved tour", auth: "required", schema: wishlist.removeFromWishlistSchema },
  { method: "get", path: "/wishlist/check/:listingId", tag: "Wishlist", summary: "Is this tour saved?", auth: "required" },

  // Notifications
  { method: "get", path: "/notifications", tag: "Notifications", summary: "My notifications (paginated)", auth: "required", schema: notification.getNotificationsQuerySchema },
  { method: "get", path: "/notifications/unread-count", tag: "Notifications", summary: "Unread count", auth: "required" },
  { method: "patch", path: "/notifications/:id/read", tag: "Notifications", summary: "Mark one as read", auth: "required", schema: notification.markAsReadSchema },
  { method: "patch", path: "/notifications/read-all", tag: "Notifications", summary: "Mark all as read", auth: "required" },

  // Uploads
  { method: "post", path: "/upload/image", tag: "Uploads", summary: "Upload an image (multipart field \"image\") to object storage", auth: "required", multipart: true },

  // Admin
  { method: "get", path: "/admin/users", tag: "Admin", summary: "List users", auth: "required", roles: ["ADMIN"], schema: admin.getUsersQuerySchema },
  { method: "patch", path: "/admin/users/:id", tag: "Admin", summary: "Approve, ban or change a user", auth: "required", roles: ["ADMIN"], schema: admin.updateUserSchema },
  { method: "get", path: "/admin/listings", tag: "Admin", summary: "List all tours", auth: "required", roles: ["ADMIN"], schema: admin.getListingsQuerySchema },
  { method: "patch", path: "/admin/listings/:id", tag: "Admin", summary: "Change a tour's status", auth: "required", roles: ["ADMIN"], schema: admin.updateListingSchema },
  { method: "get", path: "/admin/bookings", tag: "Admin", summary: "List all bookings", auth: "required", roles: ["ADMIN"], schema: admin.getBookingsQuerySchema },
  { method: "get", path: "/admin/analytics", tag: "Admin", summary: "Platform analytics", auth: "required", roles: ["ADMIN"] },

  // Health
  { method: "get", path: "/health", tag: "Health", summary: "Service health: database status, uptime, memory", auth: "public" },
];

type JsonSchema = Record<string, unknown>;

const toJsonSchema = (schema: ZodType): JsonSchema => {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as JsonSchema;
  delete json.$schema;
  return json;
};

/** Returns the Zod shape of one part (body/query/params) of a request schema. */
const partOf = (schema: ZodType | undefined, part: "body" | "query" | "params") => {
  if (!(schema instanceof z.ZodObject)) return undefined;
  const value = schema.shape[part];
  return value instanceof z.ZodType ? value : undefined;
};

const unwrapObject = (schema: ZodType | undefined): z.ZodObject | undefined => {
  let current: unknown = schema;
  // Unwrap .optional() / .default() / .pipe() wrappers around an object
  for (let i = 0; i < 5 && current && !(current instanceof z.ZodObject); i++) {
    const def = (current as { def?: { innerType?: unknown; in?: unknown } }).def;
    current = def?.innerType ?? def?.in;
  }
  return current instanceof z.ZodObject ? current : undefined;
};

const errorResponse = (description: string) => ({
  description,
  content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
});

const buildOperation = (endpoint: Endpoint) => {
  const parameters: JsonSchema[] = [];

  // Path parameters from the Express path
  for (const match of endpoint.path.matchAll(/:(\w+)/g)) {
    parameters.push({ name: match[1], in: "path", required: true, schema: { type: "string" } });
  }

  // Query parameters from the Zod "query" object
  const query = unwrapObject(partOf(endpoint.schema, "query"));
  if (query) {
    for (const [name, field] of Object.entries(query.shape)) {
      const fieldSchema = field as ZodType;
      parameters.push({
        name,
        in: "query",
        required: !fieldSchema.safeParse(undefined).success,
        schema: toJsonSchema(fieldSchema),
      });
    }
  }

  const body = partOf(endpoint.schema, "body");
  const requestBody = endpoint.multipart
    ? {
        required: true,
        content: {
          "multipart/form-data": {
            schema: {
              type: "object",
              properties: { image: { type: "string", format: "binary" } },
              required: ["image"],
            },
          },
        },
      }
    : body
      ? { required: true, content: { "application/json": { schema: toJsonSchema(body) } } }
      : undefined;

  const roleNote = endpoint.roles ? ` Roles: ${endpoint.roles.join(", ")}.` : "";
  const authNote =
    endpoint.auth === "optional" ? " Works without login; shows more when signed in." : "";

  const responses: Record<string, unknown> = {
    "200": {
      description: "Success",
      content: { "application/json": { schema: { $ref: "#/components/schemas/Success" } } },
    },
  };
  if (body || query || endpoint.multipart) responses["400"] = errorResponse("Validation error");
  if (endpoint.auth === "required") {
    responses["401"] = errorResponse("Missing or expired access token");
    responses["403"] = errorResponse("Not allowed for this role or account state");
  }
  if (endpoint.path.includes(":")) responses["404"] = errorResponse("Not found");

  return {
    tags: [endpoint.tag],
    summary: endpoint.summary,
    description: `${endpoint.summary}.${roleNote}${authNote}`,
    ...(endpoint.auth === "required" ? { security: [{ bearerAuth: [] }] } : {}),
    ...(endpoint.auth === "optional" ? { security: [{}, { bearerAuth: [] }] } : {}),
    ...(parameters.length ? { parameters } : {}),
    ...(requestBody ? { requestBody } : {}),
    responses,
  };
};

export const buildOpenApiDocument = (serverUrl: string) => {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const endpoint of endpoints) {
    const openApiPath = endpoint.path.replace(/:(\w+)/g, "{$1}");
    paths[openApiPath] = { ...paths[openApiPath], [endpoint.method]: buildOperation(endpoint) };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "TourGuide API",
      version: "1.0.0",
      description:
        "REST API for TourGuide, a marketplace connecting tourists with local guides.\n\n" +
        "**Auth:** call `POST /auth/login`, then click **Authorize** and paste the `accessToken`. " +
        "Access tokens last 15 minutes; the browser app renews them with `POST /auth/refresh`, " +
        "which uses an httpOnly cookie.\n\n" +
        "**Responses** look like `{ success, message, data, meta? }`; errors like `{ success: false, message, errorSources? }`.",
    },
    servers: [{ url: serverUrl }],
    tags: [...new Set(endpoints.map((e) => e.tag))].map((name) => ({ name })),
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
      schemas: {
        Success: {
          type: "object",
          properties: {
            success: { type: "boolean", const: true },
            message: { type: "string" },
            data: {},
            meta: {
              type: "object",
              properties: {
                page: { type: "integer" },
                limit: { type: "integer" },
                total: { type: "integer" },
                totalPage: { type: "integer" },
              },
            },
          },
        },
        Error: {
          type: "object",
          properties: {
            success: { type: "boolean", const: false },
            message: { type: "string" },
            errorSources: {
              type: "array",
              items: {
                type: "object",
                properties: { path: { type: "string" }, message: { type: "string" } },
              },
            },
          },
        },
      },
    },
    paths,
  };
};
