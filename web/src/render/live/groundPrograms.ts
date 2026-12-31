import { contextGeneration } from '../gpu/context';
import { GpuStageError } from '../gpu/submission';
import { MATERIAL_TILE_GUTTER } from './contract';
import { MATERIAL_CAVE_LAMPS_GLSL, MATERIAL_LIGHT_GLSL, RESOLVED_MATERIAL_GLSL } from './materialLight';

export const GROUND_VS = `#version 300 es
layout(location=0) in vec4 aDst;
layout(location=1) in vec4 aSrc;
layout(location=2) in vec2 aLayerAlpha;
uniform vec2 uSize;
// World position of the frame's top-left pixel (xy, with the remainder float32 drops in zw) and device pixels per metre:
// the instances stay in world metres, a moving view changes these two uniforms only.
uniform vec4 uOrigin; uniform vec2 uScale;
out vec3 vUv; out float vAlpha;
flat out float vPerMetre; out vec2 vWorld;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 world = mix(aDst.xy, aDst.zw, c);
  vec2 p = ((world - uOrigin.xy) - uOrigin.zw) * uScale;
  vUv = vec3(mix(aSrc.xy, aSrc.zw, c), aLayerAlpha.x); vAlpha = aLayerAlpha.y;
  vPerMetre = (aSrc.z - aSrc.x) / (aDst.z - aDst.x); vWorld = world;
  gl_Position = vec4(p.x / uSize.x * 2.0 - 1.0, 1.0 - p.y / uSize.y * 2.0, 0.0, 1.0);
}`;
export const GROUND_FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
uniform sampler2DArray uTiles;
uniform sampler2DArray uLitTiles;
in vec3 vUv; in float vAlpha;
out vec4 outColor;
flat in float vPerMetre; in vec2 vWorld; ${MATERIAL_LIGHT_GLSL}${MATERIAL_CAVE_LAMPS_GLSL}${RESOLVED_MATERIAL_GLSL}
void main() {
  bool resolved = vAlpha > 1.;
  float alpha = resolved ? vAlpha - 2. : vAlpha;
  vec3 color = resolved ? sampleResolvedMaterial(uLitTiles, vUv) : lightMaterial(vUv, vPerMetre, vWorld, vec3(0., 0., 1.), vec4(0.));
  outColor = vec4(lightCavernTowns(color, vWorld) * alpha, alpha);
}`;

export const TOP_CANOPY_FS = `#version 300 es
precision highp float;
uniform highp sampler2DArray uTiles;
in vec3 vUv;
in float vAlpha;
out vec4 outColor;
void main() {
  float side = float(textureSize(uTiles, 0).x);
  vec2 uv = (vUv.xy * (side - ${MATERIAL_TILE_GUTTER * 2}.0) + ${MATERIAL_TILE_GUTTER}.0) / side;
  float opacity = vAlpha > 1.0 ? vAlpha - 2.0 : vAlpha;
  outColor = vec4(0.0, 0.0, 0.0, opacity * texture(uTiles, vec3(uv, vUv.z)).a);
}`;

/** A linked program; throws a `program` GpuStageError when it does not link while the context is alive. */
export function compileGroundProgram(gl: WebGL2RenderingContext, name: string, vs: string, fs: string): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new GpuStageError('program', 'ground', `Live ground ${name} program: no program object`, contextGeneration(gl));
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) continue;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS) || gl.isContextLost()) return program;
  const log = gl.getProgramInfoLog(program);
  gl.deleteProgram(program);
  throw new GpuStageError('program', 'ground', `Live ground ${name} program: ${log}`, contextGeneration(gl));
}
