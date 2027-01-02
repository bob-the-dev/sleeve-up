import { type MouseEventHandler, useEffect, useRef, useState } from "react";
import {
  AdditiveBlending,
  AmbientLight,
  CanvasTexture,
  ClampToEdgeWrapping,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  Shape,
  ShapeGeometry,
  type Texture,
  TextureLoader,
  Vector3,
  WebGLRenderer,
} from "three";
import { hasWebGL } from "./webgl";
import type { Commander } from "./scryfall";
import { CARD_H, CARD_W, SLEEVE_H, SLEEVE_W, sleeveSlip } from "./sleeve";

export type CommanderCardProps = {
  playerName: string;
  commander: Commander | null;
  /** Reduced motion: a still, face-up card. */
  still: boolean;
  /**
   * roll: face up (once its image is in), swaying a little, with room to sway around it (the card on the table).
   * zoom: face up from the start, swaying a little, nearly filling its box (the enlarged card).
   */
  variant?: "roll" | "zoom";
  /** Lying on the table (in game): the sway eases out until the card lies flat and still, and drawing stops. */
  resting?: boolean;
  className?: string;
  /** Called once the card has been drawn face up (or, without WebGL, once mounted). */
  onReady?: () => void;
  /** Show the back face of a double-faced card: the sleeved card spins round and comes back with it. */
  showBack?: boolean;
  /** Draws this many times sharper, for a card scaled up on screen (the table card lifted into the enlarged view). */
  resolution?: number;
  onClick?: MouseEventHandler<HTMLDivElement>;
};

/** How much of the box the card may use (height, width), leaving room for the sway. */
const FIT = { roll: [1.04, 1.06], zoom: [1.06, 1.12] } as const;
/** Sway amplitude per variant. */
const SWAY = { roll: 0.25, zoom: 0.35 } as const;
/** How long a card takes to settle flat once it rests (ms). */
const SETTLE_MS = 1200;

const CORNER = 3.2 / 88;
/** The sleeve's corners are only just rounded (1 mm), well outside the card's. */
const SLEEVE_CORNER = 1 / 88;
const THICKNESS = 0.012;
/** Gap between the card and each sleeve layer. */
const SLEEVE_GAP = 0.003;
const SLEEVE_DEPTH = THICKNESS + 2 * SLEEVE_GAP;
/** A full turn to change faces; the art swaps while the sleeve's back faces the viewer. */
const TURN_MS = 800;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const FOV = 30;
const KEY = 1.4;
const KEY_POSITION = new Vector3(1.5, 2, 3);

function roundedRect(w: number, h: number, r: number) {
  const x = -w / 2,
    y = -h / 2;
  const shape = new Shape();
  if (r === 0) {
    shape.moveTo(x, y);
    shape.lineTo(x + w, y);
    shape.lineTo(x + w, y + h);
    shape.lineTo(x, y + h);
    shape.lineTo(x, y);
  } else {
    shape.moveTo(x + r, y);
    shape.lineTo(x + w - r, y);
    shape.quadraticCurveTo(x + w, y, x + w, y + r);
    shape.lineTo(x + w, y + h - r);
    shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    shape.lineTo(x + r, y + h);
    shape.quadraticCurveTo(x, y + h, x, y + h - r);
    shape.lineTo(x, y + r);
    shape.quadraticCurveTo(x, y, x + r, y);
  }
  return shape;
}

/** A flat face whose UVs span the whole w × h rectangle. */
function faceGeometry(shape: Shape, w: number, h: number) {
  const geometry = new ShapeGeometry(shape, 12);
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (position.getX(i) + w / 2) / w, (position.getY(i) + h / 2) / h);
  }
  return geometry;
}

/** The Sleeve Up sleeve back: the app's black with thin diagonal lines, a yellow frame and the wordmark. */
function cardBackTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 504;
  canvas.height = 704;
  const ctx = canvas.getContext("2d")!;
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--yellow").trim();
  ctx.fillStyle = "#111314";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "rgba(182, 191, 193, 0.14)";
  ctx.lineWidth = 2;
  for (let i = -canvas.height; i < canvas.width; i += 18) {
    ctx.beginPath();
    ctx.moveTo(i, canvas.height);
    ctx.lineTo(i + canvas.height, 0);
    ctx.stroke();
  }
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(30, 30, canvas.width - 60, canvas.height - 60, 18);
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = accent;
  ctx.font = "700 64px Roboto, system-ui, sans-serif";
  ctx.fillText("✦", canvas.width / 2, canvas.height / 2 - 110);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 72px Roboto, system-ui, sans-serif";
  ctx.letterSpacing = "10px";
  ctx.fillText("SLEEVE", canvas.width / 2 + 5, canvas.height / 2);
  ctx.fillText("UP", canvas.width / 2 + 5, canvas.height / 2 + 86);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/**
 * A soft diagonal band of light on black: the sleeve's reflection, slid across it as the card tilts.
 * Added on top of the sleeve, and used as the mask that makes the scuffs glint where the light is.
 */
function sheenTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createLinearGradient(0, 256, 256, 0);
  gradient.addColorStop(0, "rgb(0,0,0)");
  gradient.addColorStop(0.36, "rgb(10,10,10)");
  gradient.addColorStop(0.5, "rgb(255,255,255)");
  gradient.addColorStop(0.64, "rgb(10,10,10)");
  gradient.addColorStop(1, "rgb(0,0,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  // Show half the band at a time so it can slide in from a corner.
  texture.repeat.set(0.5, 0.5);
  return texture;
}

/**
 * Wear on the sleeve's front, different for every sleeve: fine scratches (denser near the edges,
 * where shuffling scuffs a sleeve), a few long scuffs and faint smudges. White on transparent.
 */
function scuffCanvas() {
  const canvas = document.createElement("canvas");
  // High resolution, so the scratches stay hairline thin on the enlarged card.
  canvas.width = 1024;
  canvas.height = 1412;
  const ctx = canvas.getContext("2d")!;
  const { width, height } = canvas;
  const rand = (min: number, max: number) => min + Math.random() * (max - min);
  // Pushes a random coordinate toward the nearest edge.
  const edgeBiased = (size: number) => {
    const t = Math.random();
    const biased = t < 0.5 ? 0.5 * (2 * t) ** 2.2 : 1 - 0.5 * (2 - 2 * t) ** 2.2;
    return biased * size;
  };
  ctx.lineCap = "round";
  // Scratches mostly follow a couple of directions, like a sleeve sliding in and out of a deck.
  const directions = [rand(-0.3, 0.3), Math.PI / 2 + rand(-0.3, 0.3), rand(0, Math.PI)];
  for (let i = 0; i < 90; i++) {
    const x = Math.random() < 0.6 ? edgeBiased(width) : rand(0, width);
    const y = Math.random() < 0.6 ? edgeBiased(height) : rand(0, height);
    const angle = directions[i % 3] + rand(-0.15, 0.15);
    const length = rand(6, 40);
    ctx.strokeStyle = `rgba(255,255,255,${rand(0.06, 0.22)})`;
    ctx.lineWidth = rand(0.5, 0.9);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(angle) * length * 0.5 + rand(-2, 2),
      y + Math.sin(angle) * length * 0.5 + rand(-2, 2),
      x + Math.cos(angle) * length,
      y + Math.sin(angle) * length,
    );
    ctx.stroke();
  }
  for (let i = 0; i < 2; i++) {
    const x = rand(0, width);
    const y = rand(0, height);
    const angle = rand(0, Math.PI);
    const length = rand(160, 420);
    ctx.strokeStyle = `rgba(255,255,255,${rand(0.05, 0.1)})`;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + rand(-60, 60), y + rand(-60, 60), x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    ctx.stroke();
  }
  for (let i = 0; i < 2; i++) {
    const x = rand(0, width);
    const y = rand(0, height);
    const radius = rand(60, 160);
    const smudge = ctx.createRadialGradient(x, y, 0, x, y, radius);
    smudge.addColorStop(0, "rgba(255,255,255,0.035)");
    smudge.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = smudge;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  return canvas;
}

/** The scuffs as a roughness map: worn spots are rougher, so the sleeve's highlight breaks up on them. */
function roughnessCanvas(scuffs: HTMLCanvasElement) {
  const canvas = document.createElement("canvas");
  canvas.width = scuffs.width;
  canvas.height = scuffs.height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgb(90,90,90)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(scuffs, 0, 0);
  return canvas;
}


/**
 * A sleeved commander card rendered in WebGL: it lies face down, flips face up once its image has loaded,
 * and then sways gently. The sleeve has a matte, translucent front that catches soft reflections and an
 * opaque Sleeve Up back (also all that players without a commander show).
 */
export default function CommanderCard3D({
  playerName,
  commander,
  still,
  variant = "roll",
  className = "commander-3d",
  onReady,
  showBack = false,
  resting = false,
  resolution = 1,
  onClick,
}: CommanderCardProps) {
  const host = useRef<HTMLDivElement>(null);
  const readyCallback = useRef(onReady);
  const showBackRef = useRef(showBack);
  const restingRef = useRef(resting);
  /** Lays a still card flat, or wakes a settled one to ease into its new pose. */
  const rest = useRef<(() => void) | null>(null);
  /** Shows the wanted face: straight away for a still card, otherwise by turning the card round. */
  const showFace = useRef<(() => void) | null>(null);
  /** Loads a double-faced card's back face once it is known, without rebuilding the card. */
  const loadBack = useRef<((url: string | null) => void) | null>(null);
  const resolutionRef = useRef(resolution);
  /** Redraws at the current layout size and resolution. */
  const refit = useRef<(() => void) | null>(null);
  useEffect(() => {
    readyCallback.current = onReady;
    showBackRef.current = showBack;
  });
  useEffect(() => {
    restingRef.current = resting;
    rest.current?.();
  }, [resting]);
  useEffect(() => {
    showFace.current?.();
  }, [showBack]);
  useEffect(() => {
    resolutionRef.current = resolution;
    refit.current?.();
  }, [resolution]);
  const [webgl, setWebgl] = useState(hasWebGL);
  const label = commander
    ? `${playerName}'s commander: ${commander.name}`
    : `${playerName} has no commander`;
  const imageUrl = commander?.imageUrl ?? null;
  const backImageUrl = commander?.backImageUrl ?? null;
  const backUrlRef = useRef(backImageUrl);
  useEffect(() => {
    backUrlRef.current = backImageUrl;
    loadBack.current?.(backImageUrl);
  }, [backImageUrl]);

  useEffect(() => {
    const element = host.current;
    if (!webgl || !element) {
      readyCallback.current?.();
      return;
    }

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      // No context to be had (e.g. too many in use): show the flat card instead. Creating the renderer is the external
      // system this effect syncs with, so its failure can only be learned here.
      // eslint-disable-next-line react/set-state-in-effect
      setWebgl(false);
      return;
    }
    const pixelRatio = () => Math.min(4, Math.min(window.devicePixelRatio, 2) * resolutionRef.current);
    renderer.setPixelRatio(pixelRatio());
    element.appendChild(renderer.domElement);

    const scene = new Scene();
    const camera = new PerspectiveCamera(FOV, 1, 0.1, 20);
    // Lambert shading divides by π: ambient plus the key light's share on a face-on card add up to π, so the art
    // shows its own colors instead of being dimmed (tilting away from the light still shades it a little).
    const light = new DirectionalLight(0xffffff, KEY);
    light.position.copy(KEY_POSITION);
    scene.add(light, new AmbientLight(0xffffff, Math.PI - KEY * KEY_POSITION.clone().normalize().z));

    const shape = roundedRect(CARD_W, CARD_H, CORNER);
    const sleeveShape = roundedRect(SLEEVE_W, SLEEVE_H, SLEEVE_CORNER);
    const backTexture = cardBackTexture();
    const frontMaterial = new MeshStandardMaterial({
      color: 0x111314,
      // Non-metallic and fairly rough, so no colored tint or broad white sheen washes out the art.
      roughness: 0.6,
      metalness: 0,
    });
    // The card's own back is never seen through the opaque sleeve back.
    const backMaterial = new MeshStandardMaterial({ color: 0x111314, roughness: 0.8 });
    // Both sides of the sleeve back show the design: outside when face down, inside as the dark rim around the card.
    const sleeveBackMaterial = new MeshStandardMaterial({
      map: backTexture,
      roughness: 0.55,
      side: DoubleSide,
    });
    // Matte: a faint frost with soft specular highlights from the light.
    const scuffs = scuffCanvas();
    const scuffTexture = new CanvasTexture(scuffs);
    scuffTexture.colorSpace = SRGBColorSpace;
    const roughnessTexture = new CanvasTexture(roughnessCanvas(scuffs));
    const sleeveFrontMaterial = new MeshPhysicalMaterial({
      roughnessMap: roughnessTexture,
      color: 0xffffff,
      transparent: true,
      opacity: 0.03,
      roughness: 0.45,
      metalness: 0,
      clearcoat: 0.3,
      clearcoatRoughness: 0.55,
      depthWrite: false,
    });
    const sheen = sheenTexture();
    const sheenMaterial = new MeshBasicMaterial({
      map: sheen,
      transparent: true,
      opacity: 0.12,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    // The scuffs are faintly visible everywhere…
    const scuffMaterial = new MeshBasicMaterial({
      map: scuffTexture,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    });
    // …and light up where the reflection passes over them.
    const glintMaterial = new MeshBasicMaterial({
      map: scuffTexture,
      alphaMap: sheen,
      transparent: true,
      opacity: 0.45,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const sleeveEdgeMaterial = new MeshStandardMaterial({
      color: 0x16181a,
      transparent: true,
      opacity: 0.75,
      roughness: 0.6,
    });
    const edgeMaterial = new MeshStandardMaterial({
      color: 0x1b1d1e,
      roughness: 0.8,
    });
    const hiddenMaterial = new MeshBasicMaterial({ visible: false });
    const cardFace = faceGeometry(shape, CARD_W, CARD_H);
    const sleeveFace = faceGeometry(sleeveShape, SLEEVE_W, SLEEVE_H);
    const sleeveEdgeGeometry = new ExtrudeGeometry(sleeveShape, {
      depth: SLEEVE_DEPTH,
      bevelEnabled: false,
      curveSegments: 12,
    });
    sleeveEdgeGeometry.translate(0, 0, -SLEEVE_DEPTH / 2);
    const edgeGeometry = new ExtrudeGeometry(shape, {
      depth: THICKNESS,
      bevelEnabled: false,
      curveSegments: 12,
    });
    edgeGeometry.translate(0, 0, -THICKNESS / 2);

    const card = new Group();
    // The card itself, slipped a little inside the sleeve.
    const body = new Group();
    const slip = sleeveSlip();
    body.position.set(slip.x, slip.y, 0);
    body.rotation.z = slip.angle;
    const front = new Mesh(cardFace, frontMaterial);
    front.position.z = THICKNESS / 2 + 0.0005;
    const back = new Mesh(cardFace, backMaterial);
    back.rotation.y = Math.PI;
    back.position.z = -THICKNESS / 2 - 0.0005;
    const sleeveFront = new Mesh(sleeveFace, sleeveFrontMaterial);
    sleeveFront.position.z = SLEEVE_DEPTH / 2 + 0.0005;
    // Drawn after the card so the card shows through it.
    sleeveFront.renderOrder = 1;
    const sleeveBack = new Mesh(sleeveFace, sleeveBackMaterial);
    sleeveBack.rotation.y = Math.PI;
    sleeveBack.position.z = -SLEEVE_DEPTH / 2 - 0.0005;
    const sleeveSheen = new Mesh(sleeveFace, sheenMaterial);
    sleeveSheen.position.z = SLEEVE_DEPTH / 2 + 0.001;
    sleeveSheen.renderOrder = 2;
    const sleeveScuffs = new Mesh(sleeveFace, scuffMaterial);
    sleeveScuffs.position.z = SLEEVE_DEPTH / 2 + 0.0008;
    sleeveScuffs.renderOrder = 2;
    const sleeveGlint = new Mesh(sleeveFace, glintMaterial);
    sleeveGlint.position.z = SLEEVE_DEPTH / 2 + 0.0012;
    sleeveGlint.renderOrder = 3;
    // Slides the reflection with the card's tilt (both in radians, small).
    const placeSheen = () => {
      sheen.offset.set(
        0.25 - card.rotation.y * 0.9,
        0.25 + card.rotation.x * 0.9,
      );
    };
    body.add(front, back, new Mesh(edgeGeometry, [hiddenMaterial, edgeMaterial]));
    card.add(
      body,
      sleeveScuffs,
      sleeveSheen,
      sleeveGlint,
      sleeveBack,
      new Mesh(sleeveEdgeGeometry, [hiddenMaterial, sleeveEdgeMaterial]),
      sleeveFront,
    );
    scene.add(card);

    let frontTexture: Texture | null = null;
    let backFaceTexture: Texture | null = null;
    /** The face on the card now, and the turn that brings the wanted one round. */
    let shownBack = false;
    let turn: { start: number; toBack: boolean } | null = null;
    const putFace = (back: boolean) => {
      const texture = back ? backFaceTexture : frontTexture;
      if (!texture) return false;
      shownBack = back;
      frontMaterial.map = texture;
      frontMaterial.needsUpdate = true;
      return true;
    };
    let loadedAt: number | null = null;
    const startedAt = performance.now();
    let disposed = false;
    const isStill = still;
    const [fitH, fitW] = FIT[variant];
    const sway = SWAY[variant];
    let ready = false;
    const render = () => {
      placeSheen();
      renderer.render(scene, camera);
      if (!ready && (!imageUrl || loadedAt !== null)) {
        ready = true;
        readyCallback.current?.();
      }
    };

    if (imageUrl) {
      new TextureLoader().load(imageUrl, (texture) => {
        if (disposed) return texture.dispose();
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        frontTexture = texture;
        frontMaterial.map = texture;
        frontMaterial.color.set(0xffffff);
        frontMaterial.needsUpdate = true;
        loadedAt = performance.now();
        if (isStill) render();
      });
    }
    let backLoading: string | null = null;
    loadBack.current = (url) => {
      if (!url || url === backLoading) return;
      backLoading = url;
      new TextureLoader().load(url, (texture) => {
        if (disposed || backLoading !== url) return texture.dispose();
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        backFaceTexture?.dispose();
        backFaceTexture = texture;
        showFace.current?.();
      });
    };
    loadBack.current(backUrlRef.current);

    const resize = () => {
      // Layout size, not the on-screen box: the enlarged card is rotated and scaled while it animates.
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (width === 0 || height === 0) return;
      renderer.setPixelRatio(pixelRatio());
      renderer.setSize(width, height);
      camera.aspect = width / height;
      // Keep the card (plus room to sway) inside the view in both directions.
      const halfView = Math.tan(MathUtils.degToRad(FOV / 2));
      camera.position.z = Math.max(
        (SLEEVE_H * fitH) / 2 / halfView,
        (SLEEVE_W * fitW) / 2 / halfView / camera.aspect,
      );
      camera.updateProjectionMatrix();
      if (isStill) render();
    };
    refit.current = resize;
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();

    if (isStill) {
      // Face up when there is a commander, otherwise its back; no motion. A resting card lies flat.
      const pose = () => {
        const tilt = restingRef.current ? 0 : 1;
        card.rotation.set(-0.12 * tilt, (imageUrl ? 0 : Math.PI) + 0.18 * tilt, 0);
        render();
      };
      rest.current = pose;
      showFace.current = () => {
        if (putFace(showBackRef.current)) render();
      };
      pose();
    } else {
      // Each card gets its own phase and slightly different speeds, so the seats never sway in unison.
      const phase = Math.random() * 100;
      const speed = [0.9, 0.7, 0.5, 1.1].map(
        (base) => base * (0.8 + Math.random() * 0.4),
      );
      // How far the sway has eased out (0 swaying, 1 flat), and from when.
      let settled = restingRef.current ? 1 : 0;
      let settleFrom: { at: number; from: number } | null = null;
      const frame = (now: number) => {
        const t = (now - startedAt) / 1000 + phase;
        const target = restingRef.current ? 1 : 0;
        if (settled !== target) {
          settleFrom ??= { at: now, from: settled };
          const step = Math.min(1, (now - settleFrom.at) / SETTLE_MS);
          settled = settleFrom.from + (target - settleFrom.from) * easeInOut(step);
          if (step === 1) settleFrom = null;
        }
        const amount = sway * (1 - settled);
        // Face up once the image is in, without flipping; the back stays up otherwise.
        const flip = variant === "zoom" || loadedAt !== null ? 1 : 0;
        const wantBack = showBackRef.current && backFaceTexture !== null;
        if (!turn && wantBack !== shownBack && loadedAt !== null) turn = { start: now, toBack: wantBack };
        let spin = 0;
        if (turn) {
          const progress = Math.min(1, (now - turn.start) / TURN_MS);
          spin = Math.PI * 2 * easeInOut(progress);
          if (progress >= 0.5 && shownBack !== turn.toBack) putFace(turn.toBack);
          if (progress === 1) turn = null;
        }
        card.rotation.y = Math.PI * (1 - flip) + spin + Math.sin(t * speed[0]) * 0.22 * amount;
        card.rotation.x = (-0.12 + Math.sin(t * speed[1]) * 0.07) * amount;
        card.rotation.z = Math.sin(t * speed[2]) * 0.02 * amount;
        card.position.y = Math.sin(t * speed[3]) * 0.015 * amount;
        render();
        // Flat, face up (or without a commander) and not turning: nothing moves any more, so stop drawing.
        if (settled === 1 && !turn && (loadedAt !== null || !imageUrl)) renderer.setAnimationLoop(null);
      };
      rest.current = () => {
        if (!disposed) renderer.setAnimationLoop(frame);
      };
      showFace.current = rest.current;
      renderer.setAnimationLoop(frame);
    }

    return () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      for (const disposable of [
        cardFace,
        edgeGeometry,
        sleeveFace,
        sleeveEdgeGeometry,
        frontMaterial,
        backMaterial,
        edgeMaterial,
        hiddenMaterial,
        sleeveBackMaterial,
        sleeveFrontMaterial,
        sleeveEdgeMaterial,
        sheenMaterial,
        scuffMaterial,
        glintMaterial,
        scuffTexture,
        roughnessTexture,
        sheen,
        backTexture,
      ]) {
        disposable.dispose();
      }
      frontTexture?.dispose();
      backFaceTexture?.dispose();
      showFace.current = null;
      rest.current = null;
      loadBack.current = null;
      refit.current = null;
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [webgl, imageUrl, still, variant]);

  return (
    <div className={className} ref={host} role="img" aria-label={label} onClick={onClick}>
      {!webgl &&
        (imageUrl ? (
          <img src={(showBack && backImageUrl) || imageUrl} alt="" />
        ) : (
          <div className="commander-3d-back" />
        ))}
    </div>
  );
}
