import { BadgeType, Prisma } from "@prisma/client";
import httpStatus from "http-status";

import { prisma } from "../../config/prisma";
import { AppError } from "../../errorHelpers/AppError";
import { QueryBuilder } from "../../utils/QueryBuilder";
import { IGuideAnalytics, IGuideBadge } from "./guide.interface";
import { fromCents } from "../../utils/money";

type RatingSummary = { averageRating: number; totalReviews: number };

const roundRating = (value: number | null | undefined) =>
  Math.round((value ?? 0) * 10) / 10;

/**
 * Average rating and review count per guide, for many guides in ONE query.
 * (Reviews are linked to bookings, and bookings carry the guideId.)
 */
async function getRatingsByGuide(
  guideIds: string[]
): Promise<Map<string, RatingSummary>> {
  if (guideIds.length === 0) return new Map();

  const rows = await prisma.$queryRaw<
    { guideId: string; avg: number | null; count: number }[]
  >(Prisma.sql`
    SELECT b."guideId" AS "guideId",
           AVG(r."rating")::float AS "avg",
           COUNT(*)::int AS "count"
    FROM "Review" r
    JOIN "Booking" b ON b."id" = r."bookingId"
    WHERE b."guideId" IN (${Prisma.join(guideIds)})
    GROUP BY b."guideId"
  `);

  return new Map(
    rows.map((row) => [
      row.guideId,
      { averageRating: roundRating(row.avg), totalReviews: row.count },
    ])
  );
}

/** Only approved, active guides are visible to the public. */
const publicGuideWhere: Prisma.UserWhereInput = {
  role: "GUIDE",
  isApproved: true,
  isBanned: false,
};

const activeListingWhere: Prisma.ListingWhereInput = {
  status: "ACTIVE",
  deletedAt: null,
};

export class GuideService {
  /**
   * Dashboard numbers for one guide.
   * Previously this loaded every booking (with payment and review) into memory
   * and counted in JavaScript; now the database does the counting.
   */
  async getGuideAnalytics(guideId: string): Promise<IGuideAnalytics> {
    const now = new Date();
    const sixMonthsStart = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    const [byStatus, upcomingBookings, revenue, ratings, monthlyRows] =
      await Promise.all([
        prisma.booking.groupBy({
          by: ["status"],
          where: { guideId },
          _count: { _all: true },
        }),
        prisma.booking.count({
          where: { guideId, status: { in: ["ACCEPTED", "PAID"] }, date: { gte: now } },
        }),
        prisma.payment.aggregate({
          where: { status: "SUCCEEDED", booking: { guideId } },
          _sum: { amountCents: true },
        }),
        getRatingsByGuide([guideId]),
        prisma.$queryRaw<{ month: Date; revenue: number; bookings: number }[]>(
          Prisma.sql`
            SELECT date_trunc('month', b."date") AS "month",
                   (SUM(p."amountCents") / 100.0)::float AS "revenue",
                   COUNT(*)::int AS "bookings"
            FROM "Booking" b
            JOIN "Payment" p ON p."bookingId" = b."id"
            WHERE b."guideId" = ${guideId}
              AND p."status" = 'SUCCEEDED'
              AND b."date" >= ${sixMonthsStart}
              AND b."date" < ${nextMonthStart}
            GROUP BY 1
          `
        ),
      ]);

    const countFor = (status: string) =>
      byStatus.find((row) => row.status === status)?._count._all ?? 0;
    const totalBookings = byStatus.reduce((sum, row) => sum + row._count._all, 0);

    // Fill in all six months, including months with no revenue.
    const monthKey = (d: Date) => `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
    const rowsByMonth = new Map(monthlyRows.map((row) => [monthKey(new Date(row.month)), row]));
    const monthlyRevenue: IGuideAnalytics["monthlyRevenue"] = [];
    for (let i = 5; i >= 0; i--) {
      const monthDate = new Date(Date.UTC(now.getFullYear(), now.getMonth() - i, 1));
      const row = rowsByMonth.get(monthKey(monthDate));
      monthlyRevenue.push({
        month: monthDate.toLocaleDateString("en-US", {
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }),
        revenue: row?.revenue ?? 0,
        bookings: row?.bookings ?? 0,
      });
    }

    const rating = ratings.get(guideId);

    return {
      totalBookings,
      totalRevenue: fromCents(revenue._sum?.amountCents ?? 0),
      averageRating: rating?.averageRating ?? 0,
      totalReviews: rating?.totalReviews ?? 0,
      upcomingBookings,
      completedBookings: countFor("COMPLETED"),
      pendingBookings: countFor("PENDING"),
      monthlyRevenue,
    };
  }

  async getGuideBadges(guideId: string): Promise<IGuideBadge[]> {
    const badges = await prisma.userBadge.findMany({
      where: { userId: guideId },
      orderBy: { earnedAt: "desc" },
    });

    return badges.map((badge) => ({
      id: badge.id,
      badgeType: badge.badgeType,
      earnedAt: badge.earnedAt,
    }));
  }

  async assignBadge(userId: string, badgeType: BadgeType): Promise<void> {
    // Idempotent: the (userId, badgeType) pair is unique.
    await prisma.userBadge.upsert({
      where: { userId_badgeType: { userId, badgeType } },
      create: { userId, badgeType },
      update: {},
    });
  }

  async checkAndAssignBadges(guideId: string): Promise<void> {
    const analytics = await this.getGuideAnalytics(guideId);

    if (analytics.totalBookings >= 50 && analytics.averageRating >= 4.5) {
      await this.assignBadge(guideId, "SUPER_GUIDE");
    }
    if (analytics.totalBookings < 10) {
      await this.assignBadge(guideId, "NEWCOMER");
    }
    if (analytics.averageRating >= 4.8 && analytics.totalReviews >= 20) {
      await this.assignBadge(guideId, "TOP_RATED");
    }
    if (analytics.totalBookings >= 100) {
      await this.assignBadge(guideId, "POPULAR");
    }
  }

  async getPublicGuideProfile(guideId: string) {
    const guide = await prisma.user.findFirst({
      where: { id: guideId, ...publicGuideWhere },
      include: {
        profile: true,
        guideProfile: true,
        listings: {
          where: activeListingWhere,
          include: {
            images: { orderBy: { order: "asc" }, take: 1 },
          },
          orderBy: { createdAt: "desc" },
          take: 10,
        },
        _count: {
          select: {
            bookingsAsGuide: true,
            listings: { where: activeListingWhere },
          },
        },
      },
    });

    if (!guide) {
      throw new AppError(httpStatus.NOT_FOUND, "Guide not found");
    }

    const rating = (await getRatingsByGuide([guide.id])).get(guide.id);

    return {
      id: guide.id,
      name: guide.name,
      profile: guide.profile,
      guideProfile: guide.guideProfile,
      listings: guide.listings.map((listing) => ({
        id: listing.id,
        title: listing.title,
        city: listing.city,
        country: listing.country,
        category: listing.category,
        tourFee: listing.tourFee,
        feeType: listing.feeType,
        duration: listing.duration,
        avgRating: listing.avgRating,
        totalReviews: listing.totalReviews,
        image: listing.images[0]?.url || null,
      })),
      stats: {
        averageRating: rating?.averageRating ?? 0,
        totalReviews: rating?.totalReviews ?? 0,
        totalBookings: guide._count.bookingsAsGuide,
        totalListings: guide._count.listings,
      },
    };
  }

  /**
   * Public guide directory.
   * Runs a fixed number of queries per page (guides + count + one ratings
   * query) instead of one extra query per guide.
   */
  async getGuides(query: Record<string, string>) {
    const queryBuilder = new QueryBuilder<Prisma.UserWhereInput>(prisma.user, query, {
      // Only these query params may be used as filters on the public endpoint.
      allowedFilters: ["id", "name"],
    })
      .filter(publicGuideWhere)
      .search(["name"])
      .sort({ createdAt: "desc" })
      .paginate()
      .includeRelations({
        profile: true,
        guideProfile: true,
        listings: {
          where: activeListingWhere,
          include: { images: { orderBy: { order: "asc" }, take: 1 } },
          take: 3,
        },
        _count: {
          select: {
            bookingsAsGuide: true,
            listings: { where: activeListingWhere },
          },
        },
      });

    type GuideRow = Prisma.UserGetPayload<{
      include: {
        profile: true;
        guideProfile: true;
        listings: { include: { images: true } };
        _count: { select: { bookingsAsGuide: true; listings: true } };
      };
    }>;

    const [users, meta] = await Promise.all([
      queryBuilder.build<GuideRow>(),
      queryBuilder.getMeta(),
    ]);

    const ratings = await getRatingsByGuide(users.map((user) => user.id));

    const guides = users.map((guide) => {
      const rating = ratings.get(guide.id);
      return {
        id: guide.id,
        name: guide.name,
        profile: guide.profile,
        guideProfile: guide.guideProfile,
        listings: guide.listings.map((listing) => ({
          id: listing.id,
          title: listing.title,
          city: listing.city,
          country: listing.country,
          image: listing.images[0]?.url || null,
        })),
        stats: {
          averageRating: rating?.averageRating ?? 0,
          totalReviews: rating?.totalReviews ?? 0,
          totalBookings: guide._count.bookingsAsGuide,
          totalListings: guide._count.listings,
        },
      };
    });

    return { guides, meta };
  }
}
