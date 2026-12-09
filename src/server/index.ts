import { db } from "@db/client";
import { createApp } from "./app";
import { agentSdkRunner } from "./assistant/runner";
import { auth } from "./auth";
import { featuresFromEnv } from "./lib/features";
import type { SessionUser } from "./types";

export const api = createApp({
  db,
  features: featuresFromEnv(process.env),
  assistant: process.env.ASSISTANT_DISABLED === "1" ? undefined : agentSdkRunner(),
  getUser: async (headers) => {
    const session = await auth.api.getSession({ headers });
    if (!session) return null;
    const u = session.user as typeof session.user & Pick<SessionUser, "role" | "status"> & { suspendedUntil?: Date | null };
    return { id: u.id, name: u.name, role: u.role, status: u.status, suspendedUntil: u.suspendedUntil ?? null, sessionId: session.session.id };
  },
});
