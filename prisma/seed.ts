/**
 * Seeds a few house drivers so the leaderboards have times to chase.
 * Safe to re-run: house drivers are replaced, real players are untouched.
 */
import { PrismaClient } from "@prisma/client";
import { CAR_IDS, TRACK_ID, type CarId } from "@apex/shared";

const db = new PrismaClient();

const HOUSE: { name: string; car: CarId; lapMs: number; races: number; wins: number; podiums: number }[] = [
  { name: "Tai_Turbo", car: "colaba", lapMs: 45610, races: 48, wins: 19, podiums: 34 },
  { name: "Bhau_Boost", car: "malabar", lapMs: 46284, races: 61, wins: 17, podiums: 38 },
  { name: "Signal_Tod", car: "bandra", lapMs: 47035, races: 39, wins: 11, podiums: 22 },
  { name: "Cutting_Chai", car: "worli", lapMs: 48421, races: 44, wins: 9, podiums: 21 },
  { name: "Vada_Pace", car: "malabar", lapMs: 49876, races: 30, wins: 6, podiums: 13 },
  { name: "Local_Fast", car: "bandra", lapMs: 51502, races: 27, wins: 4, podiums: 10 },
  { name: "Monsoon_Mia", car: "worli", lapMs: 54118, races: 18, wins: 2, podiums: 6 },
  { name: "Sunday_Driver", car: "colaba", lapMs: 58940, races: 12, wins: 0, podiums: 1 },
];

async function main() {
  await db.user.deleteMany({ where: { isHouse: true } });
  for (const h of HOUSE) {
    // A real player may already hold the name; leave them alone.
    if (await db.user.findUnique({ where: { usernameKey: h.name.toLowerCase() } })) continue;
    const s1 = Math.round(h.lapMs * 0.306);
    const s2 = Math.round(h.lapMs * 0.346);
    await db.user.create({
      data: {
        username: h.name, usernameKey: h.name.toLowerCase(), isHouse: true, selectedCar: h.car,
        races: h.races, wins: h.wins, podiums: h.podiums,
        garage: { create: CAR_IDS.map((carId) => ({ carId })) },
        laps: {
          create: { trackId: TRACK_ID, carId: h.car, lapMs: h.lapMs, sector1Ms: s1, sector2Ms: s2, sector3Ms: h.lapMs - s1 - s2, mode: "solo" },
        },
      },
    });
  }
  console.log(`Seeded ${HOUSE.length} house drivers`);
}

main().finally(() => db.$disconnect());
