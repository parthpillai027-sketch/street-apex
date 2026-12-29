import "server-only";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import type { User } from "@prisma/client";
import { CAR_IDS, TRACK_ID, isCarId, type CarId } from "@apex/shared";
import type { Profile } from "@/lib/api-types";
import { db } from "./db";
import { ApiError } from "./http";

const COOKIE = "apex_session";
const MAX_AGE = 60 * 60 * 24 * 90;

function secret() {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 16) throw new Error("JWT_SECRET is missing or too short. Run `npm run setup`.");
  return new TextEncoder().encode(s);
}

export async function startSession(req: Request, user: User) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setAudience("session")
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: proto === "https",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const id = await jwtVerify(token, secret(), { audience: "session", algorithms: ["HS256"] }).then((r) => r.payload.sub, () => null);
  return id ? db.user.findUnique({ where: { id } }) : null;
}

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) throw new ApiError(401, "Pick a driver name first");
  return user;
}

/** Short-lived token the browser hands to the Socket.io server. */
export function socketToken(user: User) {
  return new SignJWT({ name: user.username })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setAudience("socket")
    .setIssuedAt()
    .setExpirationTime("2m")
    .sign(secret());
}

export function parseUsername(v: unknown): string {
  const name = typeof v === "string" ? v.trim() : "";
  if (!/^[\p{L}\p{M}\p{N}_-]{3,16}$/u.test(name)) throw new ApiError(400, "Names are 3-16 letters, numbers, _ or -");
  return name;
}

export function parsePassword(v: unknown): string {
  if (typeof v !== "string" || v.length < 8) throw new ApiError(400, "Passwords need at least 8 characters");
  // bcrypt silently ignores everything past 72 bytes
  if (new TextEncoder().encode(v).length > 72) throw new ApiError(400, "Passwords can be at most 72 bytes");
  return v;
}

/** Creates a user with every car in the garage. Returns null if the name is taken. */
export async function createUser(username: string, passwordHash: string | null): Promise<User | null> {
  try {
    return await db.user.create({
      data: { username, usernameKey: username.toLowerCase(), passwordHash, garage: { create: CAR_IDS.map((carId) => ({ carId })) } },
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return null;
    throw e;
  }
}

export async function profile(user: User): Promise<Profile> {
  const [garage, best] = await Promise.all([
    db.garageCar.findMany({ where: { userId: user.id } }),
    db.lapRecord.findFirst({ where: { userId: user.id, trackId: TRACK_ID }, orderBy: { lapMs: "asc" } }),
  ]);
  const liveries = Object.fromEntries(CAR_IDS.map((id) => [id, garage.find((g) => g.carId === id)?.livery ?? 0])) as Record<CarId, number>;
  return {
    id: user.id,
    username: user.username,
    isGuest: user.passwordHash === null,
    selectedCar: isCarId(user.selectedCar) ? user.selectedCar : "malabar",
    liveries,
    races: user.races,
    wins: user.wins,
    podiums: user.podiums,
    bestLapMs: best?.lapMs ?? null,
  };
}
