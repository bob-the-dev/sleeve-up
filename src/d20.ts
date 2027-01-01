import {
  CanvasTexture,
  Color,
  EquirectangularReflectionMapping,
  IcosahedronGeometry,
  MeshPhysicalMaterial,
  NoColorSpace,
  Triangle,
  Vector3,
} from "three";

/** The d20's look and shape, shared by every 3D die. The die has circumradius 1 before rounding. */

const COLUMNS = 5;
const ROWS = 4;
const CELL = 256;
/** Faces are equilateral: a cell is as tall as the triangle, so the numbers are not stretched. */
const CELL_H = Math.round(CELL * Math.sqrt(3) / 2);
/** Distance from the center to a face: the die rests on the table this far below its center. */
export const INRADIUS = 0.7947;
/** Center to the farthest (rounded) corner, measured from `d20Geometry()`: the die is twice this across. */
export const CIRCUMRADIUS = 0.9145;
/** Each face is split into (DETAIL + 1)² triangles, so the rounded edges and corners are smooth. */
const DETAIL = 10;
/** How sharp the edges are: lower is rounder (a sphere at 1, the flat icosahedron at infinity). */
const SHARPNESS = 18;

export type Face = { normal: Vector3; up: Vector3; corners: [Vector3, Vector3, Vector3] };

/**
 * A d20 with rounded edges and corners, and one texture cell per face. Each face's first corner maps to the top of
 * its cell, so the number in the cell reads upright with that corner above it. Opposite faces add up to 21, like a
 * real d20.
 *
 * The surface is a smooth maximum over the 20 face planes: flat in the middle of each face, rounding off toward the
 * edges. A subdivided icosahedron keeps its triangles in face order, so each belongs to one numbered face.
 */
export function d20Geometry() {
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
  return { geometry, faces, values };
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

/**
 * The halo around a glowing number, in alpha: a wide, soft blur of the numbers, faded out well inside each face so it
 * never runs into the face's edges (where it would be cut off sharply).
 */
function haloTexture() {
  const canvas = atlasCanvas();
  const context = canvas.getContext("2d")!;
  context.filter = `blur(${0.05 * CELL}px)`;
  context.fillStyle = "#ffffff";
  drawNumbers(context);
  drawNumbers(context);
  const mask = atlasCanvas();
  const masking = mask.getContext("2d")!;
  for (let value = 1; value <= 20; value++) {
    const x = ((value - 1) % COLUMNS + 0.5) * CELL;
    const y = (Math.floor((value - 1) / COLUMNS) + 0.64) * CELL_H;
    // The face's inscribed circle (its centroid to an edge) is a third of the cell's height.
    const gradient = masking.createRadialGradient(x, y, 0, x, y, CELL_H / 3);
    gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
    gradient.addColorStop(0.5, "rgba(255, 255, 255, .75)");
    gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
    masking.fillStyle = gradient;
    masking.fillRect(x - CELL / 2, y - CELL_H, CELL, 2 * CELL_H);
  }
  context.filter = "none";
  context.globalCompositeOperation = "destination-in";
  context.drawImage(mask, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  return texture;
}

/** A soft studio to reflect: a dark room with a wide bright window and a few smaller lights, as an equirectangular map. */
export function studioTexture() {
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

/** The glow of the rolled number: warm gold, like the app's yellow. */
const GLOW_COLOR = new Color("#ffc94a");

type Glow = { value: number; amount: { value: number }; halo: CanvasTexture };

/**
 * Blots the die body with up to three extra colors using 3D noise on the die's own surface, and paints the numbers
 * black. The number `glow.value` glows (grooves and a soft halo) as strongly as `glow.amount`.
 */
function blotShader(material: MeshPhysicalMaterial, base: Color, blots: Color[], glow: Glow) {
  const padded = [...blots, ...Array(MAX_BLOTS).fill(base)].slice(0, MAX_BLOTS);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      dieBase: { value: base },
      dieBlots: { value: padded },
      dieBlotCount: { value: Math.min(blots.length, MAX_BLOTS) },
      dieGlowValue: { value: glow.value },
      dieGlow: glow.amount,
      dieGlowColor: { value: GLOW_COLOR },
      dieHalo: { value: glow.halo },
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
uniform float dieGlowValue;
uniform float dieGlow;
uniform vec3 dieGlowColor;
uniform sampler2D dieHalo;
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
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
// Each value has its own atlas cell: only the rolled number's cell glows.
float dieCellValue = floor((1.0 - vMapUv.y) * ${ROWS}.0) * ${COLUMNS}.0 + floor(vMapUv.x * ${COLUMNS}.0) + 1.0;
if (dieGlow > 0.0 && abs(dieCellValue - dieGlowValue) < 0.5) {
  float dieHaloLight = texture2D(dieHalo, vMapUv).a;
  float dieLit = dieEngraved * 2.2 + dieHaloLight * 0.85;
  totalEmissiveRadiance += dieGlowColor * dieGlow * dieLit;
}`,
      );
  };
  material.customProgramCacheKey = () => `d20-blots-${Math.min(blots.length, MAX_BLOTS)}`;
}

export function shadowTexture() {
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

/**
 * The die's material: the first color is the body, any others are blotted through it like a swirl die. Metallic with a
 * light clear coat; the numbers are black and etched in. `setGlow` lights up the number `glowValue` (0 is off, 1 full).
 */
export function d20Material(colors: readonly string[], glowValue = 0) {
  const [base, ...blots] = colors.map((hex) => new Color(hex));
  const surface = surfaceTexture();
  const engraving = engravingTexture();
  const halo = haloTexture();
  const amount = { value: 0 };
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
  blotShader(material, base, blots, { value: glowValue, amount, halo });
  const setGlow = (glow: number) => {
    amount.value = glow;
  };
  const dispose = () => {
    material.dispose();
    surface.dispose();
    engraving.dispose();
    halo.dispose();
  };
  return { material, dispose, setGlow };
}

/** The flat icosahedron as unique corners and outward (counter-clockwise) faces, for collision shapes. */
export function icosahedronHull() {
  const geometry = new IcosahedronGeometry(1, 0);
  const position = geometry.getAttribute("position");
  const vertices: Vector3[] = [];
  const faces: number[][] = [];
  for (let face = 0; face < position.count / 3; face++) {
    faces.push([0, 1, 2].map((corner) => {
      const point = new Vector3().fromBufferAttribute(position, face * 3 + corner);
      let index = vertices.findIndex((vertex) => vertex.distanceToSquared(point) < 1e-6);
      if (index < 0) index = vertices.push(point) - 1;
      return index;
    }));
  }
  geometry.dispose();
  return { vertices, faces };
}
