import { useEffect, useRef, useState } from "react";
import {
  AmbientLight,
  CanvasTexture,
  Color,
  DirectionalLight,
  EquirectangularReflectionMapping,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  NoColorSpace,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  Triangle,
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
  /**
   * The die's body (#rrggbb): the first color is the base, any others are blotted through it like a swirl die,
   * continuously across the faces.
   */
  colors: readonly string[];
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
/** Each face is split into (DETAIL + 1)² triangles, so the rounded edges and corners are smooth. */
const DETAIL = 10;
/** How sharp the edges are: lower is rounder (a sphere at 1, the flat icosahedron at infinity). */
const SHARPNESS = 11;

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

type Face = { normal: Vector3; up: Vector3; corners: [Vector3, Vector3, Vector3] };

/**
 * A d20 with rounded edges and corners, and one texture cell per face. Each face's first corner maps to the top of
 * its cell, so the number in the cell reads upright with that corner above it. Opposite faces add up to 21, like a
 * real d20.
 *
 * The surface is a smooth maximum over the 20 face planes: flat in the middle of each face, rounding off toward the
 * edges. A subdivided icosahedron keeps its triangles in face order, so each belongs to one numbered face.
 */
function d20Geometry() {
  const flat = new IcosahedronGeometry(1, 0);
  const flatPosition = flat.getAttribute("position");
  const faces: Face[] = [];
  for (let face = 0; face < flatPosition.count / 3; face++) {
    const [a, b, c] = [0, 1, 2].map((corner) => new Vector3().fromBufferAttribute(flatPosition, face * 3 + corner));
    const center = a.clone().add(b).add(c).divideScalar(3);
    faces.push({ normal: center.clone().normalize(), up: a.clone().sub(center).normalize(), corners: [a, b, c] });
  }
  flat.dispose();
  const values: number[] = Array(faces.length).fill(0);
  let next = 1;
  faces.forEach((face, index) => {
    if (values[index]) return;
    const opposite = faces.findIndex((other) => other.normal.dot(face.normal) < -0.99);
    values[index] = next;
    values[opposite] = 21 - next;
    next += 1;
  });

  const geometry = new IcosahedronGeometry(1, DETAIL);
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");
  const perFace = (DETAIL + 1) ** 2;
  const direction = new Vector3();
  const onFace = new Vector3();
  const weights = new Vector3();
  const gradient = new Vector3();
  for (let vertex = 0; vertex < position.count; vertex++) {
    const index = Math.floor(vertex / 3 / perFace);
    const face = faces[index];
    direction.fromBufferAttribute(position, vertex).normalize();

    // The texture: where this direction meets the flat face, in that face's cell.
    onFace.copy(direction).multiplyScalar(INRADIUS / direction.dot(face.normal));
    Triangle.getBarycoord(onFace, ...face.corners, weights);
    const value = values[index];
    const left = ((value - 1) % COLUMNS) / COLUMNS;
    const right = left + 1 / COLUMNS;
    const top = 1 - Math.floor((value - 1) / COLUMNS) / ROWS;
    const bottom = top - 1 / ROWS;
    uv.setXY(
      vertex,
      weights.x * (left + right) / 2 + weights.y * left + weights.z * right,
      weights.x * top + (weights.y + weights.z) * bottom,
    );

    // The surface: the p-norm of the distances to the face planes equals the inradius. Its gradient is the normal.
    let sum = 0;
    gradient.set(0, 0, 0);
    for (const other of faces) {
      const reach = Math.max(0, direction.dot(other.normal)) / INRADIUS;
      sum += reach ** SHARPNESS;
      gradient.addScaledVector(other.normal, reach ** (SHARPNESS - 1));
    }
    const radius = sum ** (-1 / SHARPNESS);
    position.setXYZ(vertex, direction.x * radius, direction.y * radius, direction.z * radius);
    gradient.normalize();
    normal.setXYZ(vertex, gradient.x, gradient.y, gradient.z);
  }
  position.needsUpdate = normal.needsUpdate = uv.needsUpdate = true;
  geometry.computeBoundingSphere();
  const faceOf = (value: number) => faces[values.indexOf(value)];
  return { geometry, faceOf };
}

/** Draws every face's number in its cell. */
function drawNumbers(context: CanvasRenderingContext2D) {
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (let value = 1; value <= 20; value++) {
    const x = ((value - 1) % COLUMNS + 0.5) * CELL;
    // The face's centroid sits two thirds down its cell.
    const y = (Math.floor((value - 1) / COLUMNS) + 0.64) * CELL_H;
    context.font = `700 ${value === 20 || value === 1 ? 0.42 * CELL : 0.38 * CELL}px Blinker, Roboto, system-ui, sans-serif`;
    context.fillText(String(value), x, y);
    if (value === 6 || value === 9) context.fillRect(x - 0.09 * CELL, y + 0.16 * CELL, 0.18 * CELL, 0.03 * CELL);
  }
}

const atlasCanvas = () => {
  const canvas = document.createElement("canvas");
  canvas.width = COLUMNS * CELL;
  canvas.height = ROWS * CELL_H;
  return canvas;
};

/**
 * The surface, as linear data. Red: 1 in the engraved numbers (painted black). Green: roughness (polished metal
 * outside, rough paint inside). Blue: metalness (metal outside, none inside).
 */
function surfaceTexture() {
  const canvas = atlasCanvas();
  const context = canvas.getContext("2d")!;
  context.fillStyle = "rgb(0, 72, 255)";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "rgb(255, 230, 0)";
  drawNumbers(context);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** The engraving's depth: white surface, black grooves, softened so the grooves have sloped walls. */
function engravingTexture() {
  const canvas = atlasCanvas();
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.filter = `blur(${0.012 * CELL}px)`;
  context.fillStyle = "#000000";
  drawNumbers(context);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A soft studio to reflect: a dark room with a wide bright window and a few smaller lights, as an equirectangular map. */
function studioTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext("2d")!;
  const sky = context.createLinearGradient(0, 0, 0, 256);
  sky.addColorStop(0, "#7a7d80");
  sky.addColorStop(0.5, "#3a3c3e");
  sky.addColorStop(1, "#141516");
  context.fillStyle = sky;
  context.fillRect(0, 0, 512, 256);
  const light = (x: number, y: number, w: number, h: number, alpha: number) => {
    context.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    context.filter = "blur(6px)";
    context.fillRect(x, y, w, h);
  };
  light(150, 40, 160, 60, 1);
  light(380, 70, 50, 90, 0.8);
  light(20, 90, 40, 40, 0.6);
  const texture = new CanvasTexture(canvas);
  texture.mapping = EquirectangularReflectionMapping;
  return texture;
}

const MAX_BLOTS = 3;

/** Blots the die body with up to three extra colors using 3D noise on the die's own surface, and paints the numbers black. */
function blotShader(material: MeshPhysicalMaterial, base: Color, blots: Color[]) {
  const padded = [...blots, ...Array(MAX_BLOTS).fill(base)].slice(0, MAX_BLOTS);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      dieBase: { value: base },
      dieBlots: { value: padded },
      dieBlotCount: { value: Math.min(blots.length, MAX_BLOTS) },
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vDiePosition;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvDiePosition = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vDiePosition;
uniform vec3 dieBase;
uniform vec3 dieBlots[${MAX_BLOTS}];
uniform int dieBlotCount;
float dieHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float dieNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(dieHash(i), dieHash(i + vec3(1, 0, 0)), f.x), mix(dieHash(i + vec3(0, 1, 0)), dieHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(dieHash(i + vec3(0, 0, 1)), dieHash(i + vec3(1, 0, 1)), f.x), mix(dieHash(i + vec3(0, 1, 1)), dieHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float dieFbm(vec3 p) {
  return 0.6 * dieNoise(p) + 0.28 * dieNoise(p * 2.1) + 0.12 * dieNoise(p * 4.3);
}`,
      )
      .replace(
        "#include <map_fragment>",
        `vec3 dieColor = dieBase;
for (int i = 0; i < ${MAX_BLOTS}; i++) {
  if (i >= dieBlotCount) break;
  vec3 p = vDiePosition * 1.25 + vec3(float(i) * 7.3, float(i) * 3.1, float(i) * 5.7);
  // Warp the lookup a little so blots swirl instead of forming round spots.
  p += 0.7 * vec3(dieNoise(p + 11.0), dieNoise(p + 23.0), dieNoise(p + 37.0));
  float blot = smoothstep(0.5, 0.56, dieFbm(p));
  dieColor = mix(dieColor, dieBlots[i], blot);
}
float dieEngraved = texture2D(map, vMapUv).r;
diffuseColor.rgb *= mix(dieColor, vec3(0.015), dieEngraved);`,
      );
  };
  material.customProgramCacheKey = () => `d20-blots-${Math.min(blots.length, MAX_BLOTS)}`;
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
export default function D20Die3D({ value, delay, duration, still, colors }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [webgl] = useState(hasWebGL);
  const colorKey = colors.join(" ");

  useEffect(() => {
    const element = host.current;
    if (!webgl || !element) return;

    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    element.appendChild(renderer.domElement);
    const scene = new Scene();
    const camera = new PerspectiveCamera(FOV, 1, 0.1, 40);
    camera.position.z = VIEW_HALF / Math.tan((FOV / 2) * (Math.PI / 180));
    const studio = studioTexture();
    scene.environment = studio;
    const light = new DirectionalLight(0xffffff, 2);
    light.position.set(-2, 3, 5);
    scene.add(light, new AmbientLight(0xffffff, 0.5));

    const { geometry, faceOf } = d20Geometry();
    const [base, ...blots] = colorKey.split(" ").map((hex) => new Color(hex));
    const surface = surfaceTexture();
    const engraving = engravingTexture();
    const material = new MeshPhysicalMaterial({
      map: surface,
      roughness: 1,
      roughnessMap: surface,
      metalness: 0.75,
      metalnessMap: surface,
      bumpMap: engraving,
      bumpScale: 3,
      clearcoat: 0.5,
      clearcoatRoughness: 0.15,
      envMapIntensity: 1.6,
    });
    blotShader(material, base, blots);
    const die = new Mesh(geometry, material);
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
      for (const disposable of [geometry, material, surface, engraving, studio, shadowMap, shadowMaterial, shadowGeometry]) disposable.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [webgl, value, delay, duration, still, colorKey]);

  return webgl ? <div className="roll-die" ref={host} aria-hidden="true" /> : null;
}
