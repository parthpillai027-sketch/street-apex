import type { PrismaClient } from "@prisma/client";
import { RACE_LAPS, TRACK_ID, lapProblem } from "@apex/shared";
import type { FinishedRace } from "./room";

/** Writes the race, everyone's result, their clean laps and career totals in one transaction. */
export async function saveRace(db: PrismaClient, race: FinishedRace) {
  if (race.entries.every((e) => e.dnf)) return;
  const known = new Set((await db.user.findMany({ where: { id: { in: race.entries.map((e) => e.userId) } }, select: { id: true } })).map((u) => u.id));
  const entries = race.entries.filter((e) => known.has(e.userId));
  // Racing yourself in two tabs is fine for practice but earns nothing.
  const contested = new Set(entries.map((e) => e.userId)).size > 1;

  await db.$transaction([
    db.race.create({
      data: {
        roomCode: race.code, trackId: TRACK_ID, laps: RACE_LAPS, startedAt: new Date(race.startedAt), finishedAt: new Date(race.finishedAt),
        results: { create: entries.map((e) => ({ userId: e.userId, carId: e.carId, position: e.position, totalMs: e.totalMs, bestLapMs: e.bestLapMs, dnf: e.dnf })) },
      },
    }),
    ...entries.flatMap((e) =>
      e.laps
        .filter((l) => lapProblem(l.lapMs, l.sectors) === null)
        .map((l) =>
          db.lapRecord.create({
            data: { userId: e.userId, trackId: TRACK_ID, carId: e.carId, lapMs: l.lapMs, sector1Ms: l.sectors[0]!, sector2Ms: l.sectors[1]!, sector3Ms: l.sectors[2]!, mode: "race" },
          }),
        ),
    ),
    ...(contested
      ? entries.map((e) =>
          db.user.update({
            where: { id: e.userId },
            data: {
              races: { increment: 1 },
              wins: { increment: e.position === 1 && !e.dnf ? 1 : 0 },
              podiums: { increment: e.position <= 3 && !e.dnf ? 1 : 0 },
            },
          }),
        )
      : []),
  ]);
}
