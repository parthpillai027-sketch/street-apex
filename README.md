# Street Apex

First-person open-wheel racing on Mumbai's Marine Drive, in the browser. Race three computer drivers, or up to three friends online.

**Play it: [street-apex.vercel.app](https://street-apex.vercel.app).** Nothing to install, and no email or password needed.

## What's in it

- **Solo:** three laps against three rivals on Easy, Medium or Hard. Finish under 2:21 for an S, 2:30 for an A, 2:42 for a B.
- **Multiplayer:** three-lap races for up to four drivers, joined by room code or invite link.
- **Driver's-seat view** with a turning wheel and a live display, plus a chase camera.
- **A clean track:** smooth tarmac with only the racing cars on it. City traffic stays behind the walls.
- **Nitro**, earned by drifting, slipstreaming and passing rivals closely. It cuts out when the tank is empty; let go and press again after a short refill, or keep holding until a quarter of the tank is back.
- **A live rank table** during the race.
- **Four cars** to choose in the garage, leaderboards, and three times of day.
- Keyboard, gamepad and touch controls, listed on the **Controls** screen in the menu.

No API keys or outside accounts are needed to run it on your own computer.

## How it's made

Models, liveries, signs and sound are generated in code. The skies are real HDR photos and the surfaces are photographed materials, all CC0; `sources.txt` lists where every file came from. `shared/src/surface.ts` gives the road a few millimetres of rise and fall that the wheels follow. The street round it is planned in `web/src/game/world/street.ts` and drawn by `Crowd.tsx` with one InstancedMesh per kind of object.

## Run it

Needs Node 20.12 or newer, up to 22. From this folder:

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
| `npm test` | Physics, nitro, rivals, lap timing, netcode, race rules, live sockets |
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

This serves the website and the race server together on port 3000, or on `PORT` if it is set.

## Put it online for free with Vercel

Vercel runs the whole game: solo, multiplayer, names and leaderboards. It needs one free Postgres database, which Vercel can create for you.

1. Sign in at [vercel.com](https://vercel.com) with GitHub, choose **Add New > Project** and import this repository.
2. Check that the preset says **Next.js**, change nothing and deploy. This first version is the solo game. (Root Directory can be the top of the repository or `web`; both work.)
3. Open [vercel.com/marketplace/neon](https://vercel.com/marketplace/neon), install **Neon** on the free plan in **Singapore**, and connect it to the project. Leave **Connection Name** empty, and leave both boxes under **Create database branch for deployment** unticked so every version of the site keeps the same players and scores.
4. In the project, open **Deployments** and **Redeploy** the latest one. The build finds the database, creates the tables and turns multiplayer on.

After that, every push to `main` goes live by itself.

Share the short `your-project.vercel.app` address. The long addresses on each deployment's page are previews, and Vercel may ask visitors to log in there. If the short one asks too, turn off **Vercel Authentication** under **Settings > Deployment Protection**.

To look at the data, open the database from **Find** in Vercel and choose **Data Editor**. Edits there change the live game.

`JWT_SECRET` is optional there; without it, logins are signed with a key made from the database address.

`vercel.json` holds the settings (`web/vercel.json` is the same for a project rooted there) and `scripts/build-vercel.mjs` is the build. The free plan is for personal, non-commercial projects, and it pauses the site if the monthly allowance runs out.

### How races work there

Vercel runs as many copies of the server as it likes, sends each player to any of them, and closes every connection after five minutes. So each room has one copy that runs it, recorded in the database along with a checkpoint every second. Copies pass messages to each other through Postgres (`server/src/link.ts`). If the owner goes away, another copy picks the race up from the checkpoint. Browsers move to a fresh connection after four minutes, before the old one is cut.

## Put the solo game on any static host

`npm run build:solo` writes plain files to `web/out`, with settings and records kept in each player's browser. It has no names, leaderboards or multiplayer. Run `npm run build` again before `npm start`.

## Put the full game online with Render

`render.yaml` describes everything: one web service built from the `Dockerfile`, a random `JWT_SECRET`, and a 1 GB disk for the SQLite file. No API keys, and no separate database. The disk needs a paid instance.

1. Sign in at [render.com](https://render.com) with GitHub.
2. Choose **New > Blueprint** and pick this repository.
3. Check the name, plan and disk it lists, then apply.
4. When the service is live, open its `onrender.com` address.

Later pushes to `main` deploy by themselves. A deploy takes the game down briefly and ends any race in progress. Keep it at one instance.

Any other host that runs a Dockerfile works too: set `JWT_SECRET` (32 or more random characters), and point `DATABASE_URL` at a file on a permanent disk, such as `file:/data/street-apex.db`. On Railway, attaching a volume is enough and `DATABASE_URL` can stay unset.

## Controls

Also in the game: choose **Controls** in the main menu.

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

### Security

- Passwords are stored as bcrypt hashes. Players give only a driver name and, if they want one, a password.
- Session cookies cannot be read by scripts, and the API accepts only JSON, so other sites cannot post forms to it.
- Sign-in, sign-up and lap saving are rate limited.
- Secrets stay in `.env` or the host's settings, never in the repository.

### Limits worth knowing

- Solo laps are timed in the browser. The API rejects impossible times, but a determined cheat could still post a plausible fake. Race laps are timed by the server.
- Outside Vercel, rooms live in memory, so run one copy of the game. Rate limits are counted per copy everywhere.
- Driver names are not checked for bad language, and there is no password reset.

## Configuration

All settings live in `.env` at the project root; see `.env.example`.

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `file:./dev.db` | Relative to `prisma/` |
| `JWT_SECRET` | generated | Signs player logins |
| `PORT` | `3000` | Production only: the one port for everything. Hosts set it. |
| `SOCKET_PORT` | `4000` | Race server in development |
| `WEB_ORIGIN` | any | Comma-separated origins allowed to open sockets, if the race server is on another address |
| `NEXT_PUBLIC_SOCKET_URL` | same address as the page; port 4000 in development | Read at build time |

### Changing the tables

The game uses SQLite, except on Vercel, where it uses Postgres. After editing `prisma/schema.prisma`, run `npm run db:migrate` for SQLite, then add the same change as a new folder in `prisma/postgres/migrations`.
