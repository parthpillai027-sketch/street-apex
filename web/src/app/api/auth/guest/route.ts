import { createUser, parseUsername, profile, startSession } from "@/lib/server/auth";
import { ApiError, body, rateLimit, route } from "@/lib/server/http";

export const POST = route(async (req) => {
  rateLimit(req, "guest", 12);
  const name = parseUsername((await body(req)).username);
  let user = await createUser(name, null);
  // Taken: guests have no password to prove who they are, so give a numbered variant.
  for (let i = 0; !user && i < 8; i++) user = await createUser(`${name.slice(0, 12)}${1000 + Math.floor(Math.random() * 9000)}`, null);
  if (!user) throw new ApiError(409, "That name is taken. Try another.");
  await startSession(req, user);
  return profile(user);
});
