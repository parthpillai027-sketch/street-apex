import { requireUser, socketToken } from "@/lib/server/auth";
import { route } from "@/lib/server/http";

export const POST = route(async () => ({ token: await socketToken(await requireUser()) }));
