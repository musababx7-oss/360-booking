import { describe, expect, it } from "vitest";
import { demoSeedRefusal, weakSeedPassword } from "@db/seed-guard";

const good: Record<string, string | undefined> = { DATABASE_URL: "postgres://postgres:pw@localhost:5432/space360", TEST_ACCOUNTS_PASSWORD: "k3J9-vR2x-Qm7T" };

describe("seed password rules", () => {
  it("accepts a long, non-placeholder password", () => {
    expect(weakSeedPassword("k3J9-vR2x-Qm7T")).toBeNull();
  });
  it("refuses an empty, short or placeholder password", () => {
    expect(weakSeedPassword(undefined)).toMatch(/not set/);
    expect(weakSeedPassword("")).toMatch(/not set/);
    expect(weakSeedPassword("short1")).toMatch(/shorter/);
    expect(weakSeedPassword("change-me-dev-only")).toMatch(/placeholder/);
    expect(weakSeedPassword("Change-Me-Please-123")).toMatch(/placeholder/);
  });
});

describe("demo seeding by environment", () => {
  it("runs on a local database with NODE_ENV unset, development or test", () => {
    expect(demoSeedRefusal(good)).toBeNull();
    expect(demoSeedRefusal({ ...good, NODE_ENV: "development" })).toBeNull();
    expect(demoSeedRefusal({ ...good, NODE_ENV: "test" })).toBeNull();
    expect(demoSeedRefusal({ ...good, DATABASE_URL: "postgres://u:p@127.0.0.1:5432/x" })).toBeNull();
  });
  it("refuses production and any other NODE_ENV", () => {
    expect(demoSeedRefusal({ ...good, NODE_ENV: "production" })).toMatch(/development only/);
    expect(demoSeedRefusal({ ...good, NODE_ENV: "staging" })).toMatch(/development only/);
  });
  it("refuses a database that is not on this machine, and a missing or malformed URL", () => {
    expect(demoSeedRefusal({ ...good, DATABASE_URL: "postgres://u:p@db.example.com:5432/x" })).toMatch(/local database only/);
    expect(demoSeedRefusal({ ...good, DATABASE_URL: undefined })).toMatch(/DATABASE_URL/);
    expect(demoSeedRefusal({ ...good, DATABASE_URL: "not a url" })).toMatch(/DATABASE_URL/);
  });
  it("refuses the public placeholder password, a short one, or none", () => {
    expect(demoSeedRefusal({ ...good, TEST_ACCOUNTS_PASSWORD: "change-me-dev-only" })).toMatch(/placeholder/);
    expect(demoSeedRefusal({ ...good, TEST_ACCOUNTS_PASSWORD: "abc" })).toMatch(/shorter/);
    expect(demoSeedRefusal({ ...good, TEST_ACCOUNTS_PASSWORD: undefined })).toMatch(/not set/);
  });
});
