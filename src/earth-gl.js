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
    // Slightly desaturated so the coloured company dots stand out.
    tex = mix(vec3(dot(tex, vec3(0.3, 0.59, 0.11))), tex, 0.7);
    vec3 n = vec3(q.x, q.y, z);
    vec3 L = normalize(vec3(-0.5, 0.55, 0.7));
    float diff = max(dot(n, L), 0.0);
    vec3 c = tex * (0.32 + 0.62 * diff) * uDim;
    // Optional night side (setSun): darker where the Sun is below the horizon, with a soft
    // twilight band about 6 degrees wide. uSun is the subsolar point as a unit vector.
    if (uNight > 0.5) {
      float cphi = cos(phi);
      float cz = dot(vec3(cphi * cos(lam), cphi * sin(lam), sin(phi)), uSun);
      c *= 1.0 - 0.6 * (1.0 - smoothstep(-0.105, 0.0, cz));
    }
    // Blue rim (Fresnel).
    float rim = pow(1.0 - z, 3.0);
    c = mix(c, vec3(0.30, 0.55, 1.0), rim * 0.45);
    float a = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, d);
    // uPhoto < 1 when zoomed in: the photo fades out and the sharp vector map below shows through.
    col = vec4(c * a, a) * uPhoto;
  }
  float h = (d - 1.0) / 0.11;
  if (h > -0.1 && h < 1.0) {
    float g = pow(1.0 - clamp(h, 0.0, 1.0), 2.6) * 0.42;
    col.rgb += vec3(0.25, 0.55, 1.0) * g * (1.0 - col.a);
    col.a += g * (1.0 - col.a);
  }
`;
const UNIFORMS = `
  uniform vec2 uCenter; uniform float uR; uniform vec2 uRot; uniform float uDim; uniform float uHasTex; uniform float uPhoto;
  uniform vec3 uSun; uniform float uNight;
  uniform sampler2D uTex;
  const float PI = 3.141592653589793;
`;

// Company dots: one point sprite per company, projected on the GPU with the same
// orthographic rotation as d3 (see the comment in pointVertex). Each dot is a single solid
// colour with a soft halo of the same colour; dots on the far side are dropped.
const POINT_VERT = `
attribute vec2 aLL; attribute float aSize; attribute float aWorld; attribute vec3 aColor; attribute float aVis;
uniform vec2 uCenter; uniform float uR; uniform vec2 uRot; uniform vec2 uRes; uniform float uScale; uniform float uMaxSize;
varying vec3 vColor; varying float vAlpha;
void main() {
  // d3 rotation [l, p, 0]: lambda += l, then tilt by p. Screen x = y', screen y = z', depth = x'.
  float lam = aLL.x + uRot.x, phi = aLL.y;
  float cp = cos(uRot.y), sp = sin(uRot.y);
  float x = cos(phi) * cos(lam), y = cos(phi) * sin(lam), z = sin(phi);
  float D = x * cp - z * sp;
  if (aVis < 0.5 || D < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; vColor = aColor; return; }
  vec2 p = uCenter + uR * vec2(y, z * cp + x * sp);
  gl_Position = vec4(p / uRes * 2.0 - 1.0, 0.0, 1.0);
  // Radius: true size on the Earth (aWorld, radians * uR), but at least aSize CSS px.
  // Bubbles too big for a point sprite are drawn by the 2D canvas instead.
  float rd = max(aSize * uScale, aWorld * uR);
  if (rd * 3.2 > uMaxSize) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; vColor = aColor; return; }
  gl_PointSize = rd * 3.2;
  vColor = aColor;
  vAlpha = smoothstep(0.0, 0.1, D);
}`;
const POINT_FRAG = `
precision mediump float;
varying vec3 vColor; varying float vAlpha;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d = length(q);
  if (d > 1.0) discard;
  // Solid core (radius 0.62 of the sprite) with a soft glow of the same colour.
  float core = 1.0 - smoothstep(0.56, 0.64, d);
  float halo = (1.0 - d) * (1.0 - d) * 0.32;
  float a = max(core, halo) * vAlpha;
  gl_FragColor = vec4(vColor * a, a);
}`;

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
  const noop = { ok: false, points: false, resize() {}, draw() {}, setPoints() {}, setVisible() {}, setSun() {} };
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
  for (const n of ['uCenter', 'uR', 'uRot', 'uDim', 'uHasTex', 'uTex', 'uPhoto', 'uSun', 'uNight']) U[n] = gl.getUniformLocation(prog, n);
  gl.uniform1i(U.uTex, 0);
  gl.uniform1f(U.uHasTex, 0);
  gl.uniform1f(U.uNight, 0);
  let sun = null;

  // Point program (GLSL ES 1.00 works in both WebGL1 and WebGL2).
  const pvs = compile(gl.VERTEX_SHADER, POINT_VERT);
  const pfs = compile(gl.FRAGMENT_SHADER, POINT_FRAG);
  let pprog = null;
  const PU = {}, PA = {};
  if (pvs && pfs) {
    pprog = gl.createProgram();
    gl.attachShader(pprog, pvs);
    gl.attachShader(pprog, pfs);
    gl.linkProgram(pprog);
    if (!gl.getProgramParameter(pprog, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(pprog)); pprog = null; }
  }
  if (pprog) {
    for (const n of ['uCenter', 'uR', 'uRot', 'uRes', 'uScale', 'uMaxSize']) PU[n] = gl.getUniformLocation(pprog, n);
    for (const n of ['aLL', 'aSize', 'aWorld', 'aColor', 'aVis']) PA[n] = gl.getAttribLocation(pprog, n);
  }
  const pointRange = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
  const maxPoint = pointRange ? pointRange[1] : 64;
  const pbuf = { ll: gl.createBuffer(), size: gl.createBuffer(), world: gl.createBuffer(), color: gl.createBuffer(), vis: gl.createBuffer() };
  let pointCount = 0;
  const attrib = (loc, buffer, n, type = gl.FLOAT, normalized = false) => {
    if (loc < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, n, type, normalized, 0, 0);
  };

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
    get points() { return !!pprog; },
    // Shade the night side: sunVec is the subsolar point as a unit vector [x, y, z] (x to lon 0,
    // y to lon 90°E, z to the North Pole), or null for no shading (the default).
    setSun(sunVec) { sun = sunVec ? Float32Array.from(sunVec) : null; },
    // ll: [lonRad, latRad]*n; size: minimum radius (CSS px); world: true radius (radians); color: rgb*n.
    setPoints(ll, size, world, color) {
      if (!pprog) return;
      pointCount = size.length;
      gl.bindBuffer(gl.ARRAY_BUFFER, pbuf.ll); gl.bufferData(gl.ARRAY_BUFFER, ll, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, pbuf.size); gl.bufferData(gl.ARRAY_BUFFER, size, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, pbuf.world); gl.bufferData(gl.ARRAY_BUFFER, world, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, pbuf.color); gl.bufferData(gl.ARRAY_BUFFER, color, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, pbuf.vis); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pointCount).fill(1), gl.DYNAMIC_DRAW);
    },
    // vis: Float32Array of 0/1, same order as setPoints.
    setVisible(vis) {
      if (!pprog) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, pbuf.vis);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, vis);
    },
    // scale: multiplier for the minimum radii. Returns the radius (CSS px) from which bubbles are
    // left to the caller to draw, because they are too big for a point sprite.
    // photo: opacity of the photographic Earth (0..1).
    draw(cx, cy, R, rot, k, scale = 1, photo = 1) {
      const spriteMax = Math.min(maxPoint, 480);
      gl.useProgram(prog);
      for (const loc of Object.values(PA)) if (loc >= 0) gl.disableVertexAttribArray(loc);
      attrib(loc, buf, 2);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(U.uCenter, cx * DPR, (H - cy) * DPR);
      gl.uniform1f(U.uR, R * DPR);
      gl.uniform2f(U.uRot, (rot[0] * Math.PI) / 180, (rot[1] * Math.PI) / 180);
      // A dark Earth, like night from space, so the coloured dots glow (darker still when zoomed in).
      gl.uniform1f(U.uDim, 0.52 - 0.14 * Math.min(1, Math.max(0, (k - 3) / 15)));
      gl.uniform1f(U.uHasTex, hasTex ? 1 : 0);
      gl.uniform1f(U.uPhoto, photo);
      gl.uniform1f(U.uNight, sun ? 1 : 0);
      if (sun) gl.uniform3fv(U.uSun, sun);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!pprog || !pointCount) return Infinity;
      gl.useProgram(pprog);
      gl.disableVertexAttribArray(loc);
      attrib(PA.aLL, pbuf.ll, 2);
      attrib(PA.aSize, pbuf.size, 1);
      attrib(PA.aWorld, pbuf.world, 1);
      attrib(PA.aColor, pbuf.color, 3, gl.UNSIGNED_BYTE, true);
      attrib(PA.aVis, pbuf.vis, 1);
      gl.uniform2f(PU.uCenter, cx * DPR, (H - cy) * DPR);
      gl.uniform1f(PU.uR, R * DPR);
      gl.uniform2f(PU.uRot, (rot[0] * Math.PI) / 180, (rot[1] * Math.PI) / 180);
      gl.uniform2f(PU.uRes, canvas.width, canvas.height);
      gl.uniform1f(PU.uScale, scale * DPR);
      gl.uniform1f(PU.uMaxSize, spriteMax);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.POINTS, 0, pointCount);
      return spriteMax / 3.2 / DPR;
    }
  };
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); api.ok = false; });
  return api;
}
