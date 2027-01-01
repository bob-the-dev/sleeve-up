import { useEffect, useRef, useState } from "react";
import {
  AmbientLight,
  CanvasTexture,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  Shape,
  ShapeGeometry,
  type Texture,
  TextureLoader,
  WebGLRenderer,
} from "three";
import type { Commander } from "./scryfall";

type Props = {
  playerName: string;
  commander: Commander | null;
  /** Milliseconds before the card flips face up, to stagger the seats (roll only). */
  delay?: number;
  /** Reduced motion: a still, face-up card. */
  still: boolean;
  /**
   * roll: flips face up, then sways, with room to sway around it.
   * peek: a still, face-up card that fills its box (the in-game corner card).
   * zoom: face up from the start, swaying a little, nearly filling its box (the enlarged card).
   */
  variant?: "roll" | "peek" | "zoom";
  className?: string;
  /** Called once the card has been drawn face up (or, without WebGL, once mounted). */
  onReady?: () => void;
};

/** How much of the box the card may use (height, width), leaving room for the sway. */
const FIT = { roll: [1.15, 1.3], peek: [1.02, 1.02], zoom: [1.06, 1.12] } as const;
/** Sway amplitude per variant (the peek never moves). */
const SWAY = { roll: 1, peek: 0, zoom: 0.35 } as const;

// A Magic card is 63 × 88 mm with ~3 mm corners (drawn at 3.2 mm so the light corner pixels of Scryfall scans never show); the card is 1 unit tall.
const CARD_H = 1;
const CARD_W = 63 / 88;
const CORNER = 3.2 / 88;
const THICKNESS = 0.012;
const FLIP_MS = 900;
const FOV = 30;

const hasWebGL = () => {
  if (typeof WebGLRenderingContext === "undefined") return false;
  const canvas = document.createElement("canvas");
  return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
};

function cardShape() {
  const x = -CARD_W / 2,
    y = -CARD_H / 2,
    r = CORNER;
  const shape = new Shape();
  shape.moveTo(x + r, y);
  shape.lineTo(x + CARD_W - r, y);
  shape.quadraticCurveTo(x + CARD_W, y, x + CARD_W, y + r);
  shape.lineTo(x + CARD_W, y + CARD_H - r);
  shape.quadraticCurveTo(x + CARD_W, y + CARD_H, x + CARD_W - r, y + CARD_H);
  shape.lineTo(x + r, y + CARD_H);
  shape.quadraticCurveTo(x, y + CARD_H, x, y + CARD_H - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

/** A flat card face whose UVs span the whole card. */
function faceGeometry(shape: Shape) {
  const geometry = new ShapeGeometry(shape, 12);
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    const u = (position.getX(i) + CARD_W / 2) / CARD_W;
    uv.setXY(i, u, (position.getY(i) + CARD_H / 2) / CARD_H);
  }
  return geometry;
}

/** The Sleeve Up card back: the app's black with thin diagonal lines, a yellow frame and the wordmark. */
function cardBackTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 504;
  canvas.height = 704;
  const ctx = canvas.getContext("2d")!;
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
  ctx.strokeStyle = "#fcb315";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(30, 30, canvas.width - 60, canvas.height - 60, 18);
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fcb315";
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

const easeOutBack = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;

/**
 * A commander card rendered in WebGL: it lies face down, flips face up once its image has loaded,
 * and then sways gently. Players without a commander get the Sleeve Up card back.
 */
export default function CommanderCard3D({
  playerName,
  commander,
  delay = 0,
  still,
  variant = "roll",
  className = "commander-3d",
  onReady,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const readyCallback = useRef(onReady);
  useEffect(() => {
    readyCallback.current = onReady;
  });
  const [webgl] = useState(hasWebGL);
  const label = commander
    ? `${playerName}'s commander: ${commander.name}`
    : `${playerName} has no commander`;
  const imageUrl = commander?.imageUrl ?? null;

  useEffect(() => {
    const element = host.current;
    if (!webgl || !element) {
      readyCallback.current?.();
      return;
    }

    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    element.appendChild(renderer.domElement);

    const scene = new Scene();
    const camera = new PerspectiveCamera(FOV, 1, 0.1, 20);
    scene.add(new AmbientLight(0xffffff, 1.7));
    const light = new DirectionalLight(0xffffff, 1.4);
    light.position.set(1.5, 2, 3);
    scene.add(light);

    const shape = cardShape();
    const backTexture = cardBackTexture();
    const frontMaterial = new MeshStandardMaterial({
      color: 0x111314,
      roughness: 0.42,
      metalness: 0.08,
    });
    const backMaterial = new MeshStandardMaterial({
      map: backTexture,
      roughness: 0.5,
    });
    const edgeMaterial = new MeshStandardMaterial({
      color: 0x1b1d1e,
      roughness: 0.8,
    });
    const hiddenMaterial = new MeshBasicMaterial({ visible: false });
    const cardFace = faceGeometry(shape);
    const edgeGeometry = new ExtrudeGeometry(shape, {
      depth: THICKNESS,
      bevelEnabled: false,
      curveSegments: 12,
    });
    edgeGeometry.translate(0, 0, -THICKNESS / 2);

    const card = new Group();
    const front = new Mesh(cardFace, frontMaterial);
    front.position.z = THICKNESS / 2 + 0.0005;
    const back = new Mesh(cardFace, backMaterial);
    back.rotation.y = Math.PI;
    back.position.z = -THICKNESS / 2 - 0.0005;
    card.add(
      front,
      back,
      new Mesh(edgeGeometry, [hiddenMaterial, edgeMaterial]),
    );
    scene.add(card);

    let frontTexture: Texture | null = null;
    let loadedAt: number | null = null;
    const startedAt = performance.now();
    let disposed = false;
    const isStill = still || variant === "peek";
    const [fitH, fitW] = FIT[variant];
    const sway = SWAY[variant];
    let ready = false;
    const render = () => {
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

    const resize = () => {
      // Layout size, not the on-screen box: the enlarged card is rotated and scaled while it animates.
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      // Keep the card (plus room to sway) inside the view in both directions.
      const halfView = Math.tan(MathUtils.degToRad(FOV / 2));
      camera.position.z = Math.max(
        (CARD_H * fitH) / 2 / halfView,
        (CARD_W * fitW) / 2 / halfView / camera.aspect,
      );
      camera.updateProjectionMatrix();
      if (isStill) render();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();

    if (isStill) {
      // Face up when there is a commander, otherwise its back; no motion. The peek lies flat in its corner.
      const tilt = variant === "peek" ? 0.06 : 1;
      card.rotation.set(-0.12 * tilt, (imageUrl ? 0 : Math.PI) + 0.18 * tilt, 0);
      render();
    } else {
      // Each card gets its own phase and slightly different speeds, so the seats never sway in unison.
      const phase = Math.random() * 100;
      const speed = [0.9, 0.7, 0.5, 1.1].map(
        (base) => base * (0.8 + Math.random() * 0.4),
      );
      renderer.setAnimationLoop((now) => {
        const t = (now - startedAt) / 1000 + phase;
        // Flip once the image is in and this seat's delay has passed; the back stays up otherwise.
        const flipStart =
          loadedAt === null ? null : Math.max(startedAt + delay, loadedAt);
        const flip =
          variant === "zoom"
            ? 1
            : flipStart === null
            ? 0
            : easeOutBack(
                Math.min(1, Math.max(0, (now - flipStart) / FLIP_MS)),
              );
        card.rotation.y = Math.PI * (1 - flip) + Math.sin(t * speed[0]) * 0.22 * sway;
        card.rotation.x = (-0.12 + Math.sin(t * speed[1]) * 0.07) * sway;
        card.rotation.z = Math.sin(t * speed[2]) * 0.02 * sway;
        card.position.y = Math.sin(t * speed[3]) * 0.015 * sway;
        render();
      });
    }

    return () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      for (const disposable of [
        cardFace,
        edgeGeometry,
        frontMaterial,
        backMaterial,
        edgeMaterial,
        hiddenMaterial,
        backTexture,
      ]) {
        disposable.dispose();
      }
      frontTexture?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [webgl, imageUrl, delay, still, variant]);

  return (
    <div className={className} ref={host} role="img" aria-label={label}>
      {!webgl &&
        (imageUrl ? (
          <img src={imageUrl} alt="" />
        ) : (
          <div className="commander-3d-back" />
        ))}
    </div>
  );
}
