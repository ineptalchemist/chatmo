// Shared app-session lifetimes. Kept in a leaf module so db.ts can prune
// idle-expired rows at startup without importing session.ts (which imports
// db.ts).
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_IDLE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE_MAX_AGE = 30 * 24 * 60 * 60; // seconds
