import { currentUser, profile } from "@/lib/server/auth";
import { route } from "@/lib/server/http";

export const GET = route(async () => {
  const user = await currentUser();
  return { user: user ? await profile(user) : null };
});
