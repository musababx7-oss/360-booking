// Each role has its own area. The manager manages only: no desk, no booking (user's rule).
export type Role = "subscriber" | "guest" | "reception" | "manager";

/** Where a role lands after signing in, and its home link. */
export const homeOf = (role: string | undefined) => (role === "manager" ? "/admin" : role === "reception" ? "/reception" : "/me");

/** Members (and guests) book and hold passes; reception may too for their own visits; the manager never does. */
export const canBook = (role: string | undefined) => role !== "manager";
