import type {
  AvailabilitySlot,
  Booking,
  GuideProfile,
  Listing,
  ListingImage,
  Message,
  Notification,
  Payment,
  Review,
  User,
  UserProfile,
} from "@prisma/client";

/**
 * Input shapes for the response mappers. Relations are optional because
 * different queries include different relations.
 */

type PersonSummary = Pick<User, "id" | "name"> & {
  profile?: UserProfile | null;
};

type UserSummary = PersonSummary & Pick<User, "email">;

export type ListingRecord = Listing & {
  images: ListingImage[];
  guide?: (UserSummary & { guideProfile?: GuideProfile | null }) | null;
  reviews?: (Review & { tourist: PersonSummary })[];
};

export type BookingRecord = Booking & {
  listing?:
    | (Pick<Listing, "id" | "title" | "city" | "country"> & {
        images: Pick<ListingImage, "url" | "order">[];
      })
    | null;
  tourist?: UserSummary | null;
  guide?: UserSummary | null;
  payment?: Payment | null;
  review?: Review | null;
};

export type MessageRecord = Message & {
  fromUser?: PersonSummary | null;
  toUser?: PersonSummary | null;
};

export type ReviewRecord = Review & {
  tourist?: PersonSummary | null;
  listing?: Pick<Listing, "id" | "title"> | null;
};

export type NotificationRecord = Notification;
export type PaymentRecord = Payment;
export type AvailabilitySlotRecord = AvailabilitySlot;
