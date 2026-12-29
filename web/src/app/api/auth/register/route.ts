import { hash } from "bcryptjs";
import { createUser, currentUser, parsePassword, parseUsername, profile, startSession } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { ApiError, body, rateLimit, route } from "@/lib/server/http";

/** New account, or a guest adding a password to keep their name, laps and wins. */
export const POST = route(async (req) => {
  rateLimit(req, "register", 8);
  const b = await body(req);
  const username = parseUsername(b.username);
  const passwordHash = await hash(parsePassword(b.password), 11);
  const me = await currentUser();

  if (me && me.passwordHash === null) {
    const user = await db.user
      .update({ where: { id: me.id }, data: { username, usernameKey: username.toLowerCase(), passwordHash } })
      .catch((e: { code?: string }) => {
        if (e.code === "P2002") throw new ApiError(409, "That name is taken. Try another.");
        throw e;
      });
    await startSession(req, user);
    return profile(user);
  }
  const user = await createUser(username, passwordHash);
  if (!user) throw new ApiError(409, "That name is taken. Try another.");
  await startSession(req, user);
  return profile(user);
});
