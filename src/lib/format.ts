// Dates, times and money in Libya time (UTC+2), in the page language (Latin digits in both).
import type { Lang } from "./i18n";

const TZ = "Africa/Tripoli";
const loc = (lang: Lang) => (lang === "en" ? "en-GB" : "ar-LY-u-nu-latn");

export const dateLong = (d: string | Date, lang: Lang = "ar") => new Date(d).toLocaleDateString(loc(lang), { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
export const dateShort = (d: string | Date, lang: Lang = "ar") => new Date(d).toLocaleDateString(loc(lang), { timeZone: TZ, day: "numeric", month: "short" });
export const time = (d: string | Date, lang: Lang = "ar") => new Date(d).toLocaleTimeString(loc(lang), { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
export const money = (n: number, lang: Lang = "ar") => `${n.toLocaleString("en", { maximumFractionDigits: 2 })} ${lang === "en" ? "LYD" : "د.ل"}`;

/** YYYY-MM-DD of a moment in Libya time. */
export const localDay = (d: Date = new Date()) => new Date(d.getTime() + 2 * 3_600_000).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => new Date(new Date(`${day}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
