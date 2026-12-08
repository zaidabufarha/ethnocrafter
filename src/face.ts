import { FACES } from './mix.ts'

type Landmarks = { size: number; triangles: number[][]; shapes: Record<string, number[][]> }

const VS = `
attribute vec2 pos; attribute vec2 uv;
uniform float size; varying vec2 v;
void main() {
  v = (uv + 0.5) / size;
  vec2 p = (pos + 0.5) / size;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}`
const FS = `
precision mediump float;
uniform sampler2D tex; uniform float w; varying vec2 v;
void main() { gl_FragColor = vec4(texture2D(tex, v).rgb * w, 1.0); }`

/** Loads the composites and returns draw(weights) for 14 weights in FACES order that sum to 1. */
export async function createFace(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, alpha: false })
  if (!gl) throw new Error('no webgl')

  const [lm, images] = await Promise.all([
    fetch('/faces/landmarks.json').then((r) => r.json() as Promise<Landmarks>),
    Promise.all(FACES.map((k) => new Promise<HTMLImageElement>((ok, fail) => {
      const img = new Image()
      img.onload = () => ok(img)
      img.onerror = fail
      img.src = `/faces/${k}.webp`
    }))),
  ])
  const shapes = FACES.map((k) => new Float32Array(lm.shapes[k].flat()))
  const n = shapes[0].length
  canvas.width = canvas.height = lm.size

  const prog = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    gl.attachShader(prog, s)
  }
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link failed')
  gl.useProgram(prog)
  gl.uniform1f(gl.getUniformLocation(prog, 'size'), lm.size)
  const uW = gl.getUniformLocation(prog, 'w')
  const aPos = gl.getAttribLocation(prog, 'pos')
  const aUv = gl.getAttribLocation(prog, 'uv')
  gl.enableVertexAttribArray(aPos)
  gl.enableVertexAttribArray(aUv)

  const buffer = (data: ArrayBufferView, target: number = gl.ARRAY_BUFFER, usage: number = gl.STATIC_DRAW) => {
    const b = gl.createBuffer()!
    gl.bindBuffer(target, b)
    gl.bufferData(target, data, usage)
    return b
  }
  const indices = new Uint16Array(lm.triangles.flat())
  buffer(indices, gl.ELEMENT_ARRAY_BUFFER)
  const uvBufs = shapes.map((s) => buffer(s))
  const pos = new Float32Array(n)
  const posBuf = buffer(pos, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW)

  const textures = images.map((img) => {
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  })

  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE) // each pass adds weight * composite

  return function draw(weights: number[]) {
    pos.fill(0)
    weights.forEach((w, k) => {
      if (w > 0) for (let i = 0; i < n; i++) pos[i] += w * shapes[k][i]
    })
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    weights.forEach((w, k) => {
      if (w < 1e-3) return // invisible at 8 bits per channel
      gl.bindBuffer(gl.ARRAY_BUFFER, uvBufs[k])
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0)
      gl.bindTexture(gl.TEXTURE_2D, textures[k])
      gl.uniform1f(uW, w)
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0)
    })
  }
}
