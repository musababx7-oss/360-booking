// Guards for the development seed scripts: a password that is public in the repo must never reach a manager account,
// and test accounts must never be created in a database that is not on this machine.

const MIN_LENGTH = 12;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** Why `password` may not be used for a seeded account, or null when it is fine. */
export function weakSeedPassword(password: string | undefined): string | null {
  if (!password) return "is not set";
  if (password.length < MIN_LENGTH) return `is shorter than ${MIN_LENGTH} characters`;
  if (/change-?me/i.test(password)) return "is still the placeholder from .env.example";
  return null;
}

/** Why the demo accounts may not be created with this environment, or null when seeding is allowed. */
export function demoSeedRefusal(env: Record<string, string | undefined>): string | null {
  const mode = env.NODE_ENV;
  if (mode && mode !== "development" && mode !== "test") return `NODE_ENV is "${mode}"; test accounts are for development only.`;
  let host: string;
  try {
    host = new URL(env.DATABASE_URL ?? "").hostname;
  } catch {
    return "DATABASE_URL is missing or not a valid URL.";
  }
  if (!LOCAL_HOSTS.has(host)) return `DATABASE_URL points at "${host}", not at this machine; test accounts are for a local database only.`;
  const weak = weakSeedPassword(env.TEST_ACCOUNTS_PASSWORD);
  if (weak) return `TEST_ACCOUNTS_PASSWORD ${weak}. Set a password of ${MIN_LENGTH}+ characters in .env (openssl rand -base64 18).`;
  return null;
}
