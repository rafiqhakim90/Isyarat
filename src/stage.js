// Draws the figure with WebGL, off screen, so that it can be put into any 2D picture or video.

import { build, Mesh } from './figure.js';

const DISTANCE = 2600; // how far the viewer stands, in millimetres
const SHADOW = 1024;

// Turned and tilted around the focus; the same for the picture and for the shadow.
const TURN = `#version 300 es
precision highp float;
layout(location=0) in vec3 place; layout(location=1) in vec3 normal; layout(location=2) in vec3 colour;
uniform vec3 focus; uniform vec4 turn; uniform mat3 light; uniform float grow;
vec3 turned(vec3 p) {
  vec3 q = vec3(p.x * turn.y + p.z * turn.x, p.y, -p.x * turn.x + p.z * turn.y);
  return vec3(q.x, q.y * turn.w - q.z * turn.z, q.y * turn.z + q.z * turn.w);
}`;
const VERTEX = `${TURN}
uniform vec2 zoom; out vec3 n; out vec3 c; out vec3 s;
void main() {
  vec3 p = turned(place + normal * grow - focus);
  n = turned(normal); c = colour; s = light * p / 1000.0 * 0.5 + 0.5;
  float w = (${DISTANCE}.0 - p.z) / ${DISTANCE}.0;
  gl_Position = vec4(p.xy * zoom, -p.z / 1200.0 * w, w);
}`;
const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 n; in vec3 c; in vec3 s; uniform float grow; uniform float flip; uniform sampler2DShadow shadow; out vec4 result;
void main() {
  if (grow > 0.0) { if (normalize(n).z > 0.3) discard; result = vec4(c * 0.3, 1.0); return; }
  vec3 N = normalize(n), L = normalize(vec3(-0.42, 0.72, 0.68));
  float seen = 0.0;
  for (int i = 0; i < 9; i++) seen += texture(shadow, s + vec3(vec2(i % 3 - 1, i / 3 - 1) * 1.4 / ${SHADOW}.0, -0.006));
  if (abs(s.x - 0.5) > 0.49 || abs(s.y - 0.5) > 0.49) seen = 9.0; // outside the shadow picture
  float d = smoothstep(-0.12, 0.85, dot(N, L)) * mix(0.3, 1.0, seen / 9.0);
  vec3 lit = c * (vec3(0.47, 0.46, 0.56) + vec3(0.68, 0.63, 0.55) * d + 0.1 * max(N.y, 0.0));
  lit += 0.16 * pow(1.0 - max(N.z, 0.0), 3.0) * (c + 0.2);
  result = vec4(min(lit, 1.0), 1.0);
}`;
const CAST = `${TURN}
void main() { vec3 q = light * turned(place - focus) / 1000.0; gl_Position = vec4(q, 1.0); }`;

// Where the light stands: two directions across it and one (negative) along it.
const LIGHT = (() => {
  const unit = (a) => { const n = Math.hypot(...a); return a.map((v) => v / n); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const z = unit([-0.42, 0.72, 0.68]), x = unit(cross([0, 1, 0], z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], -z[0], x[1], y[1], -z[1], x[2], y[2], -z[2]]);
})();

let gl = null, programs, buffers, depth, mesh, broken = false;
const canvas = document.createElement('canvas');
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gl = null; broken = true; });
canvas.addEventListener('webglcontextrestored', () => { broken = false; });

function program(vertex, fragment) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) || gl.getShaderInfoLog(gl.getAttachedShaders(p)[0]));
  const at = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(p, i); at[name] = gl.getUniformLocation(p, name); }
  return { p, at };
}

function start() {
  gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!gl) return;
  mesh ??= new Mesh();
  programs = { draw: program(VERTEX, FRAGMENT), cast: program(CAST, '#version 300 es\nvoid main() {}') };
  buffers = [gl.createBuffer(), gl.createBuffer()];
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.corners.byteLength, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[1]);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index.byteLength, gl.DYNAMIC_DRAW);
  for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, 12 * i); }
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
  for (const [k, v] of [[gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  depth = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, depth);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
}

/**
 * Draws one pose into the box { x, y, w, h } of a 2D canvas.
 * `camera`: { yaw, pitch, focus: [x, y, z], scale: pixels per millimetre, mirror }.
 */
export function drawFigure(ctx, box, pose, camera, person) {
  if (!gl && !broken) start();
  if (!gl) return;
  const w = Math.max(1, Math.round(box.w)), h = Math.max(1, Math.round(box.h));
  if (canvas.width < w || canvas.height < h) { canvas.width = Math.max(canvas.width, w); canvas.height = Math.max(canvas.height, h); }
  build(mesh, pose, person);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, mesh.corners, 0, 9 * mesh.corner);
  gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, mesh.index, 0, mesh.count);
  const use = ({ p, at }) => {
    gl.useProgram(p);
    gl.uniform3fv(at.focus, camera.focus);
    gl.uniform4f(at.turn, Math.sin(camera.yaw), Math.cos(camera.yaw), Math.sin(camera.pitch), Math.cos(camera.pitch));
    gl.uniformMatrix3fv(at.light, false, LIGHT);
    return at;
  };
  const draw = () => gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);

  gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, depth);
  gl.viewport(0, 0, SHADOW, SHADOW);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.cullFace(gl.BACK);
  use(programs.cast);
  draw();

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, w, h);
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const at = use(programs.draw), flip = camera.mirror ? -1 : 1;
  gl.uniform2f(at.zoom, (flip * 2 * camera.scale) / w, (2 * camera.scale) / h);
  gl.frontFace(flip < 0 ? gl.CW : gl.CCW);
  gl.uniform1f(at.grow, 0);
  draw();
  // A dark edge: the same shape, slightly larger, seen from the inside.
  gl.cullFace(gl.FRONT);
  gl.uniform1f(at.grow, Math.max(1.5, 1.1 / camera.scale));
  draw();
  gl.frontFace(gl.CCW);
  ctx.drawImage(canvas, 0, canvas.height - h, w, h, box.x, box.y, box.w, box.h);
}
