import { Body, ContactMaterial, ConvexPolyhedron, Material as PhysicsMaterial, Plane, Vec3, World } from "cannon-es";
import { Quaternion, Vector3 } from "three";
import { CIRCUMRADIUS, icosahedronHull } from "./d20";

export const STEP = 1 / 120;
export const CEILING = 4;
const ENTRY = 0.32;
const MAX_THROW = 2.5;
const GRAVITY = 90;

type Seat = { center: Vector3; up: Vector3 };

/** Records a rolling entry followed by a physics throw against the board walls and the other dice. */
export function simulate(seats: readonly (Seat | null)[], halfW: number, halfH: number, bleed: number) {
  const world = new World({ gravity: new Vec3(0, 0, -GRAVITY) });
  const table = new PhysicsMaterial("table");
  const wall = new PhysicsMaterial("wall");
  const die = new PhysicsMaterial("die");
  world.addContactMaterial(new ContactMaterial(table, die, { friction: 0.35, restitution: 0.32 }));
  world.addContactMaterial(new ContactMaterial(wall, die, { friction: 0.1, restitution: 0.55 }));
  world.addContactMaterial(new ContactMaterial(die, die, { friction: 0.2, restitution: 0.45 }));

  const addPlane = (material: PhysicsMaterial, normal: Vec3, at: Vec3) => {
    const body = new Body({ mass: 0, material, shape: new Plane(), position: at });
    body.quaternion.setFromVectors(new Vec3(0, 0, 1), normal);
    world.addBody(body);
  };
  addPlane(table, new Vec3(0, 0, 1), new Vec3(0, 0, 0));
  addPlane(wall, new Vec3(0, 0, -1), new Vec3(0, 0, CEILING));
  addPlane(wall, new Vec3(1, 0, 0), new Vec3(-halfW, 0, 0));
  addPlane(wall, new Vec3(-1, 0, 0), new Vec3(halfW, 0, 0));
  addPlane(wall, new Vec3(0, 1, 0), new Vec3(0, -halfH, 0));
  addPlane(wall, new Vec3(0, -1, 0), new Vec3(0, halfH, 0));

  const hull = icosahedronHull();
  const shape = new ConvexPolyhedron({ vertices: hull.vertices.map((v) => new Vec3(v.x, v.y, v.z)), faces: hull.faces });
  const random = (spread: number) => (Math.random() * 2 - 1) * spread;
  const bodies = seats.map((seat, index) => {
    const up = seat?.up ?? new Vector3(0, index < 2 ? -1 : 1, 0);
    const x = Math.max(-halfW + 1.5, Math.min(halfW - 1.5, (seat?.center.x ?? 0) + random(0.8)));
    const y = -up.y * (halfH - 1.4);
    const body = new Body({
      mass: 1,
      material: die,
      shape,
      position: new Vec3(x, y, 2 + Math.random()),
      linearDamping: 0.12,
      angularDamping: 0.18,
    });
    body.quaternion.setFromEuler(random(Math.PI), random(Math.PI), random(Math.PI));
    const speed = 17 + Math.random() * 6;
    const aim = new Vec3(-x * 0.08 + random(0.35), up.y, 0);
    aim.normalize();
    body.velocity.set(aim.x * speed, aim.y * speed, 3 + Math.random() * 3);
    body.angularVelocity.set(random(20), random(20), random(20));
    world.addBody(body);
    return body;
  });

  const steps = Math.round(MAX_THROW / STEP);
  const record = bodies.map(() => new Float32Array(steps * 7));
  let frames = 0;
  let calm = 0;
  while (frames < steps) {
    world.step(STEP);
    bodies.forEach((body, index) => {
      record[index].set(
        [body.position.x, body.position.y, body.position.z, body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w],
        frames * 7,
      );
    });
    frames += 1;
    const resting = bodies.every((body) => body.velocity.length() < 0.2 && body.angularVelocity.length() < 0.4);
    calm = resting ? calm + 1 : 0;
    if (calm > 15) break;
  }

  const entryFrames = Math.round(ENTRY / STEP);
  const pose = (index: number, frame: number) => {
    const data = record[index];
    const offset = Math.max(0, frame - entryFrames) * 7;
    const position = new Vector3(data[offset], data[offset + 1], data[offset + 2]);
    const quaternion = new Quaternion(data[offset + 3], data[offset + 4], data[offset + 5], data[offset + 6]);
    if (frame < entryFrames) {
      const up = seats[index]?.up.y ?? (index < 2 ? -1 : 1);
      const t = frame / entryFrames;
      position.y = -up * (halfH + bleed + 2 * CIRCUMRADIUS) * (1 - t) + position.y * t;
      quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), up * (1 - t) * 4 * Math.PI));
    }
    return { position, quaternion };
  };
  return { frames: frames + entryFrames, pose };
}
