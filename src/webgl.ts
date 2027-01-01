let supported: boolean | undefined

/**
 * Whether WebGL is available. Checked once and cached: every probe creates a context, and browsers only allow
 * about 16 at a time (older ones are lost), so the probe's context is released straight away.
 */
export function hasWebGL(): boolean {
  if (supported !== undefined) return supported
  if (typeof WebGLRenderingContext === 'undefined') return (supported = false)
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
  context?.getExtension('WEBGL_lose_context')?.loseContext()
  return (supported = context !== null)
}
