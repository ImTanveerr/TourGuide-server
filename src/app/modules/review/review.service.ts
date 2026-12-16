import httpStatus from "http-status";
import { prisma, TxClient } from "../../config/prisma";
import { AppError } from "../../errorHelpers/AppError";
import { QueryBuilder } from "../../utils/QueryBuilder";
import { ICreateReviewPayload, IReviewResponse } from "./review.interface";
import { ReviewRecord } from "../../interfaces/prisma.types";

export const ReviewService = {
  async createReview(
    touristId: string,
    payload: ICreateReviewPayload,
  ): Promise<IReviewResponse> {
    // Get booking to verify it exists and belongs to tourist
    const booking = await prisma.booking.findUnique({
      where: { id: payload.bookingId },
      include: {
        listing: true,
        review: true,
      },
    });

    if (!booking) {
      throw new AppError(httpStatus.NOT_FOUND, "Booking not found");
    }

    // Verify booking belongs to tourist
    if (booking.touristId !== touristId) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "You can only review your own bookings",
      );
    }

    // Check if booking is completed
    if (booking.status !== "COMPLETED") {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "You can only review completed bookings",
      );
    }

    // Check if review already exists
    if (booking.review) {
      throw new AppError(
        httpStatus.CONFLICT,
        "You have already reviewed this booking",
      );
    }

    // The review and the listing's rating stats are written together.
    const review = await prisma.$transaction(async (tx) => {
      const created = await tx.review.create({
        data: {
          bookingId: payload.bookingId,
          listingId: booking.listingId,
          touristId,
          rating: payload.rating,
          title: payload.title,
          comment: payload.comment,
        },
        include: {
          tourist: {
            include: {
              profile: true,
            },
          },
          listing: {
            select: {
              id: true,
              title: true,
            },
          },
        },
      });

      await this.updateListingRatingStats(booking.listingId, tx);
      return created;
    });

    return this.mapReviewToResponse(review);
  },

  /**
   * Recent well-rated reviews with a written comment, for the homepage.
   * Public: only first names, avatars and the tour are exposed.
   */
  async getFeaturedReviews(limit = 6) {
    const reviews = await prisma.review.findMany({
      where: {
        rating: { gte: 4 },
        comment: { not: null },
        NOT: { comment: "" },
        listing: { status: "ACTIVE", deletedAt: null },
      },
      orderBy: [{ rating: "desc" }, { createdAt: "desc" }],
      take: Math.min(Math.max(limit, 1), 12),
      select: {
        id: true,
        rating: true,
        title: true,
        comment: true,
        createdAt: true,
        tourist: {
          select: {
            name: true,
            profile: { select: { avatarUrl: true, city: true, country: true } },
          },
        },
        listing: { select: { id: true, title: true, city: true, country: true } },
      },
    });

    return reviews.map((review) => ({
      id: review.id,
      rating: review.rating,
      title: review.title,
      comment: review.comment,
      createdAt: review.createdAt,
      tourist: {
        // First name only: this list is shown to everyone
        name: review.tourist.name.split(" ")[0],
        avatarUrl: review.tourist.profile?.avatarUrl ?? null,
        location:
          [review.tourist.profile?.city, review.tourist.profile?.country]
            .filter(Boolean)
            .join(", ") || null,
      },
      listing: review.listing,
    }));
  },

  async getReviewsByListing(
    listingId: string,
    query: Record<string, string>,
  ): Promise<{
    reviews: IReviewResponse[];
    meta: { page: number; limit: number; totalPage: number; total: number };
  }> {
    // Verify listing exists
    const listing = await prisma.listing.findUnique({
      where: { id: listingId },
    });

    if (!listing) {
      throw new AppError(httpStatus.NOT_FOUND, "Listing not found");
    }

    // Use QueryBuilder for consistent query handling
    const queryBuilder = new QueryBuilder(prisma.review, query)
      .filter({ listingId })
      .sort({ createdAt: "desc" })
      .paginate()
      .includeRelations({
        tourist: {
          include: {
            profile: true,
          },
        },
        listing: {
          select: {
            id: true,
            title: true,
          },
        },
      });

    const [reviews, meta] = await Promise.all([
      queryBuilder.build<ReviewRecord>(),
      queryBuilder.getMeta(),
    ]);

    return {
      reviews: reviews.map((review) => this.mapReviewToResponse(review)),
      meta,
    };
  },

  async updateListingRatingStats(
    listingId: string,
    db: TxClient = prisma,
  ): Promise<void> {
    // Calculate average rating and total reviews
    const stats = await db.review.aggregate({
      where: { listingId },
      _avg: {
        rating: true,
      },
      _count: {
        id: true,
      },
    });

    const avgRating = stats._avg.rating || 0;
    const totalReviews = stats._count.id || 0;

    // Update listing
    await db.listing.update({
      where: { id: listingId },
      data: {
        avgRating: Math.round(avgRating * 10) / 10, // Round to 1 decimal place
        totalReviews,
      },
    });
  },

  // Helper method to map Prisma review to response format
  mapReviewToResponse(review: ReviewRecord): IReviewResponse {
    return {
      id: review.id,
      bookingId: review.bookingId,
      listingId: review.listingId,
      touristId: review.touristId,
      rating: review.rating,
      title: review.title,
      comment: review.comment,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
      tourist: review.tourist
        ? {
            id: review.tourist.id,
            name: review.tourist.name,
            profile: review.tourist.profile
              ? {
                  avatarUrl: review.tourist.profile.avatarUrl,
                }
              : undefined,
          }
        : undefined,
      listing: review.listing
        ? {
            id: review.listing.id,
            title: review.listing.title,
          }
        : undefined,
    };
  },
};
