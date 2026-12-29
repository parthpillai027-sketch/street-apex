/** Built by `npm run build:solo`: a static site with no server, so no names, leaderboards or multiplayer. */
export const SOLO_SITE = process.env.NEXT_PUBLIC_SOLO === "1";
/** On Vercel the race server is an API route, and it closes every connection after five minutes. */
export const ON_VERCEL = process.env.NEXT_PUBLIC_VERCEL_RACES === "1";
