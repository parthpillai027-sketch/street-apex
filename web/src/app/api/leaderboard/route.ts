import { TRACK_ID, isCarId, type CarId } from "@apex/shared";
import type { LapRow, WinRow } from "@/lib/api-types";
import { currentUser } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { ApiError, route } from "@/lib/server/http";

const LIMIT = 50;

/** ?type=laps[&car=malabar] - best lap per driver. ?type=wins - multiplayer wins. */
export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams;
  const me = await currentUser();

  if (q.get("type") === "wins") {
    const users = await db.user.findMany({
      where: { races: { gt: 0 } },
      orderBy: [{ wins: "desc" }, { podiums: "desc" }, { races: "asc" }],
      take: LIMIT,
    });
    const rows: WinRow[] = users.map((u, i) => ({
      rank: i + 1, username: u.username, house: u.isHouse, you: u.id === me?.id,
      carId: u.selectedCar as CarId, wins: u.wins, podiums: u.podiums, races: u.races,
    }));
    return { rows };
  }

  const car = q.get("car");
  if (car !== null && !isCarId(car)) throw new ApiError(400, "Unknown car");
  const where = { trackId: TRACK_ID, ...(car ? { carId: car } : {}) };
  const bests = await db.lapRecord.groupBy({ by: ["userId"], where, _min: { lapMs: true }, orderBy: { _min: { lapMs: "asc" } }, take: LIMIT });
  const laps = await db.lapRecord.findMany({
    where: { ...where, OR: bests.map((b) => ({ userId: b.userId, lapMs: b._min.lapMs! })) },
    include: { user: true },
    orderBy: { createdAt: "asc" },
  });
  const rows: LapRow[] = bests.flatMap((b, i) => {
    const l = laps.find((x) => x.userId === b.userId);
    if (!l) return [];
    return [{
      rank: i + 1, username: l.user.username, house: l.user.isHouse, you: l.userId === me?.id, carId: l.carId as CarId,
      lapMs: l.lapMs, sectors: [l.sector1Ms, l.sector2Ms, l.sector3Ms], mode: l.mode as "solo" | "race", at: l.createdAt.toISOString(),
    }];
  });
  return { rows };
});
