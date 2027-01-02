/**
 * Fills whatever `draw` draws in `color`, blurred by `radius` canvas pixels (like a CSS `blur(radius)`), with the
 * context's current compositing. Canvas `filter` does nothing in Safari (and so in every iOS browser), so the shapes are
 * drawn off to the side and only their blurred shadow is cast back onto the canvas, which works everywhere.
 */
export function fillBlurred(context: CanvasRenderingContext2D, radius: number, color: string, draw: (context: CanvasRenderingContext2D) => void) {
  const { width, height } = context.canvas
  const layer = document.createElement('canvas')
  layer.width = width
  layer.height = height
  const shapes = layer.getContext('2d')!
  shapes.setTransform(context.getTransform())
  shapes.font = context.font
  shapes.textAlign = context.textAlign
  shapes.textBaseline = context.textBaseline
  shapes.fillStyle = '#000'
  draw(shapes)
  context.save()
  context.setTransform(1, 0, 0, 1, 0, 0)
  // A shadow's blur is twice the standard deviation a CSS blur takes. Its offset ignores the transform.
  context.shadowColor = color
  context.shadowBlur = radius * 2
  context.shadowOffsetX = width * 2
  context.drawImage(layer, -width * 2, 0)
  context.restore()
}
