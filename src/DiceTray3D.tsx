import { useEffect, useRef, useState } from "react";
import { Body, ContactMaterial, ConvexPolyhedron, Material as PhysicsMaterial, Plane, Vec3, World } from "cannon-es";
import {
  AmbientLight,
  DirectionalLight,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { CIRCUMRADIUS, d20Geometry, d20Material, type Face, icosahedronHull, INRADIUS, shadowTexture, studioTexture } from "./d20";
import { hasWebGL } from "./webgl";
import { planPlacement, type Shove } from "./diePlacement";

type Props = {
  /** Each seat's result: the face that ends up on top. */
  rolls: readonly number[];
  /** Each seat's die colors: the body, then any blot colors (#rrggbb). */
  colors: readonly (readonly string[])[];
  /** How many seats have their result revealed, in the order given to `onSettled`: those dice are placed in their slots. */
  revealed: number;
  /**
   * Called once when every die has come to rest after the throw, with the order to reveal the seats in: each die is only
   * put down at its home once no die still lying on the table is in the way.
   */
  onSettled: (order: number[]) => void;
  /** Called once the tray has drawn a frame at its real size, so the throw can be seen once it starts. */
  onReady: () => void;
  /** Called if no WebGL context could be made for the tray (e.g. too many are in use); it then draws nothing. */
  onFail: () => void;
  /** The dice are thrown once this turns true: when the rest of the table is drawn too. */
  go: boolean;
  /** Reduced motion: the dice lie still in their slots from the start. */
  still: boolean;
  /** Seats whose dice are dimmed, because they lost the roll. */
  dimmed: readonly boolean[];
};

const FOV = 30;
/** The throw starts this long after `go` (ms). */
const THROW_DELAY = 150;
const STEP = 1 / 120;
/** The throw is cut short after this long, even if a die still rolls (seconds). */
const MAX_THROW = 2.5;
/** A revealed die is picked up and placed in its slot over this long, while the slot slides into place (ms). */
const PLACE_MS = 550;
/** Once the roll is decided, the winning number lights up over this long (ms), after its die is put down. */
const GLOW_MS = 600;
const GRAVITY = 90;
const CEILING = 4;
/** The canvas bleeds this far past the board (see `.dice-tray canvas`), so dice in the air or against its edges aren't cut off (px). */
const BLEED = 96;

const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** A face's frame: right, up (toward its first corner) and outward normal, as the columns of a rotation. */
const frame = (up: Vector3, normal: Vector3) => new Matrix4().makeBasis(new Vector3().crossVectors(up, normal), up, normal);

/** The rotation that carries face `from` (with its first corner) onto face `to`: a symmetry of the icosahedron. */
function faceSwap(from: Face, to: Face) {
  const matrix = frame(to.up, to.normal).multiply(frame(from.up, from.normal).transpose());
  return new Quaternion().setFromRotationMatrix(matrix);
}

/** The orientation that shows `face` to the camera with its number upright for a player whose "up" is `up`. */
function restingOn(face: Face, up: Vector3) {
  const twist = (Math.random() - 0.5) * 0.5;
  const turned = up.clone().applyAxisAngle(new Vector3(0, 0, 1), twist);
  const matrix = frame(turned, new Vector3(0, 0, 1)).multiply(frame(face.up, face.normal).transpose());
  return new Quaternion().setFromRotationMatrix(matrix);
}

/** A seat's die slot (it slides while its result is revealed), where the slot ends up and which way its player reads. */
type Seat = { center: Vector3; up: Vector3; home: Vector3 };

/**
 * Every seat's d20, thrown at once across the whole board: the dice fly in from their players' edges, bounce off the
 * board's edges and each other and come to rest. Then each is placed in its player's slot, facing them, as its result
 * is revealed.
 *
 * The results are decided beforehand. The throw is simulated first (cannon-es); each die's numbers are then turned
 * by a symmetry of the icosahedron so that its result is the face that ends up on top, and the recorded throw is
 * played back.
 */
export default function DiceTray3D({ rolls, colors, revealed, onSettled, onReady, onFail, go, still, dimmed }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [webgl] = useState(hasWebGL);
  const dim = useRef<(dimmed: readonly boolean[]) => void>(null);
  const rollKey = rolls.join(" ");
  const colorKey = colors.map((seat) => seat.join(" ")).join("|");
  // Read by the animation loop, which outlives renders; indexed by reveal step, not seat.
  const revealedAt = useRef<number[]>([]);
  const settled = useRef(onSettled);
  const ready = useRef(onReady);
  const failed = useRef(onFail);
  const going = useRef(go);
  useEffect(() => {
    settled.current = onSettled;
    ready.current = onReady;
    failed.current = onFail;
    going.current = go;
  });
  useEffect(() => {
    const now = performance.now();
    for (let seat = 0; seat < revealed; seat++) revealedAt.current[seat] ??= now;
    revealedAt.current.length = revealed;
  }, [revealed]);

  useEffect(() => {
    const element = host.current;
    const board = element?.parentElement;
    if (!webgl || !element || !board) return;
    const results = rollKey.split(" ").map(Number);
    const seatColors = colorKey.split("|").map((seat) => seat.split(" "));
    const markers = [...element.querySelectorAll<HTMLElement>(".dice-tray-marker")];

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      failed.current();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    element.appendChild(renderer.domElement);
    const scene = new Scene();
    const camera = new PerspectiveCamera(FOV, 1, 0.5, 100);
    const studio = studioTexture();
    scene.environment = studio;
    const light = new DirectionalLight(0xffffff, 2);
    light.position.set(-4, 6, 10);
    scene.add(light, new AmbientLight(0xffffff, 0.5));

    // Sizes are in world units (the die's inradius is INRADIUS): the tray is measured in its own (unrotated) CSS pixels,
    // scaled so a die resting in its slot looks exactly as wide as the slot.
    let unit = 1;
    let halfW = 1;
    let halfH = 1;
    let depth = 1;
    const measure = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      const slot = board.querySelector<HTMLElement>("[data-die-seat]");
      const across = slot?.offsetWidth || 80;
      const tan = Math.tan((FOV / 2) * (Math.PI / 180));
      // The table plane exactly fills the canvas, which is the board plus its bleed on every side.
      const scale = (pixels: number) => {
        unit = pixels;
        halfW = width / 2 / unit;
        halfH = height / 2 / unit;
        depth = (halfH + BLEED / unit) / tan;
      };
      scale(across / (2 * CIRCUMRADIUS));
      // A resting die is nearer the camera than the table, so it looks larger by depth / (depth − INRADIUS).
      scale(across / (2 * CIRCUMRADIUS) / (depth / (depth - INRADIUS)));
      camera.position.set(0, 0, depth);
      camera.aspect = (width + 2 * BLEED) / (height + 2 * BLEED);
      camera.updateProjectionMatrix();
      renderer.setSize(width + 2 * BLEED, height + 2 * BLEED, false);
    };
    /** Where each seat's slot is now (it slides when the result is revealed) and which way its player reads. */
    const seats = (): (Seat | null)[] => {
      // Three markers at known tray positions map the screen back into the tray, whatever it is rotated by.
      const [origin, x, y] = markers.map((marker) => marker.getBoundingClientRect());
      const ex = [(x.left - origin.left) / 100, (x.top - origin.top) / 100];
      const ey = [(y.left - origin.left) / 100, (y.top - origin.top) / 100];
      const det = ex[0] * ey[1] - ex[1] * ey[0] || 1;
      const toWorld = (screenX: number, screenY: number) => {
        const dx = screenX - origin.left;
        const dy = screenY - origin.top;
        const localX = (dx * ey[1] - dy * ey[0]) / det;
        const localY = (ex[0] * dy - ex[1] * dx) / det;
        return new Vector3(localX / unit - halfW, halfH - localY / unit, 0);
      };
      // Seen in perspective, a die's center (above the table) must sit a little closer to the middle.
      const lifted = (point: Vector3) => point.multiplyScalar((depth - INRADIUS) / depth).setZ(INRADIUS);
      return results.map((_, seat) => {
        const slot = board.querySelector<HTMLElement>(`[data-die-seat="${seat}"]`);
        const top = slot?.firstElementChild;
        const homeMarker = board.querySelector<HTMLElement>(`[data-die-home="${seat}"]`);
        if (!slot || !top) return null;
        const box = slot.getBoundingClientRect();
        const center = toWorld(box.left + box.width / 2, box.top + box.height / 2);
        const topBox = top.getBoundingClientRect();
        const up = toWorld(topBox.left, topBox.top).sub(center).normalize();
        const homeBox = homeMarker?.getBoundingClientRect();
        const home = homeBox ? lifted(toWorld(homeBox.left, homeBox.top)) : center.clone();
        return { center: lifted(center), up, home };
      });
    };
    measure();
    const startSeats = seats();

    const { geometry, faces, values } = d20Geometry();
    const shadowMap = shadowTexture();
    const shadowGeometry = new PlaneGeometry(2.4, 2.4);
    const dice = seatColors.map((dieColors, seat) => {
      const { material, dispose, setGlow } = d20Material(dieColors, results[seat]);
      const mesh = new Mesh(geometry, material);
      const shadowMaterial = new MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false });
      const shadow = new Mesh(shadowGeometry, shadowMaterial);
      shadow.position.z = 0.01;
      scene.add(shadow, mesh);
      const face = faces[values.indexOf(results[seat])];
      const up = startSeats[seat]?.up ?? new Vector3(0, 1, 0);
      return { mesh, material, dispose, setGlow, shadow, shadowMaterial, face, rest: restingOn(face, up) };
    });
    const full = { envMapIntensity: dice[0]?.material.envMapIntensity ?? 1, clearcoat: dice[0]?.material.clearcoat ?? 0 };
    // Only the winning die's number lights up, once the roll is decided (the highest result is always unique).
    const winner = results.indexOf(Math.max(...results));
    let glowFrame = 0;
    const lightWinner = (decided: boolean) => {
      cancelAnimationFrame(glowFrame);
      if (!decided || still) {
        dice[winner]?.setGlow(decided ? 1 : 0);
        return;
      }
      // Lit once its die is put down, in case it is the last one placed.
      const from = performance.now() + PLACE_MS;
      const fade = (now: number) => {
        const t = Math.max(0, Math.min(1, (now - from) / GLOW_MS));
        dice[winner]?.setGlow(easeInOut(t));
        render();
        if (t < 1) glowFrame = requestAnimationFrame(fade);
      };
      glowFrame = requestAnimationFrame(fade);
    };
    dim.current = (dimmed) => {
      lightWinner(dimmed.some(Boolean));
      dice.forEach((die, seat) => {
        // The reflections and clear coat are dimmed too, or the metallic die would still shine.
        const light = dimmed[seat] ? 0.35 : 1;
        die.material.color.setScalar(light);
        die.material.envMapIntensity = full.envMapIntensity * light;
        die.material.clearcoat = full.clearcoat * light;
      });
      render();
    };

    const place = (die: (typeof dice)[number], position: Vector3, quaternion: Quaternion) => {
      die.mesh.position.copy(position);
      die.mesh.quaternion.copy(quaternion);
      const height = Math.max(0, position.z - INRADIUS);
      die.shadow.position.set(position.x + height * 0.15, position.y - height * 0.2, 0.01);
      die.shadow.scale.setScalar(1 + height * 0.3);
      die.shadowMaterial.opacity = 1 / (1 + height * 0.6);
    };
    const render = () => renderer.render(scene, camera);
    const placeInSlots = () => {
      const now = seats();
      dice.forEach((die, seat) => {
        const slot = now[seat];
        if (slot) place(die, slot.center, die.rest);
      });
    };

    const disposeAll = () => {
      renderer.setAnimationLoop(null);
      cancelAnimationFrame(glowFrame);
      observer.disconnect();
      for (const die of dice) {
        die.dispose();
        die.shadowMaterial.dispose();
      }
      geometry.dispose();
      shadowGeometry.dispose();
      shadowMap.dispose();
      studio.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      dim.current = null;
    };
    let finished = still;
    // Whether a frame has been drawn at the tray's real size (it is 0 × 0 until laid out).
    let drawn = false;
    const drawFirst = () => {
      if (drawn || element.clientWidth === 0 || element.clientHeight === 0) return;
      measure();
      if (still) placeInSlots();
      else scene.visible = false;
      render();
      drawn = true;
      ready.current();
    };
    const observer = new ResizeObserver(() => {
      measure();
      if (finished) {
        placeInSlots();
        render();
      }
      drawFirst();
    });
    observer.observe(element);
    drawFirst();
    if (still) return disposeAll;

    // Simulated only once the dice are thrown, when the board is laid out at its final size.
    let throws: ReturnType<typeof simulate>;
    let last = 0;
    let throwEnd = 0;
    let swaps: Quaternion[] = [];
    let order: number[] = [];
    let shoves: Shove[] = [];
    const prepareThrow = () => {
      measure();
      const from = seats();
      dice.forEach((die, seat) => {
        if (from[seat]) die.rest = restingOn(die.face, from[seat].up);
      });
      throws = simulate(from, halfW, halfH);
      last = throws.frames - 1;
      throwEnd = throws.frames * STEP * 1000;
      ({ order, shoves } = planPlacement(
        dice.map((_, seat) => throws.pose(seat, last).position),
        from.map((seat) => seat?.home ?? null),
        2 * CIRCUMRADIUS,
        halfW,
        halfH,
      ));
      swaps = dice.map((die, seat) => {
        // Whichever face ends up on top shows the result.
        const body = throws.pose(seat, last).quaternion;
        const height = (face: Face) => face.normal.clone().applyQuaternion(body).z;
        const upward = faces.reduce((best, face) => (height(face) > height(best) ? face : best));
        return faceSwap(die.face, upward);
      });
      scene.visible = true;
    };

    let startedAt: number | null = null;
    let reported = false;
    let lingering: number | undefined;
    const quaternion = new Quaternion();
    const position = new Vector3();
    renderer.setAnimationLoop((now) => {
      if (startedAt === null) {
        if (!drawn || !going.current) return;
        prepareThrow();
        startedAt = now + THROW_DELAY;
      }
      const elapsed = now - startedAt;
      if (elapsed < 0) return;
      if (!reported && elapsed >= throwEnd) {
        reported = true;
        settled.current(order);
      }
      const slots = seats();
      let placed = 0;
      dice.forEach((die, seat) => {
        const slot = slots[seat];
        const pickedUp = revealedAt.current[order.indexOf(seat)];
        const frame = Math.min(last, Math.floor(elapsed / 1000 / STEP));
        const from = throws.pose(seat, frame);
        // Slid aside (flat, without turning) whenever another die is put down where it lies.
        for (const shove of shoves) {
          const shovedAt = revealedAt.current[shove.step];
          if (shove.seat !== seat || shovedAt === undefined) continue;
          const eased = easeInOut(Math.min(1, (now - shovedAt) / PLACE_MS));
          from.position.set(from.position.x + (shove.to.x - from.position.x) * eased, from.position.y + (shove.to.y - from.position.y) * eased, from.position.z);
        }
        if (pickedUp === undefined || !slot) {
          place(die, from.position, quaternion.copy(from.quaternion).multiply(swaps[seat]));
          return;
        }
        const t = Math.min(1, (now - pickedUp) / PLACE_MS);
        if (t === 1) placed += 1;
        const eased = easeInOut(t);
        position.lerpVectors(from.position, slot.center, eased);
        // Lifted a little on the way, as if picked up and put down.
        position.z += Math.sin(Math.PI * t) * 1.2;
        quaternion.copy(from.quaternion).multiply(swaps[seat]).slerp(die.rest, eased);
        place(die, position, quaternion);
      });
      render();
      // Keep following the slots a little longer, while they finish sliding.
      if (placed === dice.length) {
        lingering ??= now;
        if (now - lingering > 300) {
          finished = true;
          renderer.setAnimationLoop(null);
        }
      }
    });
    return disposeAll;
  }, [webgl, rollKey, colorKey, still]);

  const dimKey = dimmed.map(Number).join("");
  useEffect(() => {
    dim.current?.(dimKey.split("").map((seat) => seat === "1"));
  }, [dimKey]);

  return webgl ? (
    <div className="dice-tray" ref={host} aria-hidden="true">
      <span className="dice-tray-marker" style={{ left: 0, top: 0 }} />
      <span className="dice-tray-marker" style={{ left: 100, top: 0 }} />
      <span className="dice-tray-marker" style={{ left: 0, top: 100 }} />
    </div>
  ) : null;
}

/**
 * Throws one die per seat from that player's edge across the board and records every step until all dice rest (or
 * MAX_THROW passes). The board's edges are walls; dice collide with each other.
 */
function simulate(seats: readonly (Seat | null)[], halfW: number, halfH: number) {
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
    // From the player's own edge (their "down"), toward the far side and a little toward the middle.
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

  const pose = (index: number, frame: number) => {
    const data = record[index];
    const offset = frame * 7;
    return {
      position: new Vector3(data[offset], data[offset + 1], data[offset + 2]),
      quaternion: new Quaternion(data[offset + 3], data[offset + 4], data[offset + 5], data[offset + 6]),
    };
  };
  return { frames, pose };
}
