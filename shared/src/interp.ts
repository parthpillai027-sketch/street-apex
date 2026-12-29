import { wrapAngle, type OtherCar } from "./physics";
import { INTERP_DELAY_MS, type CarPacket } from "./protocol";

export interface RemoteView extends OtherCar {
  steer: number;
  flags: number;
}

/**
 * Smooths a remote car. Motion is interpolated between two received packets a
 * little in the past, then projected forward along its own velocity by the same
 * amount. That keeps it as smooth as plain interpolation while drawing the car
 * where it is now: at 300 km/h a 110 ms delay would otherwise put it 9 m back.
 */
export class RemoteBuffer {
  private q: CarPacket[] = [];

  push(p: CarPacket) {
    const last = this.q[this.q.length - 1];
    if (last && p[0] <= last[0]) return;
    this.q.push(p);
    if (this.q.length > 30) this.q.shift();
  }
  clear() {
    this.q = [];
  }

  sample(now: number, delay = INTERP_DELAY_MS): RemoteView | null {
    const q = this.q;
    if (q.length === 0) return null;
    const t = now - delay;
    let i = q.length - 1;
    while (i > 0 && q[i]![0] > t) i--;
    const a = q[i]!;
    const b = q[i + 1];
    let x, z, heading, vx, vz, steer, yawRate = 0;
    let ahead = delay / 1000;
    if (b && a[0] <= t) {
      // Cubic Hermite: passes through both positions with both velocities.
      const span = (b[0] - a[0]) / 1000;
      const u = (t - a[0]) / (b[0] - a[0]);
      const u2 = u * u;
      const u3 = u2 * u;
      const h1 = 2 * u3 - 3 * u2 + 1;
      const h2 = u3 - 2 * u2 + u;
      const h3 = -2 * u3 + 3 * u2;
      const h4 = u3 - u2;
      x = h1 * a[1] + h2 * span * a[4] + h3 * b[1] + h4 * span * b[4];
      z = h1 * a[2] + h2 * span * a[5] + h3 * b[2] + h4 * span * b[5];
      const dh = wrapAngle(b[3] - a[3]);
      heading = a[3] + dh * u;
      yawRate = dh / span;
      vx = a[4] + (b[4] - a[4]) * u;
      vz = a[5] + (b[5] - a[5]) * u;
      steer = a[6] + (b[6] - a[6]) * u;
    } else {
      // Late packets: coast on the last known velocity, but not forever.
      [, x, z, heading, vx, vz, steer] = a;
      ahead = Math.max(0, Math.min(0.35, (now - a[0]) / 1000));
    }
    const turn = yawRate * ahead * 0.5;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    return {
      x: x + (vx * cos + vz * sin) * ahead,
      z: z + (vz * cos - vx * sin) * ahead,
      heading: wrapAngle(heading + yawRate * ahead),
      vx, vz, steer,
      flags: a[7],
    };
  }
}
