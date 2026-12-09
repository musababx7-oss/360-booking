// The Claude assistant: how many messages each account sent per day, and every action a user confirmed through it.
import { date, index, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

export const assistantUsage = pgTable(
  "assistant_usage",
  {
    userId: text().notNull().references(() => user.id),
    day: date().notNull(), // the local day in Benghazi
    messages: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

/** Append-only (trigger in the migration): one row per action a user confirmed on an assistant card. */
export const assistantActions = pgTable(
  "assistant_actions",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text().notNull().references(() => user.id),
    kind: text().notNull(), // e.g. book_room, cancel_booking, manual_checkin
    method: text().notNull(),
    path: text().notNull(),
    status: integer().notNull(), // the HTTP status the API answered
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("assistant_actions_user_idx").on(t.userId, t.at.desc())],
);
