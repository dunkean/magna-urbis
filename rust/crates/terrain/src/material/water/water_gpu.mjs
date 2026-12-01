// Regenerate the Satellite water fixture with one verified RTX 4090 WebGL2 page.
// Run from the repository root in the registered GPU window.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const root = new URL('../../../../../../', import.meta.url);
const require = createRequire(new URL('web/package.json', root));
const { chromium } = require('playwright');
const read = file => readFile(new URL(file, root), 'utf8');
const [material, environment, render, coast, winter, shaders] = await Promise.all([
  read('rust/bridge/terrainMaterial.ts'),
  read('rust/bridge/terrainRenderV2Environment.ts'),
  read('rust/bridge/terrainRenderV2.ts'),
  read('rust/bridge/terrainRenderV2Coast.ts'),
  read('rust/bridge/terrainRenderV2Winter.ts'),
  read('web/src/ui/terrain/gl/shaders.ts'),
]);
function between(source, first, last) {
  const start = source.indexOf(first);
  const end = source.indexOf(last, start);
  assert(start >= 0 && end > start, first);
  return source.slice(start, end);
}
function literal(source, name) {
  return between(source, 'const ' + name + ' = `', '`;').split('`')[1];
}
const freshTone = between(await read('web/src/render/waterPalette.ts'), 'vec3 satelliteFreshWater(', '\n`;');
const seed = 123456789;
const base = [0.30, 0.26, 0.18];
const palette = [0.29, 0.22, 0.16, 0.64];
const reach = [0.12, 0.38, 0.30];
const fixtures = [];
function add(name, kind, fields = {}) {
  fixtures.push({
    name, kind, world: [673.25, 739.75], footprint: 3, height: kind === 1 ? -12 : 20,
    gradient: [-0.06, 0.02], temperature: 11, sand: 0.35, moisture: 0.9, mineral: 0.58,
    season: 0.5, annual: 11, rain: 800, potential: 0, coarse: false, lakeDistance: 0,
    waves: 0, plume: null, paint: null, ...fields,
  });
}
add('sea-shelf', 1, { height: -0.5 });
add('sea-bathyal', 1, { height: -262 });
add('sea-abyss', 1, { height: -3800 });
add('warm-lagoon', 1, { height: -1.5, temperature: 25, rain: 570 });
add('arid-coast', 1, { height: -48.5, temperature: 23, rain: 140 });
add('winter-mean-sea-pack', 1, { height: -8.0, potential: 0.52, annual: -4, season: 0, temperature: -5, coarse: true });
add('winter-shore-fast-sheet', 1, { height: -1, potential: 0.82, annual: -4, season: 0, temperature: -5 });
add('winter-resolved-floes', 1, { world: [1221.25, 543.75], footprint: 1.5, height: -65, potential: 0.68, annual: -4, season: 0, temperature: -5, gradient: [0, 0] });
add('estuary-ribbon', 1, { height: -1.2, paint: [25, 78, 70, 255] });
add('estuary-retained-plume', 1, { height: -40, plume: 202 });
add('estuary-frozen', 1, { height: -1, plume: 202, potential: 0.92, annual: -4, season: 0, temperature: -5 });
for (let i = 0; i < 12; i++) {
  const world = [601.75 + 7 * i, 933.25 + 58.2 * i];
  add('coast-surf-' + i, 1, { world, footprint: 0.35 + i * 0.26, height: -(world[0] - 600) * 0.06, waves: 1.3 });
}
add('river-covered', 3, { paint: [0, 0, 0, 185], unpainted: true });
add('river-channel', 3, { paint: [25, 77, 65, 255] });
add('river-gravel-and-foam', 3, { paint: [25, 149, 131, 255], footprint: 0.5 });
add('river-aa', 3, { paint: [10, 52, 43, 96] });
add('alluvial-bar', 3, { paint: [179, 146, 98, 255] });
add('damp-bank', 3, { paint: [15, 23, 12, 255] });
add('frozen-river', 3, { season: 0, annual: 2, height: 980, footprint: 0.45, paint: [25, 148, 129, 255] });
add('frozen-river-overview', 3, { season: 0, annual: 2, height: 980, footprint: 7, paint: [25, 148, 129, 255], coarse: true });
add('lake-littoral', 2, { lakeDistance: 1.5 });
add('lake-open', 2, { lakeDistance: 440 });
add('lake-inlet', 2, { lakeDistance: 8, plume: 220, paint: [25, 142, 131, 255] });
add('frozen-lake', 2, { lakeDistance: 230, season: 0, annual: 2, height: 980 });

const fs = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
out vec4 outColor;
uniform sampler2D uCases,uCoastDistance;
uniform uint uMaterialSeed;
const int uCoastalSea=1,uCoastN=48,uRenderV2=1,uV2WaterVisible=1,uMaterialZone=1,uNaturalWater=1;
const vec2 uCoastOrigin=vec2(0.);
const float uCoastWidth=2400.,uMapW=6000.,V2_ICE_ZOOM=5.;
const bool underdark=false,v2w=true;
const vec3 reachTone[1]=vec3[1](vec3(${reach.join(',')}));
const vec4 uFreshWater=vec4(${palette.join(',')});
float uPx,uV2Season,v2SeaPotential;
vec2 uMaterialClimate;
int uQuality;
bool v2Zoned(){return true;}
vec3 v2SeasonClimate(){return vec3(0.);}
float v2SeasonThaw(){return 0.;}
float v2SeasonSeaIce(){return v2SeaPotential;}
int waterZone(){return 0;}
vec3 freshWaterTone(vec3 c){return mix(c,uFreshWater.rgb,uFreshWater.a);}
${between(material, 'float sstep(', '    // surfaceNoise on the plane')}
${between(environment, '    struct V2Env', '\n    // Appearance policy')}
${between(environment, '    float v2Pattern(', '    V2Env v2EvaluateDomains')}
${between(environment, '    vec3 v2Mineral(', '    // Enrich')}
${between(environment, '    float v2Freeze(', '    // Area integration')}
// v2WaterColor sets glacier to 0 and sea temperature to 10 before calling v2Water.
// With these inputs v2Ice returns zero cover, rim and shadow.
vec4 v2Ice(float depth,float kind,V2Env e,vec3 p,float fp,uint seed){return vec4(0.);}
${between(environment, '    vec3 v2Water(', '\n  `;')}
${literal(winter, 'RENDER_V2_WINTER_GLSL')}
${between(render, 'float v2ShoreIceProgress(', '${RENDER_V2_FRESH_ICE_GLSL}')}
${literal(winter, 'RENDER_V2_FRESH_ICE_GLSL')}
${between(render, 'float v2SeaIceCover=', 'vec3 v2WaterAtEnv(')}
${literal(coast, 'RENDER_V2_COAST_GLSL').replace('uniform float uCoastWaves;', 'float uCoastWaves;')}
${between(shaders, 'float lakeBedTransmission(', 'float paperShore(')}
${freshTone}
void main() {
  int i=int(floor(gl_FragCoord.x/2.));
  vec4 a=texelFetch(uCases,ivec2(i,0),0),b=texelFetch(uCases,ivec2(i,1),0);
  vec4 c=texelFetch(uCases,ivec2(i,2),0),d=texelFetch(uCases,ivec2(i,3),0);
  vec4 e=texelFetch(uCases,ivec2(i,4),0),water=texelFetch(uCases,ivec2(i,5),0);
  uPx=a.z;uQuality=int(d.z);uV2Season=c.w;uMaterialClimate=d.xy;v2SeaPotential=d.w;uCoastWaves=e.x;
  vec2 delta=vec2(float(int(gl_FragCoord.x)%2),float(int(gl_FragCoord.y)))*uPx;
  vec2 world=a.xy+delta;
  vec3 s=vec3(b.x+dot(delta,b.yz),b.yz);float grad=length(s.yz);
  V2Env local;local.temperature=b.w;local.sand=c.x;local.moisture=c.y;local.mineral=c.z;
  float wKind=a.w,wDepth=max(-s.x,0.),wCover=1.,wSeaIce=0.,wFresh=0.,wEst=0.;
  float wLake=0.,lakeBed=0.,inlet=0.,riverLight=0.,riverFoam=0.,frozen=0.,forestResolvedShade=0.;
  vec3 wBase=vec3(${base.join(',')});
  vec3 painted=water.rgb/max(water.a,1e-3);
  float solid=smoothstep(.05,.15,painted.r-painted.b);
  if(wKind<1.5){
    float ramp=max(grad*uPx,1e-4);
    wCover=1.-clamp(s.x/ramp+.5,0.,1.);
    float running=water.a*(1.-solid);
    float mixingDepth=max(1.,3.+(running>.002?1.4*v2Pattern(vec3(world,0.),95.,uPx,uMaterialSeed+906u):0.));
    wEst=e.y>=0.?e.y:running*(1.-smoothstep(0.,mixingDepth,wDepth));wFresh=wEst;
  }else{
    bool still=wKind<2.5;
    wCover=e.w>0.?water.a:1.;
    if(e.w==1.){
      riverLight=clamp(painted.b-92./255.,-.18,.35);
      riverFoam=clamp((painted.g-.30)/.28,0.,1.);
      float shadow=1.-smoothstep(.10,.16,max(painted.g,max(painted.r,painted.b)));
      float damp=(1.-solid)*shadow*smoothstep(.005,.025,painted.g-max(painted.r,painted.b));
      wBase=mix(wBase,painted,wCover*solid*.72);wCover*=1.-solid;
      wBase*=1.-.3*wCover*damp;wCover*=1.-damp;
    }
    float distance=e.z;
    wDepth=still?v2LakeDepth(distance,grad):8.;wFresh=1.;
    if(still){
      wLake=smoothstep(150.,600.,distance);
      lakeBed=lakeBedTransmission(1.,10000.,distance,grad,world);
      inlet=max(e.y,0.)*exp2(-10000.*uPx/22.);
      wEst=inlet;lakeBed*=1.-inlet;
      riverLight=mix(riverLight,-.10,inlet);riverFoam*=1.-inlet;
    }
    float freeze=v2WinterFreeze(v2WinterClimate(s.x,0.));
    if(freeze>.001){
      vec4 sheet=v2FreshIce(world,uPx,freeze,step(freeze,.5),float(still),0.,0.);
      frozen=wCover*sheet.a;wBase=mix(wBase,sheet.rgb,frozen);wCover*=1.-sheet.a;
    }
  }
  vec3 color=wBase;
  if(wCover>0.){
    vec3 waterRgb=v2WaterColor(local,world,uPx,wCover,wKind,wDepth);
    if(wKind<1.5){wSeaIce=v2SeaIceCover;frozen=wCover*wSeaIce;}
    if(wEst>.002)waterRgb=mix(waterRgb,v2WaterColor(local,world,uPx,wCover,3.,8.),wEst*(1.-wSeaIce));
    color=mix(wBase,waterRgb,wCover);
  }
  ${between(shaders, '    if(uRenderV2>0&&v2w&&uV2WaterVisible==1&&!underdark){', '    if(uPaperMap==1&&v2w&&wCover>0.')}
  if(wKind<1.5)color=v2CoastSwell(color,world,s,uPx,wCover*(1.-wSeaIce));
  outColor=vec4(color,frozen);
}`;

const packed = [
  x => [...x.world, x.footprint, x.kind],
  x => [x.height, ...x.gradient, x.temperature],
  x => [x.sand, x.moisture, x.mineral, x.season],
  x => [x.annual, x.rain, Number(x.coarse), x.potential],
  x => [x.waves, x.plume === null ? -1 : x.plume / 255, x.lakeDistance, x.paint ? x.unpainted ? 2 : 1 : 0],
  x => (x.paint ?? [0, 0, 0, 0]).map(v => v / 255),
].flatMap(row => fixtures.flatMap(row));

const env = { ...process.env, VK_LOADER_DEVICE_ID_FILTER: '0x2684' };
delete env.MAGNA_TEST_ADAPTER_LUID;
delete env.DAWN_ADAPTER_LUID;
const browser = await chromium.launch({
  channel: 'chrome', headless: true, env,
  args: ['--use-angle=vulkan', '--enable-gpu', '--ignore-gpu-blocklist',
    '--disable-software-rasterizer', '--disable-gpu-shader-disk-cache'],
});
try {
  const page = await browser.newPage();
  const { renderer, pixels } = await page.evaluate(({ fs, packed, size, seed }) => {
    const canvas = document.createElement('canvas');
    canvas.width = size * 2;
    canvas.height = 2;
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: false });
    const debug = gl?.getExtension('WEBGL_debug_renderer_info');
    const renderer = debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
    if (!/Vulkan.*RTX 4090\s*\(0x0*2684\)/i.test(renderer)) throw Error('Wrong GPU ' + renderer);
    const program = gl.createProgram();
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    };
    compile(gl.VERTEX_SHADER, `#version 300 es
      void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(2.*p-1.,0.,1.);}`);
    compile(gl.FRAGMENT_SHADER, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const texture = (name, unit, format, width, height, channels, values) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, channels, gl.FLOAT, new Float32Array(values));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.uniform1i(gl.getUniformLocation(program, name), unit);
    };
    texture('uCases', 0, gl.RGBA32F, size, 6, gl.RGBA, packed);
    texture('uCoastDistance', 1, gl.R32F, 48, 48, gl.RED, Array.from({ length: 48 ** 2 }, (_, i) => (i % 48 + 0.5) * 50 - 600));
    gl.uniform1ui(gl.getUniformLocation(program, 'uMaterialSeed'), seed);
    gl.disable(gl.DITHER);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const raw = new Uint8Array(2 * size * 2 * 4);
    gl.readPixels(0, 0, 2 * size, 2, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    if (gl.getError() !== gl.NO_ERROR) throw Error('GPU readback failed');
    return { renderer, pixels: Array.from({ length: size }, (_, i) => [...raw.slice(i * 8, i * 8 + 4)]) };
  }, { fs, packed, size: fixtures.length, seed });
  const data = { renderer, browser: browser.version(), seed, base, palette, reach,
    cases: fixtures.map((x, i) => ({ ...x, gpu: pixels[i] })) };
  await writeFile(new URL('water_gpu.json', import.meta.url), JSON.stringify(data, null, 2) + '\n');
  console.log(`${fixtures.length} water probes captured from ${renderer}`);
} finally {
  await browser.close();
}
