/**
 * Lifts the cherry tree off its black ground and recolours it, on the GPU.
 *
 * The footage is a neon pink tree on black. Shipping it already cut out was
 * tried first: thousands of hard petal edges, all moving, made files of 10 to
 * 30 MB. The plain clip is a small fraction of that, so it is sent as filmed
 * and each frame is cut out here, at the size it is shown.
 *
 * The same recipe, with the same numbers, baked the still
 * (`images/landing/hero-cherry-*.webp`), so the two are interchangeable.
 */

/** Size of the clip in its own pixels; the blur widths below are in these. */
const CLIP = [880, 560] as const

const VERTEX = `#version 300 es
in vec2 corner;
out vec2 at;
void main() {
  at = vec2(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5);
  gl_Position = vec4(corner, 0.0, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D clip;
in vec2 at;
out vec4 color;

const vec2 SIZE = vec2(${CLIP[0]}.0, ${CLIP[1]}.0);

float ramp(float t) { return smoothstep(0.0, 1.0, t); }

// Cubic B-spline in four taps. Plain linear scaling turns to little diamonds
// once a hard edge is cut through it.
vec3 smoothClip(vec2 uv) {
  vec2 p = uv * SIZE - 0.5;
  vec2 f = fract(p);
  p -= f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w3 = f * f * f / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 lo = w0 + w1;
  vec2 hi = w2 + w3;
  vec2 a = (p - 0.5 + w1 / lo) / SIZE;
  vec2 b = (p + 1.5 + w3 / hi) / SIZE;
  return (textureLod(clip, a, 0.0).rgb * lo.x + textureLod(clip, vec2(b.x, a.y), 0.0).rgb * hi.x) * lo.y
    + (textureLod(clip, vec2(a.x, b.y), 0.0).rgb * lo.x + textureLod(clip, b, 0.0).rgb * hi.x) * hi.y;
}

// Bark is the one thing in frame with almost no blue in it. The limits are
// soft, so a pixel on the line does not blink from one frame to the next.
float bark(vec2 offset) {
  vec3 c = textureLod(clip, at + offset / SIZE, 0.0).rgb;
  return (1.0 - smoothstep(0.42, 0.52, c.b / max(c.r, 0.001))) * smoothstep(0.30, 0.38, c.r);
}

void main() {
  vec3 c = smoothClip(at);
  float peak = max(c.r, max(c.g, c.b));
  float light = dot(c, vec3(0.3, 0.59, 0.11));

  // The red haze round the blossom: a wide blur, read from a small mip level.
  float haze = 0.0;
  float total = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      float w = exp(-float(x * x + y * y) * 0.29);
      haze += textureLod(clip, at + vec2(x, y) * 10.0 / SIZE, 3.0).r * w;
      total += w;
    }
  }
  haze /= total;

  float blossom = ramp((peak - 0.36 - 0.26 * haze) / 0.16) * ramp((c.b - 0.27) / 0.12);

  // Bark counts only where it holds together as a limb, in the part of the
  // frame where the limbs are.
  float middle = bark(vec2(0.0));
  float close = middle * 0.36;
  float wide = middle * 0.04;
  for (int i = 0; i < 8; i++) {
    float turn = float(i) * 0.7854;
    vec2 way = vec2(cos(turn), sin(turn));
    close += bark(way) * 0.08;
    wide += bark(way * 2.5) * 0.06 + bark(way * 5.0) * 0.06;
  }
  float wood = ramp((close - 0.5) / 0.3) * ramp((wide - 0.24) / 0.16)
    * ramp((at.y - 0.38) / 0.08) * ramp((at.x - 0.40) / 0.05) * (1.0 - ramp((at.x - 0.74) / 0.05));

  float alpha = max(blossom, wood)
    * (1.0 - ramp((at.y - 0.80) / 0.18)) * ramp(at.x / 0.05) * ramp((1.0 - at.x) / 0.04);

  vec3 petals = mix(vec3(0.90, 0.60, 0.69), vec3(1.0, 0.925, 0.95), ramp((light - 0.34) / 0.52));
  vec3 limbs = mix(vec3(0.47, 0.35, 0.33), vec3(0.70, 0.56, 0.53), clamp((light - 0.2) / 0.5, 0.0, 1.0));

  color = vec4(mix(petals, limbs, wood) * alpha, alpha);
}`

/** Returns a function that draws the clip's current frame, or null without WebGL 2 on a real GPU. */
export function createCherryCutout(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
  // Without a graphics chip the browser would run this on the processor, which
  // takes about three cores and makes the whole page stutter. It says no
  // instead, and the still tree stays.
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    depth: false,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true
  })

  if (!gl) return null

  const program = gl.createProgram()

  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT]
  ] as const) {
    const shader = gl.createShader(type)

    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }

  gl.bindAttribLocation(program, 0, 'corner')
  gl.linkProgram(program)

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null

  gl.useProgram(program)

  // One triangle that covers the canvas.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)

  return () => {
    if (gl.isContextLost()) return false

    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    return true
  }
}
