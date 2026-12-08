// Calls /api/v1 on the same origin with the session cookie, and turns error bodies into ApiError with an Arabic message.

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

/** Arabic text for the error codes a member can meet. Unknown codes fall back to a general sentence. */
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
  identity_missing: "سجّل الرقم الوطني والصورة أولًا.",
  already_set: "الرقم الوطني مسجّل. تغييره من صلاحية المدير.",
  national_id_in_use: "هذا الرقم الوطني مسجّل على حساب آخر.",
  not_set: "لا يوجد رقم وطني مسجّل.",
  bad_image: "أرسل صورة JPEG أو PNG أو WebP لا تتجاوز 2 ميغابايت.",
  duplicate: "هذا السجل موجود من قبل.",
  duplicate_event: "سُجّلت هذه العملية من قبل.",
  not_inside: "هذا الشخص غير مسجّل داخل المساحة.",
  reason_required: "اكتب السبب.",
  not_room: "الضيوف لحجوزات القاعات فقط.",
  too_many_attendees: "عدد الضيوف أكبر مما يسمح به الحجز.",
  internal: "حدث خطأ غير متوقع. حاول مرة أخرى.",
};

export const arabicError = (code: string, fallback?: string) => AR[code] ?? fallback ?? "تعذّر إتمام الطلب. حاول مرة أخرى.";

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
