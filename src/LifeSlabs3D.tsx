import { useEffect, useRef, useState } from 'react'
import {
  AmbientLight,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Mesh,
  MeshPhysicalMaterial,
  NoColorSpace,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  ShadowMaterial,
  Shape,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import { hasWebGL } from './webgl'
import { fillBlurred } from './canvasBlur'

type Props = {
  /** Each seat's life total; a change makes that seat's slab react. */
  lives: number[]
  /** Changes when the pod's colors change, so the slabs repaint. */
  colors: string
  still: boolean
  /** The slabs slide off the board's top and bottom edges (while rolling for the first player), and back when false. */
  away: boolean
  /** Called with true once the slabs are drawn, so the flat CSS areas can step aside. */
  onActive: (active: boolean) => void
}

/**
 * Seen from straight above the board's center, a slab's bottom appears at this fraction of its top's distance from
 * the center, so the walls facing the center run down into the gutter between the areas, all toward the middle.
 */
const BOTTOM_SCALE = 0.72
/** The camera sits on the board's center axis; only its projection matters, see resize(). */
const CAMERA_Z = 1000
/** Depth range (px above and below the board surface) mapped into the depth buffer; nudged corners rise a bit. */
const Z_NEAR = 40
const RADIUS = 8
/** Dimmed slabs blend this far toward the app background (in sRGB, like CSS), matching the flat areas' .6 dark overlay. */
const DIM_COLOR = new Color('#111314').convertLinearToSRGB()
const DIM_AMOUNT = 0.6
const DEPTH = 40
const BEVEL = 8
/** Key light from the upper left and mostly in front, so shadows fall down and right into the gaps. */
const KEY_DIRECTION = new Vector3(-0.38, 0.42, 0.82).normalize()
const KEY = 2.3
const AMBIENT = Math.PI - KEY * KEY_DIRECTION.z
/** The canvas extends this far past the board on every side, so tilted slabs and their shadows can spill over. */
const BLEED = 96
/** How often to rebuild after losing the WebGL context, so two canvases can't keep evicting each other forever. */
const MAX_REBUILDS = 3
/** The active player's shimmer: a soft light band sweeps across the slab (ms), then rests before the next pass. */
const SHIMMER_SWEEP = 3200
const SHIMMER_REST = 2200
/** Warm gold, like the app's yellow and the dice's glowing numbers, and faint. */
const SHIMMER_GLOW = new Color('#ffc94a').multiplyScalar(0.11)
/** Half the band's width and its slant, as fractions of the texture's width. */
const SHIMMER_HALF = 0.3
const SHIMMER_SLANT = 0.125
/** The texture is stretched this much across the slab, for a band wider than fits in the texture itself. */
const SHIMMER_STRETCH = 1.9
/** The life total is etched into the slab: this canvas (per slab) is stretched over its top face. */
const ETCH_W = 1024
const ETCH_H = 512
/** How deep the etched grooves look (bump height at the bottom of a groove), as a fraction of the font size. Like the
 * slopes, it scales with the number, so the etch looks the same on any screen (14 px for a 114 px total on an iPhone 14). */
const ETCH_DEPTH = 0.123
/** How far the groove's wall on the key light's side shades its floor, as a fraction of the font size. */
const ETCH_SHADOW = 0.026
/** Blur of the groove's depth (its sloped walls) and of its darkened floor's edge, as fractions of the font size. */
const ETCH_SLOPE = 0.05
const ETCH_FEATHER = 0.009
/** The +, − and sword icons are engraved too (from the buttons' own SVG paths), scaled by the icon's size instead: a
 * little wider than the drawn stroke, shallower than the digits, with proportionally softer walls. */
const ICON_STROKE = 1.6
const ICON_DEPTH = 0.2
const ICON_SHADOW = 0.06
const ICON_SLOPE = 0.055
const ICON_FEATHER = 0.015
/** How long the slabs take to slide off the board or back (ms). */
const AWAY_MS = 700
const STIFFNESS = 260
const DAMPING = 11

function slabGeometry(width: number, height: number) {
  // The bevel grows outward, so the shape is inset by it to keep the slab inside its area.
  const w = Math.max(1, width - 2 * BEVEL)
  const h = Math.max(1, height - 2 * BEVEL)
  const r = Math.min(Math.max(0, RADIUS - BEVEL / 2), w / 2, h / 2)
  const x = -w / 2
  const y = -h / 2
  const shape = new Shape()
  shape.moveTo(x + r, y)
  shape.lineTo(x + w - r, y)
  shape.quadraticCurveTo(x + w, y, x + w, y + r)
  shape.lineTo(x + w, y + h - r)
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  shape.lineTo(x + r, y + h)
  shape.quadraticCurveTo(x, y + h, x, y + h - r)
  shape.lineTo(x, y + r)
  shape.quadraticCurveTo(x, y, x + r, y)
  const geometry = new ExtrudeGeometry(shape, {
    depth: DEPTH,
    bevelEnabled: true,
    bevelThickness: BEVEL,
    bevelSize: BEVEL,
    bevelSegments: 5,
    curveSegments: 8,
  })
  // The top face sits at z = 0; UVs span the slab so the grain texture covers it once. Depth shifts the UVs too,
  // so the walls get grain at the same density instead of one texel smeared into streaks.
  geometry.translate(0, 0, -DEPTH - BEVEL)
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) {
    const depth = -position.getZ(i)
    uv.setXY(i, (position.getX(i) + width / 2 + depth) / width, (position.getY(i) + height / 2 + depth) / height)
  }
  return geometry
}

/**
 * Grit that is strongest at the bottom center of the slab (from its player's point of view) and fades out upward.
 * Returns a color map (white, darkened by the grain) and a bump map from the same noise.
 */
function grainTextures() {
  const size = 512
  const color = document.createElement('canvas')
  const bump = document.createElement('canvas')
  color.width = color.height = bump.width = bump.height = size
  const colorCtx = color.getContext('2d')!
  const bumpCtx = bump.getContext('2d')!
  const colorData = colorCtx.createImageData(size, size)
  const bumpData = bumpCtx.createImageData(size, size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Canvas y runs down, and the slab's UV v runs up, so the bottom of the canvas is the bottom of the slab.
      const dx = (x / size - 0.5) / 0.8
      const dy = (1 - y / size) / 0.75
      const strength = Math.max(0, 1 - Math.hypot(dx, dy)) ** 0.8
      const noise = Math.random()
      const i = (y * size + x) * 4
      const shade = 255 - noise * 70 * strength
      colorData.data[i] = colorData.data[i + 1] = colorData.data[i + 2] = shade
      colorData.data[i + 3] = 255
      const height = 128 + (noise - 0.5) * 255 * strength
      bumpData.data[i] = bumpData.data[i + 1] = bumpData.data[i + 2] = height
      bumpData.data[i + 3] = 255
    }
  }
  colorCtx.putImageData(colorData, 0, 0)
  bumpCtx.putImageData(bumpData, 0, 0)
  const map = new CanvasTexture(color)
  map.colorSpace = SRGBColorSpace
  const bumpMap = new CanvasTexture(bump)
  for (const texture of [map, bumpMap]) texture.wrapS = texture.wrapT = RepeatWrapping
  return { map, bumpMap }
}

/** A soft diagonal band of light on black, used as an emissive map and slid across the slab with its offset. */
function shimmerTexture() {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, size, size)
  // Slanted by shifting the band's center with height, staying clear of the left and right edges (which clamp).
  for (let y = 0; y < size; y++) {
    const center = size * (0.5 + (y / size - 0.5) * 2 * SHIMMER_SLANT)
    const half = size * SHIMMER_HALF
    const gradient = ctx.createLinearGradient(center - half, 0, center + half, 0)
    // A bell-like falloff, so the band has no visible edges.
    for (let i = 0; i <= 8; i++) {
      const value = Math.round(255 * Math.exp(-(((i / 8) * 2 - 1) ** 2) * 4) * (1 - ((i / 8) * 2 - 1) ** 8))
      gradient.addColorStop(i / 8, `rgb(${value} ${value} ${value})`)
    }
    ctx.fillStyle = gradient
    ctx.fillRect(center - half, y, half * 2, 1)
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping
  texture.repeat.x = 1 / SHIMMER_STRETCH
  return texture
}

type Spring = { value: number; velocity: number }
const spring = (): Spring => ({ value: 0, velocity: 0 })
const step = (s: Spring, target: number, dt: number) => {
  s.velocity += (STIFFNESS * (target - s.value) - DAMPING * s.velocity) * dt
  s.value += s.velocity * dt
}
const settled = (s: Spring, target: number) => Math.abs(s.value - target) < 0.0002 && Math.abs(s.velocity) < 0.002

type Slab = {
  mesh: Mesh<ExtrudeGeometry, MeshPhysicalMaterial>
  width: number
  height: number
  base: Color
  /** 0 = full color, 1 = dimmed (lost the starting roll or eliminated); eased so the change fades. */
  dim: number
  tiltX: Spring
  tiltY: Spring
  twist: Spring
  etch: Etch
  icons: Etch
  panels: PanelEtch
}

/**
 * The slab's etched life total. Red: the groove, slightly feathered so its edge is soft. Green: its depth, blurred
 * so the groove has gently sloped walls. Drawn where the area's (transparent) DOM total sits, so it lines up exactly and follows the layout.
 */
type Etch = { canvas: HTMLCanvasElement; texture: CanvasTexture; on: { value: number }; depth: { value: number }; shadow: { value: Vector2 }; key: string }
type PanelEtch = Etch & { relief: HTMLCanvasElement; reliefKey: string }

function createEtch(): Etch {
  const canvas = document.createElement('canvas')
  canvas.width = ETCH_W
  canvas.height = ETCH_H
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = NoColorSpace
  texture.anisotropy = 4
  return { canvas, texture, on: { value: 0 }, depth: { value: 0 }, shadow: { value: new Vector2() }, key: '' }
}

/** Redraws the etched life total and damage values as their contents or layout change. */
function updateEtch(etch: Etch, card: HTMLElement, turned: boolean) {
  const w = card.offsetWidth
  const h = card.offsetHeight
  const totals = w && h ? [...card.querySelectorAll<HTMLElement>('.life-value > .life-total, .player-body > .life-total, .damage-life, .tracker-count')] : []
  if (!totals.length) {
    if (etch.key === '') return false
    etch.key = ''
    etch.on.value = 0
    return true
  }
  const shapes = totals.map((total) => {
    const style = getComputedStyle(total)
    const viewport = total.closest<HTMLElement>('.damage-tracker-viewport')
    return {
      ...boxOnCard(total, card),
      clip: viewport ? boxOnCard(viewport, card) : null,
      font: `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
      size: parseFloat(style.fontSize),
      text: total.textContent ?? '',
    }
  })
  const key = JSON.stringify([w, h, shapes])
  if (key === etch.key) return false
  etch.key = key
  const size = Math.max(...shapes.map((shape) => shape.size))
  etch.depth.value = ETCH_DEPTH * size
  // Toward the key light in the slab's UVs (u right, v up from its player's view; the top seats are turned round).
  const toLight = new Vector2(KEY_DIRECTION.x, KEY_DIRECTION.y).normalize().multiplyScalar((turned ? -ETCH_SHADOW : ETCH_SHADOW) * size)
  etch.shadow.value.set(toLight.x / w, toLight.y / h)
  // Drawn at the card's own proportions, so the blur is as wide as it is tall, then stretched over the etch canvas, which
  // covers the whole card whatever its size (the texture is stretched back over the slab).
  const scale = ETCH_W / w
  const layer = document.createElement('canvas')
  layer.width = ETCH_W
  layer.height = Math.max(1, Math.round(h * scale))
  const context = layer.getContext('2d')!
  context.fillStyle = '#000'
  context.fillRect(0, 0, layer.width, layer.height)
  context.setTransform(scale, 0, 0, scale, 0, 0)
  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'
  context.globalCompositeOperation = 'lighter'
  const draw = (target: CanvasRenderingContext2D) => {
    for (const shape of shapes) {
      target.save()
      if (shape.clip) {
        target.beginPath()
        target.rect(shape.clip.x, shape.clip.y, shape.clip.w, shape.clip.h)
        target.clip()
      }
      target.font = shape.font
      const metrics = target.measureText(shape.text)
      const ascent = metrics.fontBoundingBoxAscent
      const baseline = shape.y + (shape.h - (ascent + metrics.fontBoundingBoxDescent)) / 2 + ascent
      target.fillText(shape.text, shape.x + shape.w / 2, baseline)
      target.restore()
    }
  }
  fillBlurred(context, size * ETCH_SLOPE * scale, '#00ff00', draw)
  fillBlurred(context, size * ETCH_FEATHER * scale, '#ff0000', draw)
  etch.canvas.getContext('2d')!.drawImage(layer, 0, 0, ETCH_W, ETCH_H)
  etch.texture.needsUpdate = true
  etch.on.value = 1
  return true
}

/** Where an element's border box sits on the card, from its player's point of view (offsets ignore the seats' turn). */
function boxOnCard(element: HTMLElement, card: HTMLElement) {
  let x = card.clientLeft
  let y = card.clientTop
  for (let current: HTMLElement | null = element; current && current !== card; current = current.offsetParent as HTMLElement | null) {
    x += current.offsetLeft
    y += current.offsetTop
    // Offsets ignore translations, including the moving damage carousel and centered buttons.
    const transform = getComputedStyle(current).transform
    if (transform && transform !== 'none') {
      const matrix = new DOMMatrix(transform)
      x += matrix.e
      y += matrix.f
    }
  }
  return { x, y, w: element.offsetWidth, h: element.offsetHeight }
}

/** Redraws the engraved controls and damage-type icons when their layout changes. */
function updateIcons(icons: Etch, card: HTMLElement, turned: boolean) {
  const w = card.offsetWidth
  const h = card.offsetHeight
  const glyphs = w && h ? [...card.querySelectorAll<SVGSVGElement>('.life-zone > svg, .damage-open > svg, .tracker-step > svg, .tracker-kind > svg, .tracker-chevron > svg')] : []
  const shapes = glyphs.map((svg) => {
    const button = svg.parentElement as HTMLElement
    const box = boxOnCard(button, card)
    const viewport = svg.closest<HTMLElement>('.damage-tracker-viewport')
    const clip = viewport ? boxOnCard(viewport, card) : null
    const style = getComputedStyle(button)
    const size = parseFloat(getComputedStyle(svg).width) || 0
    const x = box.x + box.w / 2
    // The buttons center their icon, except the active square's, which sit at the bottom.
    const y = style.alignItems === 'flex-end'
      ? box.y + box.h - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom) - size / 2
      : box.y + box.h / 2
    const stroke = parseFloat(getComputedStyle(svg).strokeWidth) || 2
    const parts = [...svg.querySelectorAll('path, circle')].map((part) => part instanceof SVGCircleElement
      ? { circle: [part.cx.baseVal.value, part.cy.baseVal.value, part.r.baseVal.value], d: '' }
      : { circle: null, d: part.getAttribute('d') ?? '' })
    return { x, y, size, stroke, parts, clip }
  })
  const key = JSON.stringify([w, h, shapes])
  if (key === icons.key) return false
  icons.key = key
  const size = Math.max(0, ...shapes.map((shape) => shape.size))
  icons.depth.value = ICON_DEPTH * size
  const toLight = new Vector2(KEY_DIRECTION.x, KEY_DIRECTION.y).normalize().multiplyScalar((turned ? -ICON_SHADOW : ICON_SHADOW) * size)
  icons.shadow.value.set(w ? toLight.x / w : 0, h ? toLight.y / h : 0)
  const context = icons.canvas.getContext('2d')!
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.fillStyle = '#000'
  context.fillRect(0, 0, ETCH_W, ETCH_H)
  if (!shapes.length) {
    icons.texture.needsUpdate = true
    return true
  }
  // Drawn at the card's own proportions (so blurs are round), then stretched over the etch canvas, like the total.
  const scale = ETCH_W / w
  const layer = document.createElement('canvas')
  layer.width = ETCH_W
  layer.height = Math.max(1, Math.round(h * scale))
  const drawing = layer.getContext('2d')!
  drawing.fillStyle = '#000'
  drawing.fillRect(0, 0, layer.width, layer.height)
  drawing.setTransform(scale, 0, 0, scale, 0, 0)
  drawing.globalCompositeOperation = 'lighter'
  const engrave = (target: CanvasRenderingContext2D) => {
    const base = target.getTransform()
    target.strokeStyle = '#000'
    target.lineCap = 'round'
    target.lineJoin = 'round'
    for (const shape of shapes) {
      target.save()
      if (shape.clip) {
        target.beginPath()
        target.rect(shape.clip.x, shape.clip.y, shape.clip.w, shape.clip.h)
        target.clip()
      }
      // The icons are drawn on a 24-unit grid.
      const unit = shape.size / 24
      target.setTransform(base.translate(shape.x - shape.size / 2, shape.y - shape.size / 2).scale(unit))
      target.lineWidth = shape.stroke * ICON_STROKE
      for (const part of shape.parts) {
        if (part.circle) {
          const [cx, cy, r] = part.circle
          target.beginPath()
          target.arc(cx, cy, r, 0, Math.PI * 2)
          target.stroke()
        } else target.stroke(new Path2D(part.d))
      }
      target.restore()
    }
    target.setTransform(base)
  }
  fillBlurred(drawing, size * ICON_SLOPE * scale, '#00ff00', engrave)
  fillBlurred(drawing, Math.max(0.5, size * ICON_FEATHER * scale), '#ff0000', engrave)
  context.drawImage(layer, 0, 0, ETCH_W, ETCH_H)
  icons.texture.needsUpdate = true
  return true
}

/** Recessed commander/poison wells and raised combat pads follow the clipped carousel. */
function updatePanels(panels: PanelEtch, card: HTMLElement, turned: boolean, now: number, still: boolean) {
  const w = card.offsetWidth
  const h = card.offsetHeight
  const viewport = card.querySelector<HTMLElement>('.damage-tracker-viewport')
  const clip = viewport ? boxOnCard(viewport, card) : null
  const shapes = viewport && clip ? [...viewport.querySelectorAll<HTMLElement>('.damage-tracker')].map((tracker) => ({
    ...boxOnCard(tracker, card),
    recessed: tracker.classList.contains('tracker-commander') || tracker.classList.contains('tracker-poison'),
    poison: tracker.classList.contains('tracker-poison'),
    fill: parseFloat(getComputedStyle(tracker).getPropertyValue('--fill')) / 100,
    radius: parseFloat(getComputedStyle(tracker).borderRadius) || 0,
  })) : []
  const moving = !still && clip && shapes.some((shape) =>
    shape.recessed && shape.fill > 0 && shape.fill < 1 && shape.x < clip.x + clip.w && shape.x + shape.w > clip.x)
  const phase = moving ? Math.floor(now / 100) : 0
  const key = JSON.stringify([w, h, clip, shapes, phase])
  if (key === panels.key) return false
  panels.key = key
  panels.on.value = shapes.length ? 1 : 0
  panels.depth.value = Math.min(w, h) * 0.045
  const toLight = new Vector2(KEY_DIRECTION.x, KEY_DIRECTION.y).normalize().multiplyScalar((turned ? -1 : 1) * Math.min(w, h) * 0.012)
  panels.shadow.value.set(w ? toLight.x / w : 0, h ? toLight.y / h : 0)
  const context = panels.canvas.getContext('2d')!
  context.fillStyle = '#000'
  context.fillRect(0, 0, ETCH_W, ETCH_H)
  if (clip && w && h) {
    const scale = ETCH_W / w
    const reliefKey = JSON.stringify([w, h, clip, shapes.map(({ x, y, w, h, recessed, radius }) => [x, y, w, h, recessed, radius])])
    if (reliefKey !== panels.reliefKey) {
      panels.reliefKey = reliefKey
      panels.relief.width = ETCH_W
      panels.relief.height = Math.max(1, Math.round(h * scale))
      const relief = panels.relief.getContext('2d')!
      relief.fillStyle = '#000'
      relief.fillRect(0, 0, panels.relief.width, panels.relief.height)
      relief.setTransform(scale, 0, 0, scale, 0, 0)
      relief.beginPath()
      relief.rect(clip.x, clip.y, clip.w, clip.h)
      relief.clip()
      relief.globalCompositeOperation = 'lighter'
      for (const recessed of [true, false]) {
        fillBlurred(relief, Math.min(w, h) * 0.012 * scale, recessed ? '#ff0000' : '#0000ff', (target) => {
          for (const shape of shapes) {
            if (shape.recessed !== recessed) continue
            target.beginPath()
            target.roundRect(shape.x, shape.y, shape.w, shape.h, shape.radius)
            target.fill()
          }
        })
      }
    }
    context.drawImage(panels.relief, 0, 0, ETCH_W, ETCH_H)
    context.save()
    context.setTransform(ETCH_W / w, 0, 0, ETCH_H / h, 0, 0)
    context.beginPath()
    context.rect(clip.x, clip.y, clip.w, clip.h)
    context.clip()
    context.globalCompositeOperation = 'lighter'
    for (const shape of shapes) {
      if (!shape.recessed || shape.fill <= 0) continue
      context.save()
      context.beginPath()
      context.roundRect(shape.x, shape.y, shape.w, shape.h, shape.radius)
      context.clip()
      context.fillStyle = shape.poison ? '#00ffff' : '#00ff00'
      const surface = shape.y + shape.h * (1 - shape.fill)
      const amplitude = Math.min(3, shape.h * 0.025, shape.h * shape.fill, shape.h * (1 - shape.fill))
      context.beginPath()
      context.moveTo(shape.x, shape.y + shape.h)
      for (let i = 0; i <= 24; i++) {
        const x = shape.x + shape.w * i / 24
        context.lineTo(x, surface + amplitude * Math.sin(i / 24 * Math.PI * 2 + phase * 0.18))
      }
      context.lineTo(shape.x + shape.w, shape.y + shape.h)
      context.closePath()
      context.fill()
      context.restore()
    }
    context.restore()
  }
  panels.texture.needsUpdate = true
  return true
}

/** Etches the life total into the slab's top face: unpainted, in the slab's own color, recessed with sloped walls. */
function etchShader(material: MeshPhysicalMaterial, etch: Etch, icons: Etch, panels: Etch) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      etchMap: { value: etch.texture },
      etchOn: etch.on,
      etchDepth: etch.depth,
      etchShadow: etch.shadow,
      iconMap: { value: icons.texture },
      iconOn: icons.on,
      iconDepth: icons.depth,
      iconShadow: icons.shadow,
      panelMap: { value: panels.texture },
      panelOn: panels.on,
      panelDepth: panels.depth,
      panelShadow: panels.shadow,
    })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSlabZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSlabZ = position.z;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vSlabZ;
uniform sampler2D etchMap;
uniform float etchOn;
uniform float etchDepth;
uniform vec2 etchShadow;
uniform sampler2D iconMap;
uniform float iconOn;
uniform float iconDepth;
uniform vec2 iconShadow;
uniform sampler2D panelMap;
uniform float panelOn;
uniform float panelDepth;
uniform vec2 panelShadow;
// The total's and the icons' grooves: x is the groove (feathered), y its depth (blurred into sloped walls).
vec2 etchAt(vec2 uv) {
  return max(etchOn * texture2D(etchMap, uv).rg, iconOn * texture2D(iconMap, uv).rg);
}
float etchHeight(vec2 uv) {
  vec4 panel = texture2D(panelMap, uv);
  return -etchDepth * etchOn * texture2D(etchMap, uv).g - iconDepth * iconOn * texture2D(iconMap, uv).g
    + panelDepth * panelOn * (max(panel.b - panel.g, 0.0) - panel.r);
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
// Only on the flat top face (z = 0), not the bevel and walls, whose UVs run on past it.
float etchTop = step(-0.5, vSlabZ);
vec2 etchTexel = etchAt(vMapUv);
float etchGroove = etchTexel.x * etchTop;
// The floor gets less light than the surface, lies in the shadow of the wall on the light's side, and darkens
// toward the walls.
float etchWall = max(etchOn * texture2D(etchMap, vMapUv + etchShadow).g, iconOn * texture2D(iconMap, vMapUv + iconShadow).g);
float etchShaded = etchGroove * (1.0 - etchWall);
float etchCavity = etchGroove * (1.0 - etchTexel.y);
vec4 panel = panelOn * texture2D(panelMap, vMapUv) * etchTop;
vec4 panelLight = panelOn * texture2D(panelMap, vMapUv + panelShadow) * etchTop;
// Liquid uses green; poison also uses blue, which must be subtracted from the raised-pad channel.
float panelEdge = max(0.0, max(panelLight.b - panelLight.g, 0.0) - max(panel.b - panel.g, 0.0)) + max(0.0, panel.r - panelLight.r);
float poisonFill = min(panel.g, panel.b);
float commanderFill = max(panel.g - panel.b, 0.0);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.004, 0.008), 0.8 * commanderFill);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.48, 0.18), 0.55 * poisonFill);
diffuseColor.rgb *= (1.0 - 0.16 * panel.r + 0.08 * panel.b - 0.28 * panelEdge)
  * (1.0 - 0.28 * etchGroove - 0.3 * etchShaded - 0.15 * etchCavity);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (etchTop > 0.0) {
  vec2 etchDx = dFdx(vMapUv);
  vec2 etchDy = dFdy(vMapUv);
  float etchH = etchHeight(vMapUv);
  vec2 etchSlope = vec2(etchHeight(vMapUv + etchDx) - etchH, etchHeight(vMapUv + etchDy) - etchH);
  normal = perturbNormalArb(-vViewPosition, normal, etchSlope, faceDirection);
}`,
      )
  }
}

/**
 * The four life areas as bevelled, lit slabs in one WebGL canvas behind the board. Each slab follows its
 * area's layout box (including the width animation when the turn passes) at a fixed size, and gets a small tilt-and-shake nudge when its life changes (without changing size).
 */
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)

export default function LifeSlabs3D({ lives, colors, still, away, onActive }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const kick = useRef<(seat: number, amount: number) => void>(() => {})
  const repaint = useRef<() => void>(() => {})
  const previous = useRef(lives)
  const activeCallback = useRef(onActive)
  // Bumped to rebuild the renderer when the browser drops our WebGL context and doesn't give it back.
  const [generation, setGeneration] = useState(0)
  const rebuilds = useRef(0)
  const awayRef = useRef(away)
  useEffect(() => {
    activeCallback.current = onActive
    awayRef.current = away
  })

  useEffect(() => {
    lives.forEach((life, seat) => {
      const before = previous.current[seat]
      if (before !== undefined && before !== life) kick.current(seat, life - before)
    })
    previous.current = lives
  }, [lives])

  useEffect(() => repaint.current(), [colors])

  useEffect(() => {
    const element = host.current
    const board = element?.parentElement
    if (!element || !board || !hasWebGL()) return

    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      // No context to be had: the flat CSS areas stay.
      activeCallback.current(false)
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap
    element.appendChild(renderer.domElement)
    let shown = false

    // Browsers cap live WebGL contexts (Chrome at 16, across tabs) and drop the oldest first, which is often this one
    // once the commander cards mount. Show the flat CSS areas meanwhile; redraw on restore, or rebuild if none comes.
    let rebuild: number | undefined
    const onLost = () => {
      shown = false
      activeCallback.current(false)
      rebuild = window.setTimeout(() => {
        if (rebuilds.current < MAX_REBUILDS) {
          rebuilds.current += 1
          setGeneration((value) => value + 1)
        }
      }, 1000)
    }
    const onRestored = () => {
      window.clearTimeout(rebuild)
      dirty = true
    }
    renderer.domElement.addEventListener('webglcontextlost', onLost)
    renderer.domElement.addEventListener('webglcontextrestored', onRestored)

    const scene = new Scene()
    // Lambert shading divides by π, so ambient plus the key light's share on the flat top face add up to about π:
    // the top face shows its seat color as is, and walls turned away from the key light fall into shade.
    scene.add(new AmbientLight(0xffffff, AMBIENT))
    const light = new DirectionalLight(0xffffff, KEY)
    light.castShadow = true
    light.shadow.mapSize.set(1024, 1024)
    light.shadow.radius = 6
    light.shadow.bias = -0.0005
    light.shadow.normalBias = 1.5
    scene.add(light, light.target)

    const camera = new PerspectiveCamera()
    const floorMaterial = new ShadowMaterial({ opacity: 0.65 })
    // The table, with the commander cards lying on it, is flat DOM and not foreshortened like the slab walls. So the
    // floor catches shadows where its world point lies but is drawn at that point's place on the board surface (w = 1),
    // behind everything: shadows land on the cards down and right of the slabs, as the key light says.
    floorMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <fog_vertex>',
        '#include <fog_vertex>\n  gl_Position.z = 0.9999;\n  gl_Position.w = 1.0;',
      )
    }
    const floor = new Mesh(new PlaneGeometry(1, 1), floorMaterial)
    // Just below the slabs' bottoms, where the cards lie.
    const floorZ = -DEPTH - BEVEL * 2 - 4
    floor.position.z = floorZ
    floor.receiveShadow = true
    floor.frustumCulled = false
    scene.add(floor)

    const { map, bumpMap } = grainTextures()
    const shimmer = shimmerTexture()
    let shimmerSeat = -1
    let shimmerStart = 0
    const slabs: (Slab | null)[] = []
    const cards = () => {
      const found: HTMLElement[] = []
      for (const card of board.querySelectorAll<HTMLElement>(':scope > .player-card')) {
        const seat = Number(/player-(\d+)/.exec(card.className)?.[1]) - 1
        if (seat >= 0) found[seat] = card
      }
      return found
    }
    const slabFor = (seat: number) => {
      if (slabs[seat]) return slabs[seat]
      const material = new MeshPhysicalMaterial({
        map,
        bumpMap,
        bumpScale: 1.6,
        roughness: 0.62,
        // Barely any white sheen, so the top face keeps the seat color's full saturation.
        specularIntensity: 0.25,
        clearcoat: 0.08,
        clearcoatRoughness: 0.5,
      })
      const mesh = new Mesh(slabGeometry(1, 1), material)
      mesh.castShadow = true
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      // Tilt in the slab's own frame, then turn it to face its player.
      mesh.rotation.order = 'ZYX'
      scene.add(mesh)
      const etch = createEtch()
      const icons = createEtch()
      const panels: PanelEtch = { ...createEtch(), relief: document.createElement('canvas'), reliefKey: '' }
      etchShader(material, etch, icons, panels)
      const slab: Slab = { mesh, width: 1, height: 1, base: new Color(), dim: 0, tiltX: spring(), tiltY: spring(), twist: spring(), etch, icons, panels }
      slabs[seat] = slab
      return slab
    }

    let dirty = true
    let width = 0
    let height = 0
    const readColors = () => {
      cards().forEach((card, seat) => {
        const value = getComputedStyle(card).getPropertyValue(`--seat-${seat + 1}`).trim()
        if (value) slabFor(seat).base.set(value)
      })
      dirty = true
    }
    repaint.current = readColors
    readColors()

    kick.current = (seat, amount) => {
      const slab = slabs[seat]
      if (!slab || still) return
      // A nudge only, so the slab keeps its size: it dips toward the tapped side (minus on the player's left,
      // plus on their right) with a little wobble and twist, then settles.
      const side = amount > 0 ? 1 : -1
      // Impulses in radians per second. Gains peak around 1°; damage hits a bit harder (about 3° for 1, up to 5°
      // for big hits) with a slightly stronger wobble. Velocities are capped so rapid taps can't pile up.
      const force = amount > 0 ? 0.45 : Math.min(1.6, 1 + (Math.abs(amount) - 1) * 0.07)
      const shake = amount > 0 ? 0.35 : 0.8
      const cap = (value: number) => Math.max(-1.8, Math.min(1.8, value))
      slab.tiltY.velocity = cap(slab.tiltY.velocity + side * 0.8 * force)
      slab.tiltX.velocity = cap(slab.tiltX.velocity + (Math.random() - 0.5) * shake)
      slab.twist.velocity = cap(slab.twist.velocity + side * (0.1 + Math.random() * 0.05) * force)
      dirty = true
    }

    const resize = () => {
      width = board.clientWidth
      height = board.clientHeight
      if (width === 0 || height === 0) return
      renderer.setSize(width + 2 * BLEED, height + 2 * BLEED)
      // One world unit is one CSS pixel on the board's surface (z = 0), centered on the board. The w row is a
      // perspective seen from straight above the center: deeper parts shrink toward the center, so the walls run
      // down into the middle of the app, with the top faces staying exactly on their DOM areas.
      const canvasWidth = width + 2 * BLEED
      const canvasHeight = height + 2 * BLEED
      const spread = -(1 / BOTTOM_SCALE - 1) / (DEPTH + 2 * BEVEL)
      // Depth maps Z_NEAR to -1 and the floor (a little below it) to +1 in clip space; w stays positive in between.
      const zFar = floorZ - 10
      const a = -(2 + spread * (Z_NEAR + zFar)) / (Z_NEAR - zFar)
      const b = -(1 + spread * Z_NEAR) - a * Z_NEAR
      camera.position.set(0, 0, CAMERA_Z)
      camera.updateMatrixWorld()
      camera.projectionMatrix.set(
        2 / canvasWidth, 0, 0, 0,
        0, 2 / canvasHeight, 0, 0,
        0, 0, a, b + a * CAMERA_Z,
        0, 0, spread, 1 + spread * CAMERA_Z,
      )
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      floor.scale.set((width + 2 * BLEED) * 3, (height + 2 * BLEED) * 3, 1)
      light.position.copy(KEY_DIRECTION).multiplyScalar(2000)
      const shadow = light.shadow.camera
      shadow.left = -width
      shadow.right = width
      shadow.top = height
      shadow.bottom = -height
      shadow.near = 1
      shadow.far = 5000
      shadow.updateProjectionMatrix()
      dirty = true
    }
    const observer = new ResizeObserver(resize)
    observer.observe(board)
    resize()

    // Etched before the web font loaded would keep the fallback font: redraw them once it has.
    let disposed = false
    document.fonts?.ready.then(() => {
      if (disposed) return
      for (const slab of slabs) if (slab) slab.etch.key = slab.icons.key = '-'
    })

    let last = performance.now()
    // How far the slabs have slid off the board (0–1); they start where they belong.
    let gone = awayRef.current ? 1 : 0
    renderer.setAnimationLoop((now) => {
      const dt = Math.min(0.033, (now - last) / 1000)
      last = now
      if (width === 0 || height === 0) return
      const goneTarget = awayRef.current ? 1 : 0
      if (gone !== goneTarget) {
        gone = still ? goneTarget : Math.max(0, Math.min(1, gone + Math.sign(goneTarget - gone) * (dt * 1000) / AWAY_MS))
        dirty = true
      }
      cards().forEach((card, seat) => {
        const slab = slabFor(seat)
        const w = card.offsetWidth
        const h = card.offsetHeight
        if (Math.abs(w - slab.width) > 0.25 || Math.abs(h - slab.height) > 0.25) {
          slab.mesh.geometry.dispose()
          slab.mesh.geometry = slabGeometry(w, h)
          slab.width = w
          slab.height = h
          dirty = true
        }
        if (updateEtch(slab.etch, card, seat < 2)) dirty = true
        if (updateIcons(slab.icons, card, seat < 2)) dirty = true
        if (updatePanels(slab.panels, card, seat < 2, now, still)) dirty = true
        const button = card.querySelector<HTMLElement>('.life-zone, .damage-open, .tracker-step, .tracker-chevron')
        const buttonStyle = button && getComputedStyle(button)
        const iconsOn = buttonStyle && buttonStyle.visibility !== 'hidden' ? Number(buttonStyle.opacity) : 0
        if (slab.icons.on.value !== iconsOn) {
          slab.icons.on.value = iconsOn
          dirty = true
        }
        const x = card.offsetLeft + w / 2 - width / 2
        // The top row slides up and the bottom row down, fully past the canvas's bleed.
        const slide = easeInOut(gone) * (height / 2 + h / 2 + BLEED + DEPTH) * (seat < 2 ? 1 : -1)
        const y = -(card.offsetTop + h / 2 - height / 2) + slide
        if (slab.mesh.position.x !== x || slab.mesh.position.y !== y) {
          slab.mesh.position.x = x
          slab.mesh.position.y = y
          dirty = true
        }
        const facing = seat < 2 ? Math.PI : 0
        if (still) {
          slab.tiltX.value = slab.tiltY.value = slab.twist.value = 0
        } else if (!settled(slab.tiltX, 0) || !settled(slab.tiltY, 0) || !settled(slab.twist, 0)) {
          step(slab.tiltX, 0, dt)
          step(slab.tiltY, 0, dt)
          step(slab.twist, 0, dt)
          dirty = true
        }
        slab.mesh.rotation.x = slab.tiltX.value
        slab.mesh.rotation.y = slab.tiltY.value
        slab.mesh.rotation.z = facing + slab.twist.value
        // Dimmed seats darken the slab itself (like the flat areas' dark overlay) instead of a flat layer on top.
        const dimTarget = card.classList.contains('roll-loser') || card.classList.contains('eliminated') ? 1 : 0
        if (slab.dim !== dimTarget) {
          slab.dim = still ? dimTarget : Math.abs(dimTarget - slab.dim) < 0.01 ? dimTarget : slab.dim + (dimTarget - slab.dim) * Math.min(1, dt * 10)
          dirty = true
        }
        // The active player's slab carries the shimmer; it restarts from the left whenever the turn passes.
        const shines = !still && card.classList.contains('active')
        if (shines && shimmerSeat !== seat) {
          shimmerSeat = seat
          shimmerStart = now
        }
        const material = slab.mesh.material
        if (shines && material.emissiveMap !== shimmer) {
          material.emissiveMap = shimmer
          material.emissive.copy(SHIMMER_GLOW)
          material.needsUpdate = true
        } else if (!shines && material.emissiveMap) {
          material.emissiveMap = null
          material.emissive.setScalar(0)
          material.needsUpdate = true
          dirty = true
        }
        if (shines) {
          const t = (now - shimmerStart) % (SHIMMER_SWEEP + SHIMMER_REST)
          // The band's center (in slab UV) runs, sine-eased, from fully off the left (walls included) to fully off
          // the right, and rests there; only redraw while it moves (and once as it leaves).
          const reach = (SHIMMER_HALF + SHIMMER_SLANT) * SHIMMER_STRETCH + 0.15
          const p = t < SHIMMER_SWEEP ? t / SHIMMER_SWEEP : 1
          const eased = (1 - Math.cos(Math.PI * p)) / 2
          const x = 0.5 - (-reach + (1 + 2 * reach) * eased) / SHIMMER_STRETCH
          if (shimmer.offset.x !== x) {
            shimmer.offset.x = x
            dirty = true
          }
        }
        slab.mesh.material.color.copy(slab.base).convertLinearToSRGB().lerp(DIM_COLOR, slab.dim * DIM_AMOUNT).convertSRGBToLinear()
      })
      if (!dirty) return
      dirty = false
      renderer.render(scene, camera)
      if (!shown) {
        shown = true
        activeCallback.current(true)
      }
    })

    return () => {
      disposed = true
      window.clearTimeout(rebuild)
      renderer.domElement.removeEventListener('webglcontextlost', onLost)
      renderer.domElement.removeEventListener('webglcontextrestored', onRestored)
      renderer.setAnimationLoop(null)
      observer.disconnect()
      kick.current = () => {}
      repaint.current = () => {}
      for (const slab of slabs) {
        slab?.mesh.geometry.dispose()
        slab?.mesh.material.dispose()
        slab?.etch.texture.dispose()
        slab?.icons.texture.dispose()
        slab?.panels.texture.dispose()
      }
      floor.geometry.dispose()
      floor.material.dispose()
      map.dispose()
      shimmer.dispose()
      bumpMap.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
      activeCallback.current(false)
    }
  }, [still, generation])

  return <div className="life-slabs" ref={host} aria-hidden="true" />
}
