// Starting data for a fresh database. The manager changes all of it later from /admin.
// FROM CONTRACT = taken from the current subscription contract (PRD section 5).
// DEFAULT       = a starting value only. The manager owns it and changes it from /admin; nothing to decide here.

export const plans = [
  // FROM CONTRACT
  { name: "يومي", kind: "daily", price: 50, durationDays: 1, internetMbps: 12, maxDevices: null,
    printPagesQuota: 0, roomMinutesQuota: 0, includesLocker: false },
  { name: "Pro", kind: "monthly", price: 500, durationDays: 30, internetMbps: 8, maxDevices: 2,
    printPagesQuota: 15, roomMinutesQuota: 0, includesLocker: false },
  { name: "Advanced", kind: "monthly", price: 750, durationDays: 30, internetMbps: 16, maxDevices: 3,
    printPagesQuota: 45, roomMinutesQuota: 5 * 60, includesLocker: true },
  { name: "Ultimate", kind: "monthly", price: 900, durationDays: 30, internetMbps: 24, maxDevices: null,
    printPagesQuota: 80, roomMinutesQuota: 20 * 60, includesLocker: true },
] as const;

// DEFAULT: about 40 seats and desks (client brief); the manager adds, splits and renames them.
export const seatCount = 30;
export const deskCount = 10;

// DEFAULT: the two meeting rooms; the manager sets capacity, rules and hourly price per room.
export const rooms = [
  { name: "قاعة الاجتماعات 1", capacity: 12, slotMinutes: 60, minMinutes: 60, maxMinutes: 240, dailyCapMinutes: 240, hourlyPrice: 50 },
  { name: "قاعة الاجتماعات 2", capacity: 8, slotMinutes: 30, minMinutes: 30, maxMinutes: 180, dailyCapMinutes: 180, hourlyPrice: 35 },
];

// DEFAULT: lockers; the manager adds or removes them.
export const lockerCount = 10;

// DEFAULT: the manager sets these values.
export const settings = {
  releaseAfterMin: 30,
  restoreWindowMin: 60,
  payHoldMin: 15,
  extraPagePrice: 0.5,
  extraRoomHourPrice: 50,
  suspensionDays: 7, // decided: 7-day suspension on the second sharing strike
  releaseSeats: false, // decided: the no-show release frees rooms only, unless the manager turns this on
  passUnlockMin: 5, // the pass QR keeps rotating 5 minutes after one fingerprint or face unlock
  checkinEarlyMin: 0, // room bookers and guests check in from the start time
  offlineMaxAgeMin: null, // offline check-ins sync on the same day only
  strikeExpiryDays: null, // sharing strikes never expire
  subPayHoldMin: 15, // time to pay for a subscription bought but not paid
};

// DEFAULT: opening hours, set by the manager. 0 = Sunday … 6 = Saturday.
export const openingHours = [0, 1, 2, 3, 4, 5, 6].map((weekday) =>
  weekday === 5
    ? { weekday, opensAt: null, closesAt: null, closed: true }
    : { weekday, opensAt: "09:00", closesAt: "21:00", closed: false },
);

// DEFAULT: refund tiers; the manager sets the hours and percentages.
export const refundTiers = [
  { bookingKind: "seat", minHoursBefore: 24, refundPercent: 100 },
  { bookingKind: "seat", minHoursBefore: 0, refundPercent: 0 },
  { bookingKind: "room", minHoursBefore: 48, refundPercent: 100 },
  { bookingKind: "room", minHoursBefore: 24, refundPercent: 50 },
  { bookingKind: "room", minHoursBefore: 0, refundPercent: 0 },
] as const;

// DEFAULT: the manager publishes the contract text as a new version from /admin.
export const contractV1 = "[نص عقد الاشتراك الحالي]";

// DEFAULT: the real tag UID is written when the tag is provisioned at the desk.
export const receptionTagUid = "TAG-NOT-PROVISIONED-1";

// DEV ONLY: staff accounts for local testing. Password from SEED_STAFF_PASSWORD in .env.
export const staff = [
  { id: "seed-manager", name: "مدير المساحة", email: "manager@360space.ly", role: "manager" },
  { id: "seed-reception-1", name: "موظف الاستقبال 1", email: "reception1@360space.ly", role: "reception" },
  { id: "seed-reception-2", name: "موظف الاستقبال 2", email: "reception2@360space.ly", role: "reception" },
] as const;
