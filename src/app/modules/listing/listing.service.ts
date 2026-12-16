import { Prisma } from "@prisma/client";
import httpStatus from "http-status";
import { prisma } from "../../config/prisma";
import { AppError } from "../../errorHelpers/AppError";
import { QueryBuilder } from "../../utils/QueryBuilder";
import { UserRole } from "../auth/auth.interface";
import {
  FeeType,
  ICreateListingPayload,
  IListingResponse,
  IUpdateListingPayload,
} from "./listing.interface";
import { ListingRecord } from "../../interfaces/prisma.types";
import { fromCents, toCents } from "../../utils/money";

export const ListingService = {
  async createListing(
    guideId: string,
    payload: ICreateListingPayload
  ): Promise<IListingResponse> {
    // Verify user is a guide
    const user = await prisma.user.findUnique({
      where: { id: guideId },
    });

    if (!user) {
      throw new AppError(httpStatus.NOT_FOUND, "User not found");
    }

    if (user.role !== "GUIDE") {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "Only guides can create listings"
      );
    }

    // Create listing with images
    const listing = await prisma.listing.create({
      data: {
        guideId,
        title: payload.title,
        description: payload.description,
        itinerary: payload.itinerary,
        city: payload.city,
        country: payload.country,
        category: payload.category,
        languages: payload.languages,
        tourFeeCents: toCents(payload.tourFee),
        feeType: payload.feeType || "PER_PERSON",
        duration: payload.duration,
        meetingPoint: payload.meetingPoint,
        meetingLat: payload.meetingLat,
        meetingLng: payload.meetingLng,
        maxGroupSize: payload.maxGroupSize,
        status: payload.status || "DRAFT",
        images: {
          create: (payload.images || []).map((url, index) => ({
            url,
            order: index,
          })),
        },
      },
      include: {
        images: {
          orderBy: { order: "asc" },
        },
      },
    });

    return this.mapListingToResponse(listing);
  },

  async getListingById(
    listingId: string,
    viewer?: { userId: string; role: UserRole }
  ): Promise<IListingResponse> {
    const listing = await prisma.listing.findUnique({
      where: { id: listingId },
      include: {
        images: {
          orderBy: { order: "asc" },
        },
        guide: {
          include: {
            profile: true,
            guideProfile: true,
          },
        },
        reviews: {
          take: 10,
          orderBy: { createdAt: "desc" },
          include: {
            tourist: {
              include: {
                profile: true,
              },
            },
          },
        },
      },
    });

    if (!listing) {
      throw new AppError(httpStatus.NOT_FOUND, "Listing not found");
    }

    // Only active listings are public. Drafts, inactive and blocked listings
    // are visible to their guide and to admins only. (Previously anyone with
    // the id could open a draft or blocked listing.)
    const isPublic = listing.status === "ACTIVE" && !listing.deletedAt;
    const isOwner = viewer?.role === "GUIDE" && viewer.userId === listing.guideId;
    const isAdmin = viewer?.role === "ADMIN";
    if (!isPublic && !isOwner && !isAdmin) {
      throw new AppError(httpStatus.NOT_FOUND, "Listing not found");
    }

    return this.mapListingToResponse(listing);
  },

  async getListings(
    query: Record<string, string>,
    viewer?: { userId: string; role: UserRole }
  ): Promise<{
    listings: IListingResponse[];
    meta: { page: number; limit: number; totalPage: number; total: number };
  }> {
    const defaultFilters: Prisma.ListingWhereInput = {
      deletedAt: null, // Only non-deleted listings
    };

    // Anonymous visitors and other users only ever see ACTIVE listings.
    // A guide viewing their own listings, or an admin, may filter by any status.
    const canSeeAllStatuses =
      viewer?.role === "ADMIN" ||
      (viewer?.role === "GUIDE" && query.guideId === viewer.userId);

    if (!canSeeAllStatuses) {
      defaultFilters.status = "ACTIVE";
    } else if (query.status) {
      defaultFilters.status = query.status as Prisma.ListingWhereInput["status"];
    }

    const queryBuilder = new QueryBuilder<Prisma.ListingWhereInput>(prisma.listing, query, {
      allowedFilters: [
        "guideId",
        "city",
        "country",
        "category",
        "language",
        "minPrice",
        "maxPrice",
        "status",
      ],
    })
      .filter(defaultFilters)
      .search(["title", "description", "city"])
      .sort({ createdAt: "desc" })
      .paginate()
      .includeRelations({
        images: {
          orderBy: { order: "asc" },
        },
      });

    // Get listings and metadata
    const [listings, meta] = await Promise.all([
      queryBuilder.build<ListingRecord>(),
      queryBuilder.getMeta(),
    ]);

    return {
      listings: listings.map((listing) => this.mapListingToResponse(listing)),
      meta,
    };
  },

  async updateListing(
    listingId: string,
    userId: string,
    userRole: string,
    payload: IUpdateListingPayload
  ): Promise<IListingResponse> {
    const listing = await prisma.listing.findUnique({
      where: { id: listingId },
      include: { images: true },
    });

    if (!listing) {
      throw new AppError(httpStatus.NOT_FOUND, "Listing not found");
    }

    // Check permissions: guide can only update their own listings, admin can update any
    if (userRole !== "ADMIN" && listing.guideId !== userId) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "You can only update your own listings"
      );
    }

    // If images are provided, replace all existing images
    if (payload.images !== undefined) {
      // Delete existing images
      await prisma.listingImage.deleteMany({
        where: { listingId },
      });
    }

    // Update listing
    const updated = await prisma.listing.update({
      where: { id: listingId },
      data: {
        title: payload.title,
        description: payload.description,
        itinerary: payload.itinerary,
        city: payload.city,
        country: payload.country,
        category: payload.category,
        languages: payload.languages,
        tourFeeCents: payload.tourFee === undefined ? undefined : toCents(payload.tourFee),
        feeType: payload.feeType,
        duration: payload.duration,
        meetingPoint: payload.meetingPoint,
        meetingLat: payload.meetingLat,
        meetingLng: payload.meetingLng,
        maxGroupSize: payload.maxGroupSize,
        status: payload.status,
        ...(payload.images && {
          images: {
            create: payload.images.map((url, index) => ({
              url,
              order: index,
            })),
          },
        }),
      },
      include: {
        images: {
          orderBy: { order: "asc" },
        },
      },
    });

    return this.mapListingToResponse(updated);
  },

  async deleteListing(
    listingId: string,
    userId: string,
    userRole: string
  ): Promise<void> {
    const listing = await prisma.listing.findUnique({
      where: { id: listingId },
    });

    if (!listing) {
      throw new AppError(httpStatus.NOT_FOUND, "Listing not found");
    }

    // Check permissions: guide can only delete their own listings, admin can delete any
    if (userRole !== "ADMIN" && listing.guideId !== userId) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "You can only delete your own listings"
      );
    }

    // Soft delete
    await prisma.listing.update({
      where: { id: listingId },
      data: { deletedAt: new Date() },
    });
  },

  // Helper method to map Prisma listing to response format
  mapListingToResponse(listing: ListingRecord): IListingResponse {
    return {
      id: listing.id,
      guideId: listing.guideId,
      title: listing.title,
      description: listing.description,
      itinerary: listing.itinerary,
      city: listing.city,
      country: listing.country,
      category: listing.category,
      languages: listing.languages,
      tourFee: fromCents(listing.tourFeeCents),
      feeType: listing.feeType as FeeType,
      duration: listing.duration,
      meetingPoint: listing.meetingPoint,
      meetingLat: listing.meetingLat,
      meetingLng: listing.meetingLng,
      maxGroupSize: listing.maxGroupSize,
      status: listing.status,
      avgRating: listing.avgRating,
      totalReviews: listing.totalReviews,
      images: listing.images.map((img) => ({
        id: img.id,
        listingId: img.listingId,
        url: img.url,
        order: img.order,
        createdAt: img.createdAt,
      })),
      createdAt: listing.createdAt,
      updatedAt: listing.updatedAt,
      guide: listing.guide
        ? {
            id: listing.guide.id,
            name: listing.guide.name,
            profile: listing.guide.profile
              ? {
                  avatarUrl: listing.guide.profile.avatarUrl,
                  bio: listing.guide.profile.bio,
                  languages: listing.guide.profile.languages,
                  city: listing.guide.profile.city,
                  country: listing.guide.profile.country,
                }
              : undefined,
            guideProfile: listing.guide.guideProfile
              ? {
                  expertise: listing.guide.guideProfile.expertise,
                  dailyRate:
                    listing.guide.guideProfile.dailyRateCents === null
                      ? null
                      : fromCents(listing.guide.guideProfile.dailyRateCents),
                  experienceYears: listing.guide.guideProfile.experienceYears,
                  verificationStatus:
                    listing.guide.guideProfile.verificationStatus,
                }
              : undefined,
          }
        : undefined,
      reviews: listing.reviews
        ? listing.reviews.map((review) => ({
            id: review.id,
            rating: review.rating,
            title: review.title,
            comment: review.comment,
            createdAt: review.createdAt,
            tourist: {
              id: review.tourist.id,
              name: review.tourist.name,
              profile: review.tourist.profile
                ? {
                    avatarUrl: review.tourist.profile.avatarUrl,
                  }
                : undefined,
            },
          }))
        : undefined,
    };
  },
};
