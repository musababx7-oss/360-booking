import type { PgDatabase } from "drizzle-orm/pg-core";
import type * as schema from "@db/schema";
import type { AssistantRunner } from "./assistant/runner";
import type { FeatureDeps } from "./lib/features";

// Works with node-postgres in production and PGlite in tests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<any, typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type Role = "subscriber" | "guest" | "reception" | "manager";

export type SessionUser = {
  id: string;
  name: string;
  role: Role;
  status: "active" | "suspended";
  suspendedUntil: Date | null;
  /** The account session (Better Auth); attendance challenges are bound to it (R6). */
  sessionId?: string;
};

export type Deps = {
  db: Db;
  /** Resolves the signed-in user from the request headers (Better Auth in production). */
  getUser: (headers: Headers) => Promise<SessionUser | null>;
  now?: () => Date;
  /** Keys and providers for attendance, identity and payments. Without them those routes answer 503. */
  features?: FeatureDeps;
  /** Runs the Claude assistant. Without it the assistant answers 503 (tests pass a fake). */
  assistant?: AssistantRunner;
};

export type AppEnv = {
  Variables: {
    db: Db;
    user: SessionUser | null;
    now: () => Date;
    features: FeatureDeps | undefined;
    assistant: AssistantRunner | undefined;
  };
};
