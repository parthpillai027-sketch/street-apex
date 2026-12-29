import { compare } from "bcryptjs";
import { profile, startSession } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { ApiError, body, rateLimit, route } from "@/lib/server/http";

// Compared against when the user does not exist, so timing does not reveal which names are real.
const DUMMY = "$2b$11$C6UzMDM.H6dfI/f/IKcEeO7ZxU0bqzYwqfZkR2C3m2o0Gq9n8Q2yS";

export const POST = route(async (req) => {
  rateLimit(req, "login", 10);
  const b = await body(req);
  const username = typeof b.username === "string" ? b.username.trim().toLowerCase() : "";
  const password = typeof b.password === "string" ? b.password : "";
  const user = await db.user.findUnique({ where: { usernameKey: username } });
  const ok = await compare(password, user?.passwordHash ?? DUMMY);
  if (!user || !user.passwordHash || !ok) throw new ApiError(401, "Name and password do not match");
  await startSession(req, user);
  return profile(user);
});
