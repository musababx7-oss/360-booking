// Dates, times and money in Libya time (UTC+2), Arabic words with Latin digits.
const TZ = "Africa/Tripoli";
const ar = "ar-LY-u-nu-latn";

export const dateLong = (d: string | Date) => new Date(d).toLocaleDateString(ar, { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
export const dateShort = (d: string | Date) => new Date(d).toLocaleDateString(ar, { timeZone: TZ, day: "numeric", month: "short" });
export const time = (d: string | Date) => new Date(d).toLocaleTimeString(ar, { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
export const money = (n: number) => `${n.toLocaleString("en", { maximumFractionDigits: 2 })} د.ل`;

/** YYYY-MM-DD of a moment in Libya time. */
export const localDay = (d: Date = new Date()) => new Date(d.getTime() + 2 * 3_600_000).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => new Date(new Date(`${day}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
