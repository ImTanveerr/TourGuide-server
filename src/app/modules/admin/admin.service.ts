import { Prisma } from "@prisma/client";
import httpStatus from "http-status";
import { prisma } from "../../config/prisma";
import { AppError } from "../../errorHelpers/AppError";
import { QueryBuilder } from "../../utils/QueryBuilder";
import { NotificationService } from "../notification/notification.service";
import { NotificationType } from "../notification/notification.interface";
import {
  IAdminAnalyticsResponse,
  IAdminListingUpdatePayload,
  IAdminUserUpdatePayload,
} from "./admin.interface";
import { fromCents } from "../../utils/money";

export const AdminService = {
  async getUsers(query: Record<string, string>): Promise<{
    users: unknown[];
    meta: { page: number; limit: number; totalPage: number; total: number };
  }> {
    const baseFilter: Prisma.UserWhereInput = {};

    if (query.role) {
      baseFilter.role = query.role as Prisma.UserWhereInput["role"];
    }

    if (query.isBanned !== undefined) {
      baseFilter.isBanned = query.isBanned === "true";
    }

    if (query.isApproved !== undefined) {
      baseFilter.isApproved = query.isApproved === "true";
    }

    const queryBuilder = new QueryBuilder<Prisma.UserWhereInput>(prisma.user, query)
      .filter(baseFilter)
      .search(["name", "email"])
      .sort({ createdAt: "desc" })
      .paginate()
      .includeRelations({
        profile: true,
        guideProfile: true,
      });

    const [users, meta] = await Promise.all([
      queryBuilder.build<
        Prisma.UserGetPayload<{ include: { profile: true; guideProfile: true } }>
      >(),
      queryBuilder.getMeta(),
    ]);

    const sanitizedUsers = users.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isApproved: user.isApproved,
      isBanned: user.isBanned,
      isEmailVerified: user.isEmailVerified,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      profile: user.profile,
      guideProfile: user.guideProfile,
    }));

    return {
      users: sanitizedUsers,
      meta,
    };
  },

  async updateUser(
    userId: string,
    payload: IAdminUserUpdatePayload
  ): Promise<unknown> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new AppError(httpStatus.NOT_FOUND, "User not found");
    }

    const updateData: Prisma.UserUpdateInput = {};

    if (payload.isBanned !== undefined) {
      updateData.isBanned = payload.isBanned;
      // Send notification
      await NotificationService.createNotification({
        userId,
        type: payload.isBanned
          ? NotificationType.ACCOUNT_BANNED
          : NotificationType.ACCOUNT_UNBANNED,
        title: payload.isBanned ? "Account Banned" : "Account Unbanned",
        message: payload.isBanned
          ? "Your account has been banned. Please contact support for more information."
          : "Your account has been unbanned. You can now use the platform again.",
      });
    }

    if (payload.isApproved !== undefined) {
      updateData.isApproved = payload.isApproved;
    }

    if (payload.role !== undefined) {
      updateData.role = payload.role;
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: updateData,
      include: {
        profile: true,
        guideProfile: true,
      },
    });

    return updated; // password is omitted globally (config/prisma.ts)
  },

  async getListings(query: Record<string, string>): Promise<{
    listings: unknown[];
    meta: { page: number; limit: number; totalPage: number; total: number };
  }> {
    const baseFilter: Prisma.ListingWhereInput = {
      deletedAt: null,
    };

    if (query.status) {
      baseFilter.status = query.status as Prisma.ListingWhereInput["status"];
    }

    if (query.guideId) {
      baseFilter.guideId = query.guideId;
    }

    const queryBuilder = new QueryBuilder<Prisma.ListingWhereInput>(prisma.listing, query)
      .filter(baseFilter)
      .search(["title", "description", "city"])
      .sort({ createdAt: "desc" })
      .paginate()
      .includeRelations({
        guide: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        images: {
          orderBy: { order: "asc" },
          take: 1,
        },
      });

    const [listings, meta] = await Promise.all([
      queryBuilder.build(),
      queryBuilder.getMeta(),
    ]);

    return {
      listings,
      meta,
    };
  },

  async updateListing(
    listingId: string,
    payload: IAdminListingUpdatePayload
  ): Promise<unknown> {
    const listing = await prisma.listing.findUnique({
      where: { id: listingId },
      include: { guide: true },
    });

    if (!listing) {
      throw new AppError(httpStatus.NOT_FOUND, "Listing not found");
    }

    const updateData: Prisma.ListingUpdateInput = {};

    if (payload.status !== undefined) {
      updateData.status = payload.status;
      // Send notification to guide
      if (payload.status === "ACTIVE" && listing.status !== "ACTIVE") {
        await NotificationService.createNotification({
          userId: listing.guideId,
          type: NotificationType.LISTING_APPROVED,
          title: "Listing Approved",
          message: `Your listing "${listing.title}" has been approved and is now active.`,
          dataJson: { listingId: listing.id },
        });
      } else if (payload.status === "BLOCKED" && listing.status !== "BLOCKED") {
        await NotificationService.createNotification({
          userId: listing.guideId,
          type: NotificationType.LISTING_REJECTED,
          title: "Listing Blocked",
          message: `Your listing "${listing.title}" has been blocked. Please contact support for more information.`,
          dataJson: { listingId: listing.id },
        });
      }
    }

    const updated = await prisma.listing.update({
      where: { id: listingId },
      data: updateData,
      include: {
        guide: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        images: {
          orderBy: { order: "asc" },
        },
      },
    });

    return updated;
  },

  async getAnalytics(): Promise<IAdminAnalyticsResponse> {
    // Get total counts
    const [totalUsers, totalGuides, totalTourists, totalListings, totalBookings] =
      await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { role: "GUIDE" } }),
        prisma.user.count({ where: { role: "TOURIST" } }),
        prisma.listing.count({ where: { deletedAt: null } }),
        prisma.booking.count(),
      ]);

    // Revenue totals, computed by the database (previously every payment row
    // was loaded into memory and summed in JavaScript).
    const [revenueTotals, feeTotals] = await Promise.all([
      prisma.payment.aggregate({
        where: { status: "SUCCEEDED" },
        _sum: { amountCents: true },
      }),
      prisma.booking.aggregate({
        where: { payment: { status: "SUCCEEDED" } },
        _sum: { platformFeeCents: true },
      }),
    ]);
    const totalRevenue = fromCents(revenueTotals._sum?.amountCents ?? 0);
    const platformFees = fromCents(feeTotals._sum?.platformFeeCents ?? 0);

    // Bookings by status
    const bookingsByStatusRaw = await prisma.booking.groupBy({
      by: ["status"],
      _count: { id: true },
    });

    const bookingsByStatus: Record<string, number> = {};
    bookingsByStatusRaw.forEach((item) => {
      bookingsByStatus[item.status] = item._count.id;
    });

    // Bookings and revenue per month for the last 12 months, grouped in SQL
    // (previously every booking of the year was loaded and grouped in JS).
    const twelveMonthsAgo = new Date();
    twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12);

    const monthlyRows = await prisma.$queryRaw<
      { month: string; count: number; revenue: number }[]
    >(Prisma.sql`
      SELECT to_char(date_trunc('month', b."createdAt"), 'YYYY-MM') AS "month",
             COUNT(*)::int AS "count",
             (COALESCE(SUM(p."amountCents") FILTER (WHERE p."status" = 'SUCCEEDED'), 0) / 100.0)::float AS "revenue"
      FROM "Booking" b
      LEFT JOIN "Payment" p ON p."bookingId" = b."id"
      WHERE b."createdAt" >= ${twelveMonthsAgo}
      GROUP BY 1
      ORDER BY 1
    `);

    const bookingsByMonth = monthlyRows.map((row) => ({
      month: row.month,
      count: row.count,
      revenue: row.revenue,
    }));

    // Top cities
    const topCitiesRaw = await prisma.listing.groupBy({
      by: ["city", "country"],
      _count: { id: true },
      orderBy: { _count: { id: "desc" } },
      take: 10,
    });

    const topCities = topCitiesRaw.map((item) => ({
      city: item.city,
      country: item.country,
      count: item._count.id,
    }));

    // Top guides
    const topGuidesRaw = await prisma.booking.groupBy({
      by: ["guideId"],
      _count: { id: true },
      where: {
        payment: {
          status: "SUCCEEDED",
        },
      },
      orderBy: { _count: { id: "desc" } },
      take: 10,
    });

    const guideIds = topGuidesRaw.map((item) => item.guideId);
    const guides = await prisma.user.findMany({
      where: { id: { in: guideIds } },
      select: { id: true, name: true },
    });

    const guideMap = new Map(guides.map((g) => [g.id, g.name]));

    // Revenue for all top guides in ONE query (previously one query per guide).
    const revenueRows =
      guideIds.length > 0
        ? await prisma.$queryRaw<{ guideId: string; revenue: number }[]>(Prisma.sql`
            SELECT b."guideId" AS "guideId", (SUM(p."amountCents") / 100.0)::float AS "revenue"
            FROM "Payment" p
            JOIN "Booking" b ON b."id" = p."bookingId"
            WHERE p."status" = 'SUCCEEDED' AND b."guideId" IN (${Prisma.join(guideIds)})
            GROUP BY b."guideId"
          `)
        : [];
    const revenueByGuide = new Map(revenueRows.map((row) => [row.guideId, row.revenue]));

    const topGuides = topGuidesRaw.map((item) => ({
      guideId: item.guideId,
      guideName: guideMap.get(item.guideId) || "Unknown",
      bookings: item._count.id,
      revenue: revenueByGuide.get(item.guideId) ?? 0,
    }));

    // Popular categories
    const popularCategoriesRaw = await prisma.listing.groupBy({
      by: ["category"],
      _count: { id: true },
      orderBy: { _count: { id: "desc" } },
      take: 10,
    });

    const popularCategories = popularCategoriesRaw.map((item) => ({
      category: item.category,
      count: item._count.id,
    }));

    return {
      totalUsers,
      totalGuides,
      totalTourists,
      totalListings,
      totalBookings,
      totalRevenue,
      platformFees,
      bookingsByStatus,
      bookingsByMonth,
      topCities,
      topGuides,
      popularCategories,
    };
  },

  async getBookings(query: Record<string, string>): Promise<{
    bookings: unknown[];
    meta: { page: number; limit: number; totalPage: number; total: number };
  }> {
    const baseFilter: Prisma.BookingWhereInput = {};
    const dateRange: Prisma.DateTimeFilter = {};

    if (query.status) {
      baseFilter.status = query.status as Prisma.BookingWhereInput["status"];
    }

    if (query.touristId) {
      baseFilter.touristId = query.touristId;
    }

    if (query.guideId) {
      baseFilter.guideId = query.guideId;
    }

    if (query.listingId) {
      baseFilter.listingId = query.listingId;
    }

    // Handle date range filters
    if (query.dateFrom) {
      dateRange.gte = new Date(query.dateFrom);
    }

    if (query.dateTo) {
      dateRange.lte = new Date(query.dateTo);
    }

    if (dateRange.gte || dateRange.lte) {
      baseFilter.date = dateRange;
    }

    // Free-text search across the tour title and the people involved
    const search = query.search?.trim();
    if (search) {
      const contains = { contains: search, mode: "insensitive" as const };
      baseFilter.OR = [
        { listing: { title: contains } },
        { listing: { city: contains } },
        { tourist: { name: contains } },
        { tourist: { email: contains } },
        { guide: { name: contains } },
      ];
    }

    // Every filter is built above (dateFrom/dateTo/search are not columns), so
    // the query builder must not turn raw query params into filters itself.
    const queryBuilder = new QueryBuilder<Prisma.BookingWhereInput>(prisma.booking, query, {
      allowedFilters: [],
    })
      .filter(baseFilter)
      .sort({ createdAt: "desc" })
      .paginate()
      .includeRelations({
        listing: {
          include: {
            images: {
              orderBy: { order: "asc" },
              take: 1,
            },
          },
        },
        tourist: {
          include: {
            profile: true,
          },
        },
        guide: {
          include: {
            profile: true,
            guideProfile: true,
          },
        },
        payment: true,
        review: true,
      });

    const [bookings, meta] = await Promise.all([
      queryBuilder.build(),
      queryBuilder.getMeta(),
    ]);

    return {
      bookings,
      meta,
    };
  },
};

