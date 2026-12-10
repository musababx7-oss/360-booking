import { OpenAPIHono } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ApiError, pgError } from "./lib/errors";
import { assistantRoutes } from "./routes/assistant";
import { attendanceRoutes } from "./routes/attendance";
import { bookingRoutes } from "./routes/bookings";
import { catalogueRoutes } from "./routes/catalogue";
import { contractRoutes } from "./routes/contracts";
import { guestRoutes } from "./routes/guests";
import { identityRoutes } from "./routes/identity";
import { paymentRoutes } from "./routes/payments";
import { receptionRoutes } from "./routes/reception";
import { staffRoutes } from "./routes/staff";
import { strikeRoutes } from "./routes/strikes";
import { subscriptionRoutes } from "./routes/subscriptions";
import { usageRoutes } from "./routes/usage";
import type { AppEnv, Deps } from "./types";

/** Builds the /api/v1 API. Dependencies are passed in so tests can use an in-memory database. */
export function createApp(deps: Deps) {
  const app = new OpenAPIHono<AppEnv>().basePath("/api/v1");

  app.use("*", async (c, next) => {
    c.set("db", deps.db);
    c.set("now", deps.now ?? (() => new Date()));
    c.set("user", await deps.getUser(c.req.raw.headers));
    c.set("features", deps.features);
    c.set("assistant", deps.assistant);
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json({ error: { code: err.code, message: err.message, details: err.details } }, err.status);
    }
    const pg = pgError(err);
    const known: Record<string, [ContentfulStatusCode, string, string]> = {
      "23P01": [409, "conflict", "This space is already taken for that time."], // EXCLUDE: booking, desk or locker
      "23505": [409, "duplicate", "A record with the same value already exists."],
      // Raw database messages and constraint names are logged, never sent.
      "23514": [422, "rule_violation", "This change breaks a rule of the platform."], // check constraint or trigger rule
      "23503": [422, "invalid_reference", "A referenced record does not exist."],
      "23001": [409, "not_allowed", "This record is kept forever and cannot be deleted."],
    };
    if (pg?.code && known[pg.code]) {
      const [status, code, message] = known[pg.code];
      console.warn(pg.message);
      return c.json({ error: { code, message } }, status);
    }
    console.error(err);
    return c.json({ error: { code: "internal", message: "Something went wrong." } }, 500);
  });

  app.notFound((c) => c.json({ error: { code: "not_found", message: "No such endpoint." } }, 404));

  app.route("/", catalogueRoutes);
  app.route("/", bookingRoutes);
  app.route("/", subscriptionRoutes);
  app.route("/", receptionRoutes);
  app.route("/", paymentRoutes);
  app.route("/", identityRoutes);
  app.route("/", contractRoutes);
  app.route("/", attendanceRoutes);
  app.route("/", staffRoutes);
  app.route("/", strikeRoutes);
  app.route("/", guestRoutes);
  app.route("/", usageRoutes);
  // The assistant's tools call this same app as the signed-in user, so every route's checks apply to it.
  app.route("/", assistantRoutes((req) => Promise.resolve(app.fetch(req))));

  app.doc31("/openapi.json", {
    openapi: "3.1.0",
    info: { title: "360 Space API", version: "1.0.0", description: "Booking platform for 360 Space, Benghazi." },
  });
  return app;
}
