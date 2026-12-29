import { Client } from "pg";
import type { RoomState } from "./room";

/** How long a room's owner may be silent before another instance takes the room over. */
export const LEASE_MS = 3000;

/** What the open-rooms list needs to know, next to the checkpoint itself. */
export interface Checkpoint {
  state: RoomState;
  joinable: boolean;
  players: number;
}

/**
 * Joins several copies of the race server into one. Each room is run by one copy, its owner;
 * the link records who that is, keeps a checkpoint of the room, and carries messages between copies.
 */
export interface Link {
  /** this copy's name */
  id: string;
  /** Registers a new room as ours. False when the code is taken. */
  create(code: string, isPublic: boolean): Promise<boolean>;
  /** Takes a room nobody is running. Null when someone is, or it does not exist. */
  claim(code: string): Promise<RoomState | null>;
  /** undefined: no such room. null: nobody is running it. */
  owner(code: string): Promise<string | null | undefined>;
  /** Public rooms with a free seat, fullest first. */
  open(): Promise<string[]>;
  /** Stores a checkpoint and renews the lease. False when the room is no longer ours. */
  save(code: string, c: Checkpoint): Promise<boolean>;
  release(code: string, c: Checkpoint): Promise<void>;
  remove(code: string): Promise<void>;
  send(to: string, msg: unknown): void;
  listen(fn: (msg: unknown) => void): void;
  close(): Promise<void>;
}

const FRESH = `"beat" > now() - interval '${LEASE_MS} milliseconds'`;

/** Uses the game's own Postgres. Needs a direct connection: poolers do not carry LISTEN. */
export function postgresLink(id: string, url: string): Link {
  const channel = (to: string) => `apex_${to}`;
  let conn: Promise<Client> | null = null;
  let onMessage: (msg: unknown) => void = () => {};
  let closed = false;

  function connect(): Promise<Client> {
    if (conn) return conn;
    const mine = open().catch((e) => {
      if (conn === mine) conn = null;
      throw e;
    });
    async function open() {
      const c = new Client({ connectionString: url, connectionTimeoutMillis: 5000, keepAlive: true });
      // The next query opens a new connection
      const lost = () => {
        if (conn === mine) conn = null;
      };
      c.on("error", lost);
      c.on("end", lost);
      c.on("notification", (n) => {
        try {
          onMessage(JSON.parse(n.payload ?? ""));
        } catch (e) {
          console.error("[link] bad message", e);
        }
      });
      await c.connect();
      // Messages and checkpoints are worthless after a crash, so do not wait for the disk
      await c.query("SET synchronous_commit = off");
      await c.query(`LISTEN "${channel(id)}"`);
      return c;
    }
    return (conn = mine);
  }
  const q = async <T extends object>(sql: string, args: unknown[] = []) => {
    if (closed) throw new Error("link closed");
    const c = await connect();
    return c.query<T>(sql, args);
  };

  return {
    id,
    async create(code, isPublic) {
      await q(`DELETE FROM "LiveRoom" WHERE "beat" < now() - interval '2 minutes'`);
      return (await q(`INSERT INTO "LiveRoom" ("code", "owner", "beat", "isPublic") VALUES ($1, $2, now(), $3) ON CONFLICT DO NOTHING`, [code, id, isPublic])).rowCount === 1;
    },
    async claim(code) {
      const r = await q<{ state: RoomState }>(
        `UPDATE "LiveRoom" SET "owner" = $2, "beat" = now() WHERE "code" = $1 AND "state" IS NOT NULL AND ("owner" IS NULL OR NOT ${FRESH}) RETURNING "state"`, [code, id]);
      return r.rows[0]?.state ?? null;
    },
    async owner(code) {
      const r = await q<{ owner: string | null }>(`SELECT CASE WHEN ${FRESH} THEN "owner" END AS "owner" FROM "LiveRoom" WHERE "code" = $1`, [code]);
      return r.rows[0]?.owner;
    },
    async open() {
      const r = await q<{ code: string }>(`SELECT "code" FROM "LiveRoom" WHERE "isPublic" AND "joinable" AND "owner" IS NOT NULL AND ${FRESH} ORDER BY "players" DESC, "code" LIMIT 5`);
      return r.rows.map((x) => x.code);
    },
    async save(code, c) {
      return (await q(`UPDATE "LiveRoom" SET "beat" = now(), "state" = $3, "joinable" = $4, "players" = $5 WHERE "code" = $1 AND "owner" = $2`,
        [code, id, JSON.stringify(c.state), c.joinable, c.players])).rowCount === 1;
    },
    async release(code, c) {
      await q(`UPDATE "LiveRoom" SET "owner" = NULL, "beat" = now(), "state" = $3, "joinable" = $4, "players" = $5 WHERE "code" = $1 AND "owner" = $2`,
        [code, id, JSON.stringify(c.state), c.joinable, c.players]);
    },
    async remove(code) {
      await q(`DELETE FROM "LiveRoom" WHERE "code" = $1 AND "owner" = $2`, [code, id]);
    },
    send(to, msg) {
      q("SELECT pg_notify($1, $2)", [channel(to), JSON.stringify(msg)]).catch((e: Error) => console.error("[link] not sent:", e.message));
    },
    listen(fn) {
      onMessage = fn;
    },
    async close() {
      closed = true;
      await conn?.then((c) => c.end(), () => {});
    },
  };
}
