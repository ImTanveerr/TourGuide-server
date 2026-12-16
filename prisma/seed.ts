/**
 * Demo data for local development and the live demo.
 *
 *   pnpm seed          (or: npx prisma db seed)
 *
 * Every demo account uses an @tourguide.demo email and the password below.
 * Re-running is safe: it deletes only @tourguide.demo users (their listings,
 * bookings, reviews, etc. cascade) and recreates them. Real users are never
 * touched.
 */
import bcrypt from "bcryptjs";
import {
  BadgeType,
  BookingStatus,
  ListingCategory,
  ListingStatus,
  NotificationType,
} from "@prisma/client";

import { prisma } from "../src/app/config/prisma";

export const DEMO_PASSWORD = "Demo@1234";
const DEMO_DOMAIN = "@tourguide.demo";
const PLATFORM_FEE = 0.1;

const img = (id: string, w = 1200) =>
  `https://images.unsplash.com/photo-${id}?w=${w}&q=80&auto=format&fit=crop`;

const DAY = 24 * 60 * 60 * 1000;
/** A date `days` from now at 09:00 UTC (negative = in the past). */
const daysFromNow = (days: number, hourUtc = 9) => {
  const d = new Date(Date.now() + days * DAY);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d;
};

type DemoUser = {
  key: string;
  name: string;
  email: string;
  role: "ADMIN" | "GUIDE" | "TOURIST";
  isApproved?: boolean;
  avatar?: string;
  bio?: string;
  city?: string;
  country?: string;
  languages?: string[];
  guide?: { expertise: string[]; dailyRate: number; experienceYears: number };
};

const users: DemoUser[] = [
  {
    key: "admin",
    name: "Avery Admin",
    email: `admin${DEMO_DOMAIN}`,
    role: "ADMIN",
    bio: "Platform administrator.",
  },
  {
    key: "sofia",
    name: "Sofia Almeida",
    email: `guide.sofia${DEMO_DOMAIN}`,
    role: "GUIDE",
    avatar: img("1494790108377-be9c29b29330", 400),
    bio: "Born in Alfama, I've been showing visitors the hidden miradouros, tascas and tram routes of Lisbon and Porto for eight years.",
    city: "Lisbon",
    country: "Portugal",
    languages: ["Portuguese", "English", "Spanish"],
    guide: { expertise: ["History", "Food & Wine", "Photography"], dailyRate: 180, experienceYears: 8 },
  },
  {
    key: "kenji",
    name: "Kenji Watanabe",
    email: `guide.kenji${DEMO_DOMAIN}`,
    role: "GUIDE",
    avatar: img("1507003211169-0a1dd7228f2d", 400),
    bio: "Licensed guide splitting my time between Kyoto's temples and Tokyo's back streets. Early mornings and late nights are when these cities shine.",
    city: "Kyoto",
    country: "Japan",
    languages: ["Japanese", "English"],
    guide: { expertise: ["Temples", "Nightlife", "Architecture"], dailyRate: 260, experienceYears: 11 },
  },
  {
    key: "youssef",
    name: "Youssef Benali",
    email: `guide.youssef${DEMO_DOMAIN}`,
    role: "GUIDE",
    avatar: img("1500648767791-00dcc994a43e", 400),
    bio: "Marrakech local and Atlas mountain trekker. I'll take you from the busiest souk to the quietest Berber village.",
    city: "Marrakech",
    country: "Morocco",
    languages: ["Arabic", "French", "English"],
    guide: { expertise: ["Culture", "Trekking", "Street Food"], dailyRate: 140, experienceYears: 5 },
  },
  {
    // Shows the admin approval flow: verified email, waiting for approval.
    key: "pending",
    name: "Lucas Moreau",
    email: `guide.pending${DEMO_DOMAIN}`,
    role: "GUIDE",
    isApproved: false,
    bio: "Paris art historian applying to guide museum tours.",
    city: "Paris",
    country: "France",
    languages: ["French", "English"],
    guide: { expertise: ["Art", "Museums"], dailyRate: 200, experienceYears: 3 },
  },
  {
    key: "maya",
    name: "Maya Chen",
    email: `tourist.maya${DEMO_DOMAIN}`,
    role: "TOURIST",
    avatar: img("1438761681033-6461ffad8d80", 400),
    bio: "Slow traveller, food lover, always looking for the local spots.",
    city: "Vancouver",
    country: "Canada",
    languages: ["English", "Mandarin"],
  },
  {
    key: "alex",
    name: "Alex Johnson",
    email: `tourist.alex${DEMO_DOMAIN}`,
    role: "TOURIST",
    city: "Austin",
    country: "USA",
    languages: ["English"],
  },
  {
    key: "liam",
    name: "Liam O'Brien",
    email: `tourist.liam${DEMO_DOMAIN}`,
    role: "TOURIST",
    city: "Dublin",
    country: "Ireland",
    languages: ["English", "Irish"],
  },
];

type DemoListing = {
  key: string;
  guide: string;
  title: string;
  description: string;
  itinerary: string;
  city: string;
  country: string;
  category: ListingCategory;
  languages: string[];
  tourFee: number;
  feeType: "PER_PERSON" | "PER_GROUP";
  duration: number;
  maxGroupSize: number;
  meetingPoint: string;
  meetingLat: number;
  meetingLng: number;
  images: string[];
  status?: ListingStatus;
};

const listings: DemoListing[] = [
  {
    key: "lisbon-tram",
    guide: "sofia",
    title: "Lisbon Hills & Tram 28 Walking Tour",
    description:
      "Ride the iconic yellow Tram 28 up to Graça, then walk down through Alfama's maze of alleys, viewpoints and fado houses. Includes a pastel de nata stop.",
    itinerary: "Praça Martim Moniz → Tram 28 to Graça → Miradouro da Senhora do Monte → Alfama alleys → Sé Cathedral → pastel de nata tasting",
    city: "Lisbon",
    country: "Portugal",
    category: "CULTURE",
    languages: ["English", "Portuguese", "Spanish"],
    tourFee: 35,
    feeType: "PER_PERSON",
    duration: 3,
    maxGroupSize: 10,
    meetingPoint: "Praça Martim Moniz, by the Tram 28 stop",
    meetingLat: 38.7163,
    meetingLng: -9.1366,
    images: ["1585208798174-6cedd86e019a"],
  },
  {
    key: "porto-wine",
    guide: "sofia",
    title: "Porto Riverside & Port Wine Cellars",
    description:
      "Stroll the Ribeira waterfront, cross the Dom Luís I bridge and taste three styles of port in a family-run cellar in Vila Nova de Gaia.",
    itinerary: "Ribeira square → Dom Luís I bridge → Gaia cellars tasting → sunset at Jardim do Morro",
    city: "Porto",
    country: "Portugal",
    category: "FOOD",
    languages: ["English", "Portuguese"],
    tourFee: 55,
    feeType: "PER_PERSON",
    duration: 4,
    maxGroupSize: 8,
    meetingPoint: "Praça da Ribeira fountain",
    meetingLat: 41.1407,
    meetingLng: -8.6131,
    images: ["1555881400-74d7acaacd8b"],
  },
  {
    key: "lisbon-photo",
    guide: "sofia",
    title: "Lisbon Street Photography Walk",
    description:
      "Golden-hour photo walk through Bairro Alto and Chiado with composition tips for phone and camera. All levels welcome.",
    itinerary: "Chiado → Bairro Alto → São Pedro de Alcântara viewpoint → Bica funicular",
    city: "Lisbon",
    country: "Portugal",
    category: "PHOTOGRAPHY",
    languages: ["English"],
    tourFee: 40,
    feeType: "PER_PERSON",
    duration: 3,
    maxGroupSize: 6,
    meetingPoint: "Largo do Chiado, by the Fernando Pessoa statue",
    meetingLat: 38.7107,
    meetingLng: -9.1419,
    images: ["1452587925148-ce544e77e70d"],
  },
  {
    key: "kyoto-temples",
    guide: "kenji",
    title: "Kyoto Temples at Dawn: Higashiyama Walk",
    description:
      "Beat the crowds with a sunrise walk past Yasaka Pagoda, Sannenzaka and Kiyomizu-dera, finishing with matcha in a quiet tea house.",
    itinerary: "Yasaka Pagoda → Ninenzaka & Sannenzaka → Kiyomizu-dera → matcha tea house",
    city: "Kyoto",
    country: "Japan",
    category: "HISTORY",
    languages: ["English", "Japanese"],
    tourFee: 60,
    feeType: "PER_PERSON",
    duration: 4,
    maxGroupSize: 8,
    meetingPoint: "Yasaka Shrine main gate",
    meetingLat: 35.0037,
    meetingLng: 135.7786,
    images: ["1493976040374-85c8e12f0c0e", "1545569341-9eb8b30979d9"],
  },
  {
    key: "tokyo-night",
    guide: "kenji",
    title: "Tokyo After Dark: Izakaya & Neon Alleys",
    description:
      "Explore Shinjuku's lantern-lit alleys, share small plates in two local izakayas and end with a view over the neon city.",
    itinerary: "Omoide Yokocho → Golden Gai → izakaya hopping → observation deck",
    city: "Tokyo",
    country: "Japan",
    category: "NIGHTLIFE",
    languages: ["English", "Japanese"],
    tourFee: 75,
    feeType: "PER_PERSON",
    duration: 3,
    maxGroupSize: 6,
    meetingPoint: "Shinjuku Station, east exit",
    meetingLat: 35.6909,
    meetingLng: 139.7003,
    images: ["1528360983277-13d401cdc186", "1540959733332-eab4deabeeaf"],
  },
  {
    key: "tokyo-architecture",
    guide: "kenji",
    title: "Tokyo Skyline & Architecture Tour",
    description:
      "A private tour of Tokyo's modern landmarks, from Tokyo Tower to Omotesando's designer buildings. Price is for the whole group.",
    itinerary: "Tokyo Tower → Roppongi Hills → Omotesando architecture walk → Shibuya crossing",
    city: "Tokyo",
    country: "Japan",
    category: "ARCHITECTURE",
    languages: ["English", "Japanese"],
    tourFee: 220,
    feeType: "PER_GROUP",
    duration: 5,
    maxGroupSize: 5,
    meetingPoint: "Tokyo Tower main entrance",
    meetingLat: 35.6586,
    meetingLng: 139.7454,
    images: ["1513407030348-c983a97b98d8", "1519501025264-65ba15a82390"],
  },
  {
    key: "marrakech-medina",
    guide: "youssef",
    title: "Marrakech Medina & Souks Discovery",
    description:
      "Find your way through the souks with a local: spice merchants, leather tanneries, hidden riads and the Koutoubia at sunset.",
    itinerary: "Koutoubia Mosque → Jemaa el-Fnaa → spice and leather souks → hidden riad mint tea",
    city: "Marrakech",
    country: "Morocco",
    category: "CULTURE",
    languages: ["English", "French", "Arabic"],
    tourFee: 30,
    feeType: "PER_PERSON",
    duration: 3,
    maxGroupSize: 12,
    meetingPoint: "In front of the Koutoubia Mosque",
    meetingLat: 31.6237,
    meetingLng: -7.9937,
    images: ["1597212618440-806262de4f6b"],
  },
  {
    key: "atlas-trek",
    guide: "youssef",
    title: "Atlas Mountains & Berber Villages Day Trip",
    description:
      "Drive into the High Atlas, hike between Berber villages and share a home-cooked tagine lunch with a local family.",
    itinerary: "Pickup in Marrakech → Ourika valley → 3-hour village hike → tagine lunch → return",
    city: "Marrakech",
    country: "Morocco",
    category: "ADVENTURE",
    languages: ["English", "French"],
    tourFee: 85,
    feeType: "PER_PERSON",
    duration: 9,
    maxGroupSize: 8,
    meetingPoint: "Hotel pickup in Marrakech",
    meetingLat: 31.6295,
    meetingLng: -7.9811,
    images: ["1489749798305-4fea3ae63d43", "1464822759023-fed622ff2c3b"],
  },
  {
    key: "marrakech-food",
    guide: "youssef",
    title: "Moroccan Street Food Evening",
    description:
      "Taste your way through Jemaa el-Fnaa's night market: msemen, harira, grilled skewers and local honey sweets.",
    itinerary: "Jemaa el-Fnaa food stalls → Mellah spice market → honey pastry shop",
    city: "Marrakech",
    country: "Morocco",
    category: "FOOD",
    languages: ["English", "French"],
    tourFee: 40,
    feeType: "PER_PERSON",
    duration: 3,
    maxGroupSize: 10,
    meetingPoint: "Café de France terrace, Jemaa el-Fnaa",
    meetingLat: 31.6258,
    meetingLng: -7.9891,
    images: ["1504674900247-0877df9cc836", "1558642452-9d2a7deb7f62"],
  },
  {
    // A draft: visible to Youssef in his dashboard, hidden from the public.
    key: "sahara-draft",
    guide: "youssef",
    title: "Sahara Overnight Camp (coming soon)",
    description: "Two days in the Merzouga dunes with a night in a desert camp. Still being planned.",
    itinerary: "Day 1: drive to Merzouga, camel trek, camp. Day 2: sunrise, return.",
    city: "Merzouga",
    country: "Morocco",
    category: "NATURE",
    languages: ["English", "French"],
    tourFee: 190,
    feeType: "PER_PERSON",
    duration: 30,
    maxGroupSize: 8,
    meetingPoint: "Marrakech, hotel pickup",
    meetingLat: 31.0802,
    meetingLng: -4.0133,
    images: ["1464822759023-fed622ff2c3b"],
    status: "DRAFT",
  },
];

type DemoBooking = {
  tourist: string;
  listing: string;
  days: number;
  groupSize: number;
  status: BookingStatus;
  review?: { rating: number; title: string; comment: string };
  note?: string;
  cancelReason?: string;
};

const bookings: DemoBooking[] = [
  // Maya
  { tourist: "maya", listing: "lisbon-tram", days: -30, groupSize: 2, status: "COMPLETED", review: { rating: 5, title: "The best way to see Lisbon", comment: "Sofia knew every shortcut and viewpoint. The pastel de nata stop was perfect." } },
  { tourist: "maya", listing: "kyoto-temples", days: -60, groupSize: 1, status: "COMPLETED", review: { rating: 5, title: "Worth the early alarm", comment: "We had Sannenzaka almost to ourselves. Kenji's stories brought every temple to life." } },
  { tourist: "maya", listing: "marrakech-medina", days: 10, groupSize: 2, status: "PAID", note: "We'd love to see a traditional riad if possible." },
  // Alex
  { tourist: "alex", listing: "tokyo-night", days: -20, groupSize: 2, status: "COMPLETED", review: { rating: 4, title: "Great food, great vibe", comment: "Fantastic izakayas. It got a bit crowded in Golden Gai but Kenji handled it well." } },
  { tourist: "alex", listing: "atlas-trek", days: -45, groupSize: 3, status: "COMPLETED", review: { rating: 5, title: "Highlight of our trip", comment: "Beautiful hike and the tagine lunch with Youssef's friends was unforgettable." } },
  { tourist: "alex", listing: "porto-wine", days: 5, groupSize: 2, status: "ACCEPTED", note: "Celebrating our anniversary!" },
  { tourist: "alex", listing: "tokyo-architecture", days: 14, groupSize: 4, status: "PENDING" },
  // Liam
  { tourist: "liam", listing: "marrakech-medina", days: -15, groupSize: 1, status: "COMPLETED", review: { rating: 4, title: "Fascinating souks", comment: "Would have been lost without Youssef. Great value." } },
  { tourist: "liam", listing: "marrakech-food", days: 3, groupSize: 2, status: "PENDING", note: "One of us is vegetarian." },
  { tourist: "liam", listing: "lisbon-photo", days: -10, groupSize: 1, status: "CANCELLED", cancelReason: "Flight was rescheduled." },
];

async function main() {
  console.log("Seeding demo data...");

  // 1. Remove previous demo data (cascades to everything they own).
  const deleted = await prisma.user.deleteMany({ where: { email: { endsWith: DEMO_DOMAIN } } });
  await prisma.emailOtp.deleteMany({ where: { email: { endsWith: DEMO_DOMAIN } } });
  console.log(`  removed ${deleted.count} previous demo users`);

  // 2. Users
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const userIds = new Map<string, string>();

  for (const u of users) {
    const created = await prisma.user.create({
      data: {
        name: u.name,
        email: u.email,
        password: passwordHash,
        role: u.role,
        isApproved: u.isApproved ?? true,
        isEmailVerified: true,
        profile: {
          create: {
            bio: u.bio,
            avatarUrl: u.avatar,
            city: u.city,
            country: u.country,
            languages: u.languages ?? [],
          },
        },
        ...(u.guide
          ? {
              guideProfile: {
                create: {
                  expertise: u.guide.expertise,
                  experienceYears: u.guide.experienceYears,
                  dailyRateCents: u.guide.dailyRate * 100,
                  verificationStatus: u.isApproved === false ? "PENDING" : "VERIFIED",
                },
              },
            }
          : {}),
      },
    });
    userIds.set(u.key, created.id);
  }
  const userId = (key: string) => userIds.get(key)!;

  // 3. Listings with images
  const listingInfo = new Map<string, { id: string; guideId: string; fee: number; feeType: string }>();
  for (const l of listings) {
    const created = await prisma.listing.create({
      data: {
        guideId: userId(l.guide),
        title: l.title,
        description: l.description,
        itinerary: l.itinerary,
        city: l.city,
        country: l.country,
        category: l.category,
        languages: l.languages,
        tourFeeCents: l.tourFee * 100,
        feeType: l.feeType,
        duration: l.duration,
        maxGroupSize: l.maxGroupSize,
        meetingPoint: l.meetingPoint,
        meetingLat: l.meetingLat,
        meetingLng: l.meetingLng,
        status: l.status ?? "ACTIVE",
        images: { create: l.images.map((id, order) => ({ url: img(id), order })) },
      },
    });
    listingInfo.set(l.key, { id: created.id, guideId: created.guideId, fee: l.tourFee, feeType: l.feeType });
  }

  // 4. Bookings, payments, reviews
  const bookingIds = new Map<string, string>();
  for (const b of bookings) {
    const listing = listingInfo.get(b.listing)!;
    // Money is stored in whole cents
    const baseCents = (listing.feeType === "PER_PERSON" ? listing.fee * b.groupSize : listing.fee) * 100;
    const platformFeeCents = Math.round(baseCents * PLATFORM_FEE);
    const totalPriceCents = baseCents + platformFeeCents;
    const date = daysFromNow(b.days);
    const paid = b.status === "PAID" || b.status === "COMPLETED";

    const booking = await prisma.booking.create({
      data: {
        listingId: listing.id,
        touristId: userId(b.tourist),
        guideId: listing.guideId,
        date,
        groupSize: b.groupSize,
        totalPriceCents,
        platformFeeCents,
        note: b.note,
        status: b.status,
        createdAt: new Date(date.getTime() - 14 * DAY),
        ...(b.status === "CANCELLED"
          ? { cancelledAt: new Date(date.getTime() - 3 * DAY), cancelReason: b.cancelReason }
          : {}),
        ...(paid
          ? {
              payment: {
                create: {
                  amountCents: totalPriceCents,
                  currency: "USD",
                  status: "SUCCEEDED",
                  paidAt: new Date(date.getTime() - 7 * DAY),
                  stripePaymentId: `pi_demo_${b.tourist}_${b.listing}`,
                },
              },
            }
          : {}),
        ...(b.review
          ? {
              review: {
                create: {
                  listingId: listing.id,
                  touristId: userId(b.tourist),
                  rating: b.review.rating,
                  title: b.review.title,
                  comment: b.review.comment,
                  createdAt: new Date(date.getTime() + 2 * DAY),
                },
              },
            }
          : {}),
      },
    });
    bookingIds.set(`${b.tourist}:${b.listing}`, booking.id);
  }

  // 5. Listing rating stats
  for (const { id } of listingInfo.values()) {
    const stats = await prisma.review.aggregate({
      where: { listingId: id },
      _avg: { rating: true },
      _count: { _all: true },
    });
    await prisma.listing.update({
      where: { id },
      data: {
        avgRating: Math.round((stats._avg.rating ?? 0) * 10) / 10,
        totalReviews: stats._count._all,
      },
    });
  }

  // 6. A conversation on Alex's upcoming Porto booking
  const portoBooking = bookingIds.get("alex:porto-wine")!;
  const messages = [
    { from: "alex", to: "sofia", body: "Hi Sofia! Is the tour OK for someone who doesn't drink much?", hoursAgo: 30 },
    { from: "sofia", to: "alex", body: "Of course! The cellar has a lovely non-alcoholic grape juice tasting too.", hoursAgo: 28 },
    { from: "alex", to: "sofia", body: "Perfect, see you at the fountain. 🙂", hoursAgo: 27 },
  ];
  for (const m of messages) {
    await prisma.message.create({
      data: {
        bookingId: portoBooking,
        fromUserId: userId(m.from),
        toUserId: userId(m.to),
        body: m.body,
        createdAt: new Date(Date.now() - m.hoursAgo * 3_600_000),
        readAt: m.to === "sofia" ? new Date() : null,
      },
    });
  }

  // 7. Weekly availability for each approved guide (Mon–Fri, 09:00–18:00)
  for (const guide of ["sofia", "kenji", "youssef"]) {
    for (let day = 1; day <= 5; day++) {
      await prisma.availabilitySlot.create({
        data: {
          guideId: userId(guide),
          date: daysFromNow(0, 0),
          dayOfWeek: day,
          startTime: "09:00",
          endTime: "18:00",
          isRecurring: true,
        },
      });
    }
  }

  // 8. Wishlists, badges, notifications
  const wish = (user: string, listing: string) =>
    prisma.wishlist.create({ data: { userId: userId(user), listingId: listingInfo.get(listing)!.id } });
  await Promise.all([wish("maya", "tokyo-night"), wish("maya", "atlas-trek"), wish("alex", "kyoto-temples")]);

  const badge = (user: string, badgeType: BadgeType) =>
    prisma.userBadge.create({ data: { userId: userId(user), badgeType } });
  await Promise.all([
    badge("sofia", "VERIFIED"),
    badge("sofia", "TOP_RATED"),
    badge("kenji", "VERIFIED"),
    badge("youssef", "NEWCOMER"),
  ]);

  const notify = (user: string, type: NotificationType, title: string, message: string, hoursAgo: number) =>
    prisma.notification.create({
      data: {
        userId: userId(user),
        type,
        title,
        message,
        createdAt: new Date(Date.now() - hoursAgo * 3_600_000),
      },
    });
  await Promise.all([
    notify("kenji", "BOOKING_REQUESTED", "New Booking Request", 'Alex Johnson requested "Tokyo Skyline & Architecture Tour".', 5),
    notify("youssef", "BOOKING_REQUESTED", "New Booking Request", 'Liam O\'Brien requested "Moroccan Street Food Evening".', 3),
    notify("alex", "BOOKING_ACCEPTED", "Booking Accepted!", 'Your booking for "Porto Riverside & Port Wine Cellars" was accepted. You can now pay.', 26),
    notify("maya", "PAYMENT_RECEIVED", "Payment Successful!", 'Your tour "Marrakech Medina & Souks Discovery" is booked!', 48),
    notify("youssef", "PAYMENT_RECEIVED", "Payment Received", 'Payment received for "Marrakech Medina & Souks Discovery".', 48),
  ]);

  console.log(`  created ${users.length} users, ${listings.length} listings, ${bookings.length} bookings`);
  console.log("\nDemo accounts (password for all: " + DEMO_PASSWORD + "):");
  for (const u of users) {
    const note = u.isApproved === false ? " (awaiting approval; cannot log in)" : "";
    console.log(`  ${u.role.padEnd(7)} ${u.email}${note}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
