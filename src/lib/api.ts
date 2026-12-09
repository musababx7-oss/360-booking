// Calls /api/v1 on the same origin with the session cookie, and turns error bodies into ApiError with a message
// in the page language (Arabic or English).
import { currentLang } from "@/lib/i18n";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

/** Arabic text for the error codes a user can meet. Unknown codes fall back to a general sentence. */
const AR: Record<string, string> = {
  unauthenticated: "سجّل الدخول أولًا.",
  forbidden: "ليست لديك صلاحية لهذا.",
  suspended: "هذا الحساب موقوف حاليًا.",
  not_verified: "أكّد بريدك الإلكتروني ورقم هاتفك قبل الحجز.",
  not_found: "لم نجد ما تبحث عنه.",
  validation_error: "راجع البيانات المدخلة.",
  past: "هذا الوقت قد مضى.",
  closed: "المساحة مغلقة في هذا اليوم.",
  full: "لا يوجد مقعد متاح في هذا اليوم.",
  already_booked: "لديك مقعد محجوز في هذا اليوم.",
  conflict: "هذا الوقت محجوز، اختر وقتًا آخر.",
  capacity: "عدد الحضور أكبر من سعة القاعة.",
  daily_cap: "تجاوزت الحد اليومي لهذه القاعة.",
  slot: "اختر وقتًا يبدأ وينتهي على الفترات المتاحة.",
  length: "مدة الحجز خارج الحد المسموح.",
  outside_hours: "الحجز يجب أن يكون داخل أوقات الدوام.",
  insufficient_balance: "رصيد دقائق القاعات في اشتراكك لا يكفي.",
  subscription_inactive: "الاشتراك غير مفعّل بعد. ادفعه أولًا.",
  outside_subscription: "هذا اليوم خارج مدة اشتراكك.",
  pending_exists: "لديك اشتراك غير مدفوع. ادفعه أو انتظر انتهاء مهلته.",
  guardian_consent: "المشترك تحت 18 سنة يحتاج موافقة ولي الأمر في الاستقبال.",
  desk_required: "اختر المكتب الذي يأتي مع هذه الخطة.",
  desk_unavailable: "هذا المكتب غير متاح.",
  no_contract: "لم يُنشر العقد بعد. تواصل مع الاستقبال.",
  contract_changed: "تغيّر العقد. اقرأ النسخة الجديدة ووافق عليها.",
  hold_expired: "انتهت مهلة الدفع لهذا الحجز.",
  nothing_due: "لا يوجد مبلغ مستحق.",
  not_online_booking: "هذا الحجز يُدفع نقدًا في الاستقبال.",
  extension_pending: "يوجد تمديد ينتظر الدفع.",
  desk_not_offered: "هذه الخطة لا تتضمن مكتبًا ثابتًا.",
  unpaid_booking: "ادفع الحجز أولًا.",
  already_started: "بدأ الحجز، ولا يلغيه إلا الاستقبال.",
  wrong_state: "لا يمكن تنفيذ هذا في حالة الحجز الحالية.",
  not_configured: "هذه الخدمة غير مفعّلة بعد. تواصل مع الاستقبال.",
  insufficient_credit: "رصيدك لا يكفي.",
  no_device: "هذا الهاتف غير مفعّل للحضور. فعّله في الاستقبال.",
  pass_locked: "افتح البطاقة ببصمتك أو قفل هاتفك.",
  passkey_invalid: "لم نتمكن من التحقق من البصمة. حاول مرة أخرى.",
  challenge_expired: "انتهت المهلة. حاول مرة أخرى.",
  challenge_used: "انتهت المهلة. حاول مرة أخرى.",
  activation_expired: "انتهت صلاحية رابط التفعيل. اطلب رابطًا جديدًا من الاستقبال.",
  activation_used: "استُعمل رابط التفعيل من قبل. اطلب رابطًا جديدًا من الاستقبال.",
  tag_invalid: "لم نتعرف على البطاقة. المسها مرة أخرى.",
  tag_replayed: "هذا الرابط استُعمل من قبل. المس البطاقة مرة أخرى.",
  device_revoked: "أُلغي تفعيل هذا الهاتف. راجع الاستقبال.",
  no_booking: "لا يوجد لديك حجز أو اشتراك يغطي هذا الوقت.",
  no_free_seat: "المساحة ممتلئة الآن.",
  subscription_unpaid: "اشتراكك غير مدفوع بعد.",
  already_inside: "أنت مسجّل داخل المساحة بالفعل.",
  too_soon: "سُجّل دخولك للتو. انتظر قليلًا قبل تسجيل الخروج.",
  rate_limited: "محاولات كثيرة. انتظر قليلًا.",
  // reception desk
  no_open_shift: "افتح ورديتك قبل استلام النقد.",
  amount_mismatch: "المبلغ لا يطابق المستحق.",
  not_cash_booking: "هذا الحجز ليس للدفع نقدًا.",
  expired: "انتهت مهلة الدفع.",
  qr_invalid: "الشيفرة غير صالحة.",
  qr_expired: "انتهت صلاحية الشيفرة. اطلب من العضو تحديثها.",
  qr_used: "استُعملت هذه الشيفرة من قبل.",
  photo_missing: "لم يرسل العضو صورته بعد. يرسلها من حسابه أولًا.",
  photo_limit: "وصلت إلى الحد الأقصى من الصور.",
  bad_image: "أرسل صورة JPEG أو PNG أو WebP لا تتجاوز 2 ميغابايت.",
  duplicate: "هذا السجل موجود من قبل.",
  duplicate_event: "سُجّلت هذه العملية من قبل.",
  not_inside: "هذا الشخص غير مسجّل داخل المساحة.",
  reason_required: "اكتب السبب.",
  not_room: "الضيوف لحجوزات القاعات فقط.",
  too_many_attendees: "عدد الضيوف أكبر مما يسمح به الحجز.",
  internal: "حدث خطأ غير متوقع. حاول مرة أخرى.",
};

/** English text for the same codes. */
const EN: Record<string, string> = {
  unauthenticated: "Sign in first.",
  forbidden: "You don't have permission to do this.",
  suspended: "This account is suspended for now.",
  not_verified: "Confirm your email and phone number before booking.",
  not_found: "We couldn't find what you're looking for.",
  validation_error: "Check the details you entered.",
  past: "That time has already passed.",
  closed: "The space is closed on this day.",
  full: "There are no free seats on this day.",
  already_booked: "You already have a seat booked on this day.",
  conflict: "That time is taken. Pick another time.",
  capacity: "Too many attendees for this room.",
  daily_cap: "You've reached the daily limit for this room.",
  slot: "Pick a time that starts and ends on the available slots.",
  length: "The booking length is outside the allowed range.",
  outside_hours: "Bookings must be within opening hours.",
  insufficient_balance: "Your plan doesn't have enough meeting-room minutes left.",
  subscription_inactive: "Your subscription isn't active yet. Pay for it first.",
  outside_subscription: "This day is outside your subscription period.",
  pending_exists: "You have an unpaid subscription. Pay for it or wait until its hold ends.",
  guardian_consent: "Members under 18 need a parent's or guardian's consent at reception.",
  desk_required: "Choose the desk that comes with this plan.",
  desk_unavailable: "This desk isn't available.",
  no_contract: "The contract hasn't been published yet. Please contact reception.",
  contract_changed: "The contract has changed. Read the new version and accept it.",
  hold_expired: "The payment time for this booking has run out.",
  nothing_due: "Nothing is due.",
  not_online_booking: "This booking is paid in cash at reception.",
  extension_pending: "An extension is waiting for payment.",
  desk_not_offered: "This plan doesn't include a fixed desk.",
  unpaid_booking: "Pay for the booking first.",
  already_started: "The booking has started. Only reception can cancel it now.",
  wrong_state: "This can't be done in the booking's current state.",
  not_configured: "This service isn't set up yet. Please contact reception.",
  insufficient_credit: "Your credit isn't enough.",
  no_device: "This phone isn't activated for check-in. Activate it at reception.",
  pass_locked: "Unlock the pass with your fingerprint or phone lock.",
  passkey_invalid: "We couldn't verify your fingerprint. Try again.",
  challenge_expired: "Time ran out. Try again.",
  challenge_used: "Time ran out. Try again.",
  activation_expired: "The activation link has expired. Ask reception for a new one.",
  activation_used: "The activation link was already used. Ask reception for a new one.",
  tag_invalid: "We didn't recognise the tag. Tap it again.",
  tag_replayed: "This link was already used. Tap the tag again.",
  device_revoked: "This phone's activation was cancelled. Please see reception.",
  no_booking: "You have no booking or subscription that covers this time.",
  no_free_seat: "The space is full right now.",
  subscription_unpaid: "Your subscription hasn't been paid yet.",
  already_inside: "You're already checked in.",
  too_soon: "You just checked in. Wait a moment before checking out.",
  rate_limited: "Too many attempts. Wait a little.",
  // reception desk
  no_open_shift: "Open your shift before taking cash.",
  amount_mismatch: "The amount doesn't match what is due.",
  not_cash_booking: "This booking isn't paid in cash.",
  expired: "The payment time has run out.",
  qr_invalid: "This code isn't valid.",
  qr_expired: "This code has expired. Ask the member to refresh it.",
  qr_used: "This code was already used.",
  photo_missing: "The member hasn't sent a photo yet. They send it from their account first.",
  photo_limit: "You've reached the maximum number of photos.",
  bad_image: "Send a JPEG, PNG or WebP image up to 2 MB.",
  duplicate: "This record already exists.",
  duplicate_event: "This action was already recorded.",
  not_inside: "This person isn't checked in.",
  reason_required: "Write the reason.",
  not_room: "Guests are for meeting-room bookings only.",
  too_many_attendees: "More guests than the booking allows.",
  internal: "Something unexpected went wrong. Try again.",
};

/** The text for an error code in the page language (the name is kept from when the site was Arabic-only). */
export const arabicError = (code: string, fallback?: string) =>
  currentLang() === "en"
    ? EN[code] ?? fallback ?? "The request couldn't be completed. Try again."
    : AR[code] ?? fallback ?? "تعذّر إتمام الطلب. حاول مرة أخرى.";

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    credentials: "include",
    headers: init.body === undefined ? undefined : { "content-type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiError(res.status, e.code ?? "internal", arabicError(e.code ?? "internal"), e.details);
  }
  return data as T;
}

/** The message to show for anything a call threw. */
export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : arabicError("internal"));
