import { createMiddleware } from "hono/factory";
import { ApiError } from "../lib/errors";
import { isSuspended } from "../lib/rules";
import type { AppEnv, Role } from "../types";

/** Requires a signed-in, non-suspended user with one of the given roles (any role when empty). */
export const requireRole = (...roles: Role[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get("user");
    if (!user) throw new ApiError(401, "unauthenticated", "Sign in first.");
    if (isSuspended(user, c.get("now")())) {
      throw new ApiError(403, "suspended", "This account is suspended.");
    }
    if (roles.length && !roles.includes(user.role)) {
      throw new ApiError(403, "forbidden", "Your role cannot do this.");
    }
    await next();
  });

/** Any signed-in user, suspended or not: a suspended member can still pay what they owe and see their credit. */
export const requireSignedInMaySuspended = () =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!c.get("user")) throw new ApiError(401, "unauthenticated", "Sign in first.");
    await next();
  });
