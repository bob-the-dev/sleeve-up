import { useEffect, useRef, useState } from "react";
import {
  AmbientLight,
  CanvasTexture,
  Color,
  DirectionalLight,
  EdgesGeometry,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { hasWebGL } from "./webgl";

type Props = {
  /** The face that ends up on top. */
  value: number;
  /** Milliseconds after mounting before the die is thrown. */
  delay: number;
  /** How long the throw takes, from leaving the player's hand to resting on its result (ms). */
  duration: number;
  /** Reduced motion: the die lies still on its result from the start. */
  still: boolean;
  /** The die's body: the player's tile color (#rrggbb). */
  color: string;
  /** The numbers: the tile's contrasting text color (#rrggbb). */
  ink: string;
};

const FOV = 30;
/** The canvas is three times the die box, so the throw has room around the resting die (radius 1). */
const VIEW_HALF = 3;
const COLUMNS = 5;
const ROWS = 4;
const CELL = 256;
/** Faces are equilateral: a cell is as tall as the triangle, so the numbers are not stretched. */
const CELL_H = Math.round(CELL * Math.sqrt(3) / 2);
/** Distance from the center to a face: the die rests on the table this far below its center. */
const INRADIUS = 0.7947;

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

type Face = { normal: Vector3; up: Vector3 };

/**
 * A flat-faced icosahedron with one texture cell per face. Each face's first corner maps to the top of its cell,
 * so the number in the cell reads upright with that corner above it. Opposite faces add up to 21, like a real d20.
 */
function d20Geometry() {
  const geometry = new IcosahedronGeometry(1, 0);
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  const faces: Face[] = [];
  for (let face = 0; face < position.count / 3; face++) {
    const [a, b, c] = [0, 1, 2].map((corner) => new Vector3().fromBufferAttribute(position, face * 3 + corner));
    const center = a.clone().add(b).add(c).divideScalar(3);
    faces.push({ normal: center.clone().normalize(), up: a.clone().sub(center).normalize() });
  }
  const values: number[] = Array(faces.length).fill(0);
  let next = 1;
  faces.forEach((face, index) => {
    if (values[index]) return;
    const opposite = faces.findIndex((other) => other.normal.dot(face.normal) < -0.99);
    values[index] = next;
    values[opposite] = 21 - next;
    next += 1;
  });
  values.forEach((value, face) => {
    const column = (value - 1) % COLUMNS;
    const row = Math.floor((value - 1) / COLUMNS);
    const left = column / COLUMNS;
    const right = (column + 1) / COLUMNS;
    const top = 1 - row / ROWS;
    const bottom = 1 - (row + 1) / ROWS;
    uv.setXY(face * 3, (left + right) / 2, top);
    uv.setXY(face * 3 + 1, left, bottom);
    uv.setXY(face * 3 + 2, right, bottom);
  });
  uv.needsUpdate = true;
  const faceOf = (value: number) => faces[values.indexOf(value)];
  return { geometry, faceOf };
}

function numbersTexture(color: string, ink: string) {
  const canvas = document.createElement("canvas");
  canvas.width = COLUMNS * CELL;
  canvas.height = ROWS * CELL_H;
  const context = canvas.getContext("2d")!;
  context.fillStyle = color;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = ink;
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (let value = 1; value <= 20; value++) {
    const x = ((value - 1) % COLUMNS + 0.5) * CELL;
    // The face's centroid sits two thirds down its cell.
    const y = (Math.floor((value - 1) / COLUMNS) + 0.64) * CELL_H;
    context.font = `700 ${value === 20 || value === 1 ? 0.44 * CELL : 0.4 * CELL}px Blinker, Roboto, system-ui, sans-serif`;
    context.fillText(String(value), x, y);
    if (value === 6 || value === 9) context.fillRect(x - 0.09 * CELL, y + 0.17 * CELL, 0.18 * CELL, 0.03 * CELL);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function shadowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(0, 0, 0, .55)");
  gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  return new CanvasTexture(canvas);
}

/** The rotation that turns the result face toward the viewer, with its number upright and a slight natural twist. */
function restingRotation(face: Face) {
  const right = new Vector3().crossVectors(face.up, face.normal);
  const basis = new Matrix4().makeBasis(right, face.up, face.normal).transpose();
  const twist = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (Math.random() - 0.5) * 0.6);
  return twist.multiply(new Quaternion().setFromRotationMatrix(basis));
}

/**
 * A d20 thrown onto the player's area: it flies in from the player's side, tumbles and bounces, and comes to rest
 * on the given result. The result is decided beforehand; the throw only shows it.
 */
export default function D20Die3D({ value, delay, duration, still, color, ink }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [webgl] = useState(hasWebGL);

  useEffect(() => {
    const element = host.current;
    if (!webgl || !element) return;

    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    element.appendChild(renderer.domElement);
    const scene = new Scene();
    const camera = new PerspectiveCamera(FOV, 1, 0.1, 40);
    camera.position.z = VIEW_HALF / Math.tan((FOV / 2) * (Math.PI / 180));
    const light = new DirectionalLight(0xffffff, 2.2);
    light.position.set(-2, 3, 5);
    scene.add(light, new AmbientLight(0xffffff, 1.1));

    const { geometry, faceOf } = d20Geometry();
    const numbers = numbersTexture(color, ink);
    const material = new MeshStandardMaterial({ map: numbers, roughness: 0.35, metalness: 0, flatShading: true });
    const die = new Mesh(geometry, material);
    const edges = new EdgesGeometry(geometry);
    // Darker edges keep the die apart from a tile of the same color.
    const edgeMaterial = new LineBasicMaterial({ color: new Color(color).multiplyScalar(0.35) });
    die.add(new LineSegments(edges, edgeMaterial));
    const shadowMap = shadowTexture();
    const shadowMaterial = new MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false });
    const shadowGeometry = new PlaneGeometry(2.4, 2.4);
    const shadow = new Mesh(shadowGeometry, shadowMaterial);
    shadow.position.z = -INRADIUS;
    scene.add(shadow, die);

    const rest = restingRotation(faceOf(value));
    const spinAxis = new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    const spinAngle = Math.PI * (4 + Math.random() * 2);
    const fromX = (Math.random() - 0.5) * 1.6;
    const spin = new Quaternion();

    /** Places the die at a point of its throw, from 0 (leaving the hand) to 1 (at rest). */
    const place = (t: number) => {
      const eased = easeOutCubic(t);
      // Three bounces, each lower than the last; the height is toward the viewer.
      const height = 2.2 * (1 - t) ** 2 * Math.abs(Math.cos(Math.PI * 3 * t ** 0.85));
      die.position.set(fromX * (1 - eased), -1.6 * (1 - eased), height);
      spin.setFromAxisAngle(spinAxis, spinAngle * (1 - eased));
      die.quaternion.copy(rest).multiply(spin);
      shadow.position.x = die.position.x + height * 0.15;
      shadow.position.y = die.position.y - height * 0.2;
      shadow.scale.setScalar(1 + height * 0.35);
      shadowMaterial.opacity = 1 / (1 + height * 0.8);
    };

    const render = () => renderer.render(scene, camera);
    const resize = () => {
      // The canvas is three times the die's box (see .roll-die canvas).
      const width = element.clientWidth * 3;
      const height = element.clientHeight * 3;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      render();
    };

    let done = still;
    if (still) place(1);
    else die.visible = shadow.visible = false;
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();

    if (!still) {
      const startedAt = performance.now() + delay;
      renderer.setAnimationLoop((now) => {
        if (now < startedAt) return;
        die.visible = shadow.visible = true;
        const t = Math.min(1, (now - startedAt) / duration);
        place(t);
        render();
        if (t === 1 && !done) {
          done = true;
          renderer.setAnimationLoop(null);
        }
      });
    }

    return () => {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      for (const disposable of [geometry, material, numbers, edges, edgeMaterial, shadowMap, shadowMaterial, shadowGeometry]) disposable.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [webgl, value, delay, duration, still, color, ink]);

  return webgl ? <div className="roll-die" ref={host} aria-hidden="true" /> : null;
}
