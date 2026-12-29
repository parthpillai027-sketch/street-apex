import "server-only";

/** The database address that skips the pooler, under whichever name the provider gives it. */
export function directUrl(): string {
  const e = process.env;
  const url = e.DATABASE_URL_UNPOOLED || e.POSTGRES_URL_NON_POOLING || e.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is missing");
  return url;
}
