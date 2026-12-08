// Contract versions: the manager publishes a new text as a new row (never edited); each subscription keeps the one accepted.
import { createRoute, z } from "@hono/zod-openapi";
import { desc, eq, lte, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError } from "../lib/errors";
import { body, errors, json, router } from "../lib/router";
import { localDate } from "../lib/rules";
import { withActor } from "../lib/tx";
import { requireRole } from "../middleware/auth";
import type { Db, Tx } from "../types";
import { IdParam } from "../validation/common";

const IsoDate = z.iso.date().openapi({ example: "2027-01-10" });

const Contract = z.object({ id: z.uuid(), version: z.number(), body: z.string(), effectiveFrom: z.string() }).openapi("Contract");
const ContractCreate = z.object({ body: z.string().min(1).max(100_000), effectiveFrom: IsoDate }).openapi("ContractCreate");
const ContractSummary = z.object({
  id: z.uuid(), version: z.number(), effectiveFrom: z.string(), createdAt: z.date(), acceptedCount: z.number(),
}).openapi("ContractSummary");
const AcceptedContract = z.object({ version: z.number(), body: z.string(), acceptedAt: z.date() }).openapi("AcceptedContract");

const view = { id: s.contractVersions.id, version: s.contractVersions.version, body: s.contractVersions.body, effectiveFrom: s.contractVersions.effectiveFrom };

/** The contract in force today: the highest version whose date has come. */
export async function currentContract(q: Db | Tx, now: Date) {
  const [c] = await q.select(view).from(s.contractVersions)
    .where(lte(s.contractVersions.effectiveFrom, localDate(now))).orderBy(desc(s.contractVersions.version)).limit(1);
  return c ?? null;
}

export const contractRoutes = router()
  .openapi(
    createRoute({ method: "get", path: "/contracts/current", tags: ["Contracts"], summary: "The contract a new subscriber accepts today",
      responses: { 200: json(Contract), ...errors } }),
    async (c) => {
      const cur = await currentContract(c.get("db"), c.get("now")());
      if (!cur) throw new ApiError(404, "no_contract", "The manager has not published a contract yet.");
      return c.json(cur, 200);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/admin/contracts", tags: ["Contracts"], summary: "Every version, with how many subscriptions accepted it",
      middleware: [requireRole("manager")], responses: { 200: json(z.array(ContractSummary)), ...errors } }),
    async (c) => {
      const cv = s.contractVersions;
      const list = await c.get("db").select({
        id: cv.id, version: cv.version, effectiveFrom: cv.effectiveFrom, createdAt: cv.createdAt,
        acceptedCount: sql<number>`(select count(*)::int from subscriptions x where x.contract_version_id = "contract_versions"."id")`,
      }).from(cv).orderBy(desc(cv.version));
      return c.json(list, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/admin/contracts", tags: ["Contracts"], summary: "Publish a new contract version (today or later)",
      middleware: [requireRole("manager")], request: body(ContractCreate), responses: { 201: json(Contract, "Published"), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const input = c.req.valid("json");
      if (input.effectiveFrom < localDate(c.get("now")())) throw new ApiError(422, "past", "A new contract cannot start in the past.");
      const row = await withActor(c.get("db"), me.id, async (tx) => {
        const [max] = await tx.select({ v: sql<number>`coalesce(max(${s.contractVersions.version}), 0)::int` }).from(s.contractVersions);
        // Two publishes at once: the unique version number refuses the second (409 duplicate).
        const [r] = await tx.insert(s.contractVersions).values({ version: max.v + 1, body: input.body, effectiveFrom: input.effectiveFrom })
          .returning(view);
        return r;
      });
      return c.json(row, 201);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/me/subscriptions/{id}/contract", tags: ["Contracts"], summary: "The contract text a subscription accepted",
      middleware: [requireRole()], request: { params: IdParam }, responses: { 200: json(AcceptedContract), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const [row] = await c.get("db").select({
        userId: s.subscriptions.userId, version: s.contractVersions.version, body: s.contractVersions.body,
        acceptedAt: s.subscriptions.contractAcceptedAt,
      }).from(s.subscriptions).innerJoin(s.contractVersions, eq(s.contractVersions.id, s.subscriptions.contractVersionId))
        .where(eq(s.subscriptions.id, id));
      const staff = me.role === "reception" || me.role === "manager";
      if (!row || (!staff && row.userId !== me.id)) throw new ApiError(404, "not_found", "Subscription not found.");
      return c.json({ version: row.version, body: row.body, acceptedAt: row.acceptedAt! }, 200);
    },
  );
