import { TRACK_ID, isCarId, lapProblem } from "@apex/shared";
import type { LapSaved } from "@/lib/api-types";
import { requireUser } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { ApiError, body, rateLimit, route } from "@/lib/server/http";

/** Save a solo lap. Race laps are written by the socket server. */
export const POST = route(async (req): Promise<LapSaved> => {
  rateLimit(req, "laps", 20);
  const user = await requireUser();
  const { carId, lapMs, sectors } = await body(req);
  if (!isCarId(carId)) throw new ApiError(400, "Unknown car");
  const problem = lapProblem(lapMs, sectors);
  if (problem) throw new ApiError(422, problem);
  const ms = lapMs as number;
  const [sector1Ms, sector2Ms, sector3Ms] = sectors as [number, number, number];

  const prev = await db.lapRecord.findFirst({ where: { userId: user.id, trackId: TRACK_ID }, orderBy: { lapMs: "asc" } });
  await db.lapRecord.create({ data: { userId: user.id, trackId: TRACK_ID, carId, lapMs: ms, sector1Ms, sector2Ms, sector3Ms, mode: "solo" } });
  const faster = await db.lapRecord.groupBy({ by: ["userId"], where: { trackId: TRACK_ID, lapMs: { lt: ms }, userId: { not: user.id } } });
  return { rank: faster.length + 1, personalBest: !prev || ms < prev.lapMs };
});
