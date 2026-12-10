// Reception accounts: the manager creates them, resets their password and switches them off. The manager account itself is not managed here.
import { createRoute, z } from "@hono/zod-openapi";
import { hashPassword } from "better-auth/crypto";
import { asc, and, eq } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError } from "../lib/errors";
import { body, errors, json, router } from "../lib/router";
import { withActor } from "../lib/tx";
import { requireRole } from "../middleware/auth";
import type { Tx } from "../types";
import { UserIdParam } from "../validation/payments";

const Password = z.string().min(8).max(128);

const StaffAccount = z.object({
  id: z.string(), name: z.string(), email: z.string(), status: z.enum(["active", "suspended"]),
}).openapi("StaffAccount");
const StaffCreate = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.email().max(254),
  password: Password,
}).openapi("StaffCreate");
const StaffPassword = z.object({ password: Password }).openapi("StaffPassword");
const StaffPatch = z.object({ active: z.boolean() }).openapi("StaffPatch");

const view = { id: s.user.id, name: s.user.name, email: s.user.email, status: s.user.status };
// A switched-off account is suspended until a date that never comes.
const FOREVER = new Date("2999-01-01T00:00:00Z");

/** A reception account, locked. Anything else (a member, the manager) is "not found" here. */
async function lockReception(tx: Tx, id: string) {
  const [u] = await tx.select({ id: s.user.id }).from(s.user).where(and(eq(s.user.id, id), eq(s.user.role, "reception"))).for("update");
  if (!u) throw new ApiError(404, "not_found", "Reception account not found.");
}

const manager = [requireRole("manager")];

export const staffRoutes = router()
  .openapi(
    createRoute({ method: "get", path: "/admin/staff", tags: ["Staff"], summary: "Reception accounts",
      middleware: manager, responses: { 200: json(z.array(StaffAccount)), ...errors } }),
    async (c) => {
      const list = await c.get("db").select(view).from(s.user).where(eq(s.user.role, "reception")).orderBy(asc(s.user.createdAt));
      return c.json(list, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/admin/staff", tags: ["Staff"],
      summary: "Create a reception account. The manager gives the first password; the person can change it with the forgot-password code",
      middleware: manager, request: body(StaffCreate), responses: { 201: json(StaffAccount, "Created"), ...errors } }),
    async (c) => {
      const input = c.req.valid("json");
      const email = input.email.toLowerCase(); // Better Auth keeps emails lower-case
      const hash = await hashPassword(input.password);
      const row = await withActor(c.get("db"), c.get("user")!.id, async (tx) => {
        const [taken] = await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.email, email));
        if (taken) throw new ApiError(409, "duplicate", "An account with this email already exists.");
        const id = crypto.randomUUID();
        const [u] = await tx.insert(s.user).values({ id, name: input.name, email, emailVerified: true, role: "reception" }).returning(view);
        await tx.insert(s.account).values({ id: `${id}-credential`, accountId: id, providerId: "credential", userId: id, password: hash });
        return u;
      });
      return c.json(row, 201);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/admin/staff/{id}/password", tags: ["Staff"],
      summary: "Set a new password for a reception account (they have no phone to receive a code). Signs them out everywhere",
      middleware: manager, request: { params: UserIdParam, ...body(StaffPassword) }, responses: { 200: json(z.object({ ok: z.literal(true) })), ...errors } }),
    async (c) => {
      const { id } = c.req.valid("param");
      const hash = await hashPassword(c.req.valid("json").password);
      await withActor(c.get("db"), c.get("user")!.id, async (tx) => {
        await lockReception(tx, id);
        const [changed] = await tx.update(s.account).set({ password: hash })
          .where(and(eq(s.account.userId, id), eq(s.account.providerId, "credential"))).returning({ id: s.account.id });
        if (!changed) await tx.insert(s.account).values({ id: `${id}-credential`, accountId: id, providerId: "credential", userId: id, password: hash });
        await tx.delete(s.session).where(eq(s.session.userId, id));
      });
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({ method: "patch", path: "/admin/staff/{id}", tags: ["Staff"],
      summary: "Switch a reception account off (it is signed out and every request is refused) or back on",
      middleware: manager, request: { params: UserIdParam, ...body(StaffPatch) }, responses: { 200: json(StaffAccount), ...errors } }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { active } = c.req.valid("json");
      const row = await withActor(c.get("db"), c.get("user")!.id, async (tx) => {
        await lockReception(tx, id);
        const [u] = await tx.update(s.user)
          .set(active ? { status: "active", suspendedUntil: null } : { status: "suspended", suspendedUntil: FOREVER })
          .where(eq(s.user.id, id)).returning(view);
        if (!active) await tx.delete(s.session).where(eq(s.session.userId, id));
        return u;
      });
      return c.json(row, 200);
    },
  );
