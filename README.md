# Street Apex

First-person open-wheel racing on Mumbai's Marine Drive, in the browser. Race three computer drivers, or up to three friends online.

## What's in it

- **Solo:** three laps against three rivals on Easy, Medium or Hard. Finish under 2:21 for an S, 2:30 for an A, 2:42 for a B.
- **Multiplayer:** three-lap races for up to four drivers, joined by room code or invite link.
- **Driver's-seat view** with a turning wheel and a live display, plus a chase camera.
- **A clean track:** smooth tarmac with only the racing cars on it. City traffic stays behind the walls.
- **Nitro**, earned by drifting, slipstreaming and passing rivals closely.
- **Four cars** to choose in the garage, leaderboards, and three times of day.
- Keyboard, gamepad and touch controls.

No API keys or outside accounts are needed.

## How it's made

Models, liveries, signs and sound are generated in code. The skies are real HDR photos and the surfaces are photographed materials, all CC0; `sources.txt` lists where every file came from. `shared/src/surface.ts` gives the road a few millimetres of rise and fall that the wheels follow. The street round it is planned in `web/src/game/world/street.ts` and drawn by `Crowd.tsx` with one InstancedMesh per kind of object.

## Run it

Needs Node 20.12 or newer. From this folder:

```bash
npm install
```

```bash
npm run setup
```

```bash
npm run dev
```

Open <http://localhost:3000>. `dev` starts both processes: Next.js on port 3000 and the race server on port 4000.

`setup` creates `.env` with a random `JWT_SECRET`, generates the Prisma client, applies the migrations to a local SQLite file and seeds eight "House" drivers so the leaderboards have times to chase. It is safe to run again.

### One at a time

| Command | What it does |
| --- | --- |
| `npm run dev:web` | Next.js only |
| `npm run dev:server` | Socket.io race server only |
| `npm run db:deploy` | Apply migrations |
| `npm run db:migrate` | Create a migration after editing the schema |
| `npm run db:seed` | Reseed the House drivers (real players are untouched) |
| `npm run db:reset` | **Deletes all data**, then migrates and seeds |
| `npm run db:studio` | Browse the database |
| `npm test` | Physics, lap timing, netcode, race rules, live sockets |
| `npm run check:traffic` | Proves no two vehicles can overlap: parked, moving (for all time) and race cars in crashes |
| `npm run typecheck` | TypeScript across all packages |

With `npm run dev` running, <http://localhost:3000/studio?view=rear> shows one car under the real skies; add `&sky=golden`, `dusk` or `midnight`. Drag to orbit; `view` also takes `rearlow`, `quarter`, `side`, `front` and `top`, and `car` takes `malabar`, `bandra`, `colaba` or `worli`.

### Production

```bash
npm run build
```

```bash
npm start
```

This runs two processes, the website on port 3000 and the race server on port 4000, and the browser must be able to reach both. The host has to keep them running and keep the SQLite file on a permanent disk, so serverless hosts such as Vercel cannot run the whole game. Set `JWT_SECRET`, `WEB_ORIGIN` and, before building, `NEXT_PUBLIC_SOCKET_URL`.

## Controls

| Key | Action |
| --- | --- |
| `W A S D` / arrows | Drive |
| `Space` | Handbrake: slide to charge nitro |
| `Shift` | Nitro |
| `C` | Switch between driver's seat and chase camera |
| `R` | Reset to track |
| `Esc` or `P` | Pause |
| `M` | Mute |
| Gamepad | Left stick, triggers, A nitro, X drift, Y camera, Back reset, Start pause |

Phones and tablets get on-screen controls.

## Trying multiplayer alone

Open two browser windows, create a room in one and use the code or invite link in the other. Two tabs in the same browser share one driver, which works for testing but earns no wins. For two separate drivers, use a private window for the second.

A backgrounded tab is throttled by the browser and its car will stall, so keep both windows visible.

## How it fits together

```
shared/    Pure TypeScript used by both sides: cars, track, physics, lap timing,
           remote-car smoothing, socket protocol
web/       Next.js App Router
  src/app/api   auth, garage, laps, leaderboard
  src/game      simulation, camera, cars, audio, networking client
  src/game/world  sky, sea, road, city, props
  src/ui        menus, HUD, lobby, podium
server/    Socket.io race server: rooms, race rules, result persistence
prisma/    schema, migrations, seed
```

- **Physics** runs at a fixed 120 Hz, separate from the frame rate. A light assist follows part of the road's curve so keyboard steering stays manageable at 300 km/h; tune or remove it with `ROAD_ASSIST` in `shared/src/physics.ts`.
- **Multiplayer:** each browser simulates its own car and reports position 20 times a second. The server works out laps, positions and finish times from those reports and rejects teleports and jump starts. Other cars are interpolated between packets, then projected forward by the same delay, so they appear where they are now.
- **Dropped connections** have 15 seconds to get their seat back. Once the winner finishes, everyone else has 60 seconds.
- **Graphics** start on High (planar road reflections, bloom, 4x MSAA) and step down by themselves if the frame rate stays under 45. Fix a level in Settings.
- **Sessions** are signed http-only cookies. The race server gets a separate two-minute token, so it never sees the cookie.

### Limits worth knowing

- Solo laps are timed in the browser. The API rejects impossible times, but a determined cheat could still post a plausible fake. Race laps are timed by the server.
- Rooms and rate limits live in memory, so run one race server process and one web process, or add a shared store such as Redis first.

## Configuration

All settings live in `.env` at the project root; see `.env.example`.

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `file:./dev.db` | Relative to `prisma/` |
| `JWT_SECRET` | generated | Same value for web and race server |
| `SOCKET_PORT` | `4000` | |
| `WEB_ORIGIN` | any | Comma-separated origins allowed to open sockets. Set it in production. |
| `NEXT_PUBLIC_SOCKET_URL` | page host, port 4000 | Read at build time |

### Moving to PostgreSQL

1. In `prisma/schema.prisma`, change `provider = "sqlite"` to `"postgresql"`.
2. Set `DATABASE_URL` in `.env`.
3. Delete `prisma/migrations` (it is SQLite-specific), then run `npx prisma migrate dev --name init`.
