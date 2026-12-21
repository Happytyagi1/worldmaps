// Draws a lit, textured Earth with an atmosphere glow using WebGL.
// One full-screen triangle; the fragment shader inverts the orthographic projection
// (same rotation convention as d3.geoOrthographic) and samples an equirectangular texture.
const VERT1 = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;
const VERT2 = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const BODY = `
  vec2 q = (gl_FragCoord.xy - uCenter) / uR;
  float d2 = dot(q, q);
  float d = sqrt(d2);
  float aa = 1.5 / uR;
  vec4 col = vec4(0.0);
  if (d < 1.0 + aa) {
    float z = sqrt(max(0.0, 1.0 - d2));
    // d3 cartesian: x toward the viewer, y to the right, z up.
    float cp = cos(uRot.y), sp = sin(uRot.y);
    float xc = z, yc = q.x, zc = q.y;
    float lam = atan(yc, xc * cp + zc * sp) - uRot.x;
    float phi = asin(clamp(zc * cp - xc * sp, -1.0, 1.0));
    vec2 uv = vec2(fract((lam + PI) / (2.0 * PI)), (PI * 0.5 - phi) / PI);
    vec3 tex = SAMPLE(uv);
    vec3 n = vec3(q.x, q.y, z);
    vec3 L = normalize(vec3(-0.5, 0.55, 0.7));
    float diff = max(dot(n, L), 0.0);
    vec3 c = tex * (0.42 + 0.78 * diff) * uDim;
    // Ocean sheen.
    float ocean = smoothstep(0.02, 0.10, tex.b - max(tex.r, tex.g) * 0.92);
    vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
    c += ocean * pow(max(dot(n, H), 0.0), 45.0) * 0.35;
    // Blue rim (Fresnel).
    float rim = pow(1.0 - z, 3.0);
    c = mix(c, vec3(0.38, 0.66, 1.0), rim * 0.6);
    float a = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, d);
    col = vec4(c * a, a);
  }
  float h = (d - 1.0) / 0.11;
  if (h > -0.1 && h < 1.0) {
    float g = pow(1.0 - clamp(h, 0.0, 1.0), 2.4) * 0.6;
    col.rgb += vec3(0.25, 0.55, 1.0) * g * (1.0 - col.a);
    col.a += g * (1.0 - col.a);
  }
`;
const UNIFORMS = `
  uniform vec2 uCenter; uniform float uR; uniform vec2 uRot; uniform float uDim; uniform float uHasTex;
  uniform sampler2D uTex;
  const float PI = 3.141592653589793;
`;

// WebGL2: explicit gradients avoid a seam where the texture wraps at 180°.
const FRAG2 = `#version 300 es
precision highp float;
${UNIFORMS}
out vec4 outColor;
vec3 sampleTex(vec2 uv) {
  if (uHasTex < 0.5) return vec3(0.05, 0.12, 0.25);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);
  return textureGrad(uTex, uv, dx, dy).rgb;
}
#define SAMPLE(uv) sampleTex(uv)
void main(){ ${BODY} outColor = col; }`;

const FRAG1 = `precision highp float;
${UNIFORMS}
vec3 sampleTex(vec2 uv) {
  if (uHasTex < 0.5) return vec3(0.05, 0.12, 0.25);
  return texture2D(uTex, uv).rgb;
}
#define SAMPLE(uv) sampleTex(uv)
void main(){ ${BODY} gl_FragColor = col; }`;

export function createEarthRenderer(canvas, textureUrl, onReady) {
  const opts = { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: false };
  let gl = canvas.getContext('webgl2', opts);
  const v2 = !!gl;
  if (!gl) gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
  const noop = { ok: false, resize() {}, draw() {} };
  if (!gl) return noop;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(s)); return null; }
    return s;
  }
  const vs = compile(gl.VERTEX_SHADER, v2 ? VERT2 : VERT1);
  const fs = compile(gl.FRAGMENT_SHADER, v2 ? FRAG2 : FRAG1);
  if (!vs || !fs) return noop;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(prog)); return noop; }
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  for (const n of ['uCenter', 'uR', 'uRot', 'uDim', 'uHasTex', 'uTex']) U[n] = gl.getUniformLocation(prog, n);
  gl.uniform1i(U.uTex, 0);
  gl.uniform1f(U.uHasTex, 0);

  const tex = gl.createTexture();
  let hasTex = false;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    let source = img;
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (img.width > max) {
      const c = document.createElement('canvas');
      c.width = max;
      c.height = max / 2;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      source = c;
    }
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
    const pot = (n) => (n & (n - 1)) === 0;
    const mip = v2 || (pot(source.width) && pot(source.height));
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, mip ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    hasTex = true;
    onReady();
  };
  img.onerror = () => console.warn('Earth texture failed to load');
  img.src = textureUrl;

  let W = 1, H = 1, DPR = 1;
  const api = {
    ok: true,
    get textured() { return hasTex; },
    resize(w, h, dpr) {
      W = w; H = h; DPR = dpr;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    draw(cx, cy, R, rot, k) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(U.uCenter, cx * DPR, (H - cy) * DPR);
      gl.uniform1f(U.uR, R * DPR);
      gl.uniform2f(U.uRot, (rot[0] * Math.PI) / 180, (rot[1] * Math.PI) / 180);
      // Dim the photo a little as you zoom in so dots and borders stay readable.
      gl.uniform1f(U.uDim, 0.95 - 0.3 * Math.min(1, Math.max(0, (k - 3) / 15)));
      gl.uniform1f(U.uHasTex, hasTex ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); api.ok = false; });
  return api;
}
