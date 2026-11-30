import { V2_GROUND_MEAN, groundStandMeanGlsl } from '../../../../../rust/bridge/terrainRenderV2';
import { specializeShader } from '../../glVariants';
import { MOONLIGHT_GLSL } from '../../../render/materialLook';
import { GROUND_DECORATION, GROUND_GLSL, GROUND_SURFACE, GROUND_WATER_FINISH, GROUND_WATER_INPUTS } from './shaders';

/** Integer attachments keep renderability independent of EXT_color_buffer_float.
 * Slash pairs are float16. Bar pairs use fixed point for bounded values in [0, 2]. */
function plane(name: string, fields: readonly string[]) {
  const words = fields.map(field => {
    const color = field.includes('|');
    const [a, b] = field.split(color ? '|' : '/');
    const pack = color ? 'packUnorm2x16' : 'packHalf2x16';
    const unpack = color ? 'unpackUnorm2x16' : 'unpackHalf2x16';
    const vector = color ? `vec2(${a},${b})*.5` : `vec2(${a},${b})`;
    return {
      pack: b ? `${pack}(${vector})` : `floatBitsToUint(${a})`,
      read: (word: string) => {
        if (!b) return `${a}=uintBitsToFloat(${word});`;
        const value = `${unpack}(${word})`;
        const scale = color ? '*2.' : '';
        return `${a}=${value}.x${scale};${b}=${value}.y${scale};`;
      },
    };
  });
  const layers = Math.ceil(fields.length / 4);
  if (layers > 4) throw new Error(`WebGL2 bake plane ${name} exceeds four colour attachments`);
  const out = Array.from({ length: layers }, (_, i) => `layout(location=${i}) out highp uvec4 o${i};`).join('\n');
  const write = Array.from({ length: layers }, (_, i) => {
    const values = words.slice(i * 4, i * 4 + 4).map(word => word.pack);
    while (values.length < 4) values.push('0u');
    return `o${i}=uvec4(${values.join(',')});`;
  }).join('\n');
  const fetch = Array.from({ length: layers }, (_, i) => `uvec4 ${name}Data${i}=texelFetch(${name},ivec3(at,${i}),0);`).join('\n');
  const unpack = words.map(({ read }, i) => read(`${name}Data${Math.floor(i / 4)}[${i % 4}]`)).join('\n');
  return { name, layers, out, write, read: `${fetch}\n${unpack}`, sampler: `uniform highp usampler2DArray ${name};` };
}

const surface = plane('bSurface', ['s.x', 's.y', 's.z', 'landCover', 'raster.x', 'raster.y', 'raster.z', 'naturalMean']);
const environment = plane('bEnv', [
  'v2Here.temperature',
  'v2Here.moisture/v2Here.exposure',
  'v2ZoneWet/v2Here.mineral',
  'v2Here.sand/v2Here.clay',
  'v2Here.organic/v2Here.rock',
  'v2Here.grass/v2Here.woody',
  'v2Here.needle/v2Here.leaf',
  'v2Here.snow',
  'v2Here.tone/v2Here.glacier',
  'v2WinterFresh',
  'v2WinterThin/v2ZoneBare',
  'v2SnowTread.x/v2SnowTread.y',
  'v2GroundUnit.x/v2GroundUnit.y',
  'v2GroundUnit.z/v2GroundUnit.w',
  'v2GroundSite.x/v2GroundSite.y',
  'v2GroundSite.z/v2GroundSite.w',
]);
// The micro material uses the macro rock habit to shade steep faces, including distant coastal cliffs.
const macro = plane('bMacro', [
  'renderGuideBaseOpen.x|renderGuideBaseOpen.y',
  'renderGuideBaseOpen.z|surfaceRockShatter',
  'renderGuideBaseClosed.x|renderGuideBaseClosed.y',
  'renderGuideBaseClosed.z|renderGuideSediment.x',
  'renderGuideSediment.y|renderGuideSediment.z',
  'renderGuideWoods|renderGuideFlats',
  'renderGuideBeach|surfaceGroundBeach',
  'surfaceHerbTone.x|surfaceHerbTone.y',
  'surfaceRockSlope.x/surfaceRockSlope.y',
  'surfaceRockCavity.x',
  'surfaceGroundEnv.x/surfaceGroundEnv.y',
  'surfaceGroundEnv.z',
  'surfaceGroundShore',
  'surfaceRise',
  'surfaceStrataWeight|surfaceStreakWeight',
  'surfaceFacetWeight|surfaceRockMassive',
]);
const material = plane('bMaterial', [
  'm.albedo.x',
  'm.albedo.y',
  'm.albedo.z',
  'm.occlusion',
  'm.roughness/m.normal.y',
  'm.normal.x/m.normal.z',
  'v2MacroNormal.x/v2MacroNormal.y',
  'v2MacroNormal.z/renderGuideWoods',
  'v2FloorModulation/v2Foliage',
  'v2GroundSnow',
  'renderGuideOpen.x|renderGuideOpen.y',
  'renderGuideOpen.z|v2MacroCanopy.x',
  'v2MacroCanopy.y|v2MacroCanopy.z',
  'v2CrownGuide.x|v2CrownGuide.y',
  'v2CrownGuide.z|surfaceMicroTone.x',
  'surfaceMicroTone.y|surfaceMicroTone.z',
]);
const occupation = plane('bOccupation', [
  'm.albedo.x',
  'm.albedo.y',
  'm.albedo.z',
  'm.roughness/paperTendedShare',
  'm.normal.x/m.normal.y',
  'm.normal.z/v2OrchardShare',
  'renderGuideOpen.x',
  'renderGuideOpen.y',
  'renderGuideOpen.z',
  'paperCommonsShare/v2MeanEnabled',
  'v2MeanOpen.albedo.x|v2MeanOpen.albedo.y',
  'v2MeanOpen.albedo.z/v2MeanWeights.x',
  'v2MeanLitter.albedo.x|v2MeanLitter.albedo.y',
  'v2MeanLitter.albedo.z/v2MeanWeights.y',
  'v2MeanCrown.albedo.x|v2MeanCrown.albedo.y',
  'v2MeanCrown.albedo.z/v2MeanWeights.z',
]);
const land = plane('bLand', ['landColor.x', 'landColor.y', 'landColor.z', 'crownCover/forestResolvedShade']);
// After waterColor consumes the optical inputs, waterMix can reuse that attachment.
const waterInputs = plane('bWaterWork', ['wCover', 'wKind', 'wDepth', 'wEst']);
const waterOutput = plane('bWaterWork', ['color.x', 'color.y', 'color.z', 'coverage']);

const header = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n';
// The occupation pass evaluates the natural stand mean from the material pass's outputs.
const common = header + GROUND_GLSL.replace(V2_GROUND_MEAN, '');
const standMean = groundStandMeanGlsl('v2CrownGuide', 'v2Foliage', 'v2GroundSnow');
// Scratch is addressed within a strip. World, water and road coordinates still address the complete tile.
const bakeRow = 'uniform int uBakeRow;\n';
const pixel = (present: boolean) => `
  ivec2 at=ivec2(gl_FragCoord.xy)${present ? '-ivec2(0,uBakeRow)' : ''};
  vec2 tilePixel=gl_FragCoord.xy${present ? '' : '+vec2(0.,float(uBakeRow))'};
  ivec2 tileAt=ivec2(tilePixel);
  vec2 px=vec2(tilePixel.x,uCanvas.y-tilePixel.y);vec2 world=uOrigin+px*uPx;
  bool inside=all(greaterThanEqual(world,vec2(0.)))&&all(lessThanEqual(world,vec2(uMapW))); `;
const readSurface = `vec3 s,raster;float landCover;${surface.read}
  float grad=length(s.yz),coverage=1.-landCover;vec3 landS=vec3(max(s.x,1e-3),s.yz);`;
const readEnvironment = `${environment.read}v2Here.world=world;v2Here.footprint=uPx;v2Here.slope=grad;v2Here.seed=uMaterialSeed;`;
const guideShore = `
  renderGuideShore=1e9;renderGuideOpenness=0.;
  vec4 ring=textureLod(uShoreRing,(world-uShoreRingRect.xy)/uShoreRingRect.z,0.);
  if(landS.x<12. && length(landS.yz)<.5){renderGuideShore=ring.x;renderGuideOpenness=ring.y;}
  renderGuideShore=min(renderGuideShore,landS.x/max(length(landS.yz),.0001));
`;
const rgba = 'layout(location=0) out vec4 outColor;';
const crownData = 'uniform highp usampler2D uAux;';
const riverData = `const bool underdark=false;
  bool v2w=false;vec3 wBase=color;float wCover=0.,wKind=1.,wDepth=0.;
  ${GROUND_WATER_INPUTS.replaceAll('ivec2(gl_FragCoord.xy)', 'tileAt')}`;
const cover = `float crownCover=0.;
  vec3 landColor=vec3(0.),color=vec3(0.);`;
const pass = (declarations: string, body: string, defines: Record<string, number> = {}, constants: Record<string, number> = {}) =>
  specializeShader(common + bakeRow + declarations + '\nvoid main(){\n' + pixel(false) + body + '\n}', { uMode: 3, uRenderV2: 1, uForestBrushes: 0, uUnderdark: 0, uQuality: 0, ...constants }, { NATURAL: 0, ...defines });

/** One source and set of bindings per material stage, shared by the Satellite presets. */
export const BAKED_PASSES = {
  mask: {
    inputs: [],
    fragment: () =>
      pass(
        rgba,
        `
  if(!inside){outColor=vec4(0.);return;}
  ${GROUND_SURFACE}
  vec3 seaColor=sea(world),landColor=vec3(0.),color=seaColor*coverage;
  if(uRelief==0)color=mix(seaColor,uPaper,landCover);
  float crownCover=0.;
  v2WinterFresh=v2WinterFreeze(v2WinterClimate(landS.x,0.));
  ${riverData}
  ${GROUND_WATER_FINISH}
  outColor=vec4(color,coverage);`,
        {},
        { uGroundCapture: 1, uUseWaterLayer: 0, uWaterVisible: 1 },
      ),
  },
  surface: {
    inputs: [],
    output: surface,
    fragment: () =>
      pass(
        surface.out,
        `
  ${GROUND_SURFACE}
  naturalMean=surfaceMean4(world,max(300.,uFieldCell*2.));
  ${surface.write}`,
      ),
  },
  environment: {
    inputs: [[surface.name, 1]],
    output: environment,
    fragment: () =>
      pass(
        surface.sampler + environment.out,
        `
  ${readSurface}
  v2Here=v2Local(landS,world,naturalTpi(landS,world),uPx);
  ${environment.write}`,
      ),
  },
  macro: {
    inputs: [
      [surface.name, 1],
      [environment.name, 3],
    ],
    output: macro,
    fragment: () =>
      pass(
        surface.sampler + environment.sampler + macro.out,
        `
  ${readSurface}
  ${readEnvironment}
  ${guideShore}
  surfaceGroundReadInputs(world,uPx);
  vec3 base=level(0,world);
  earthMaterial(base,world,max(uPx,1.),naturalTpi(base,world),renderGuideShore,renderGuideOpenness);
  ${macro.write}`,
      ),
  },
  material: {
    inputs: [
      [surface.name, 1],
      [environment.name, 3],
      [macro.name, 5],
    ],
    output: material,
    fragment: () =>
      pass(
        surface.sampler + environment.sampler + macro.sampler + material.out,
        `
  ${readSurface}
  ${readEnvironment}
  ${macro.read}
  ${guideShore}
  vec3 base=level(0,world);
  surfaceGroundHeight=base.x;surfaceGroundGradient=base.yz;
  v2OccupationShare=v2OccupationShares(world);
  surfaceGroundReadInputs(world,uPx);
  surfaceGroundSand=v2GroundUnit.x;surfaceGroundStony=clamp(v2GroundUnit.y+v2GroundUnit.z,0.,1.);
  GroundMaterial m=v2GroundEnv(v2Here,landS,world,uPx,uLight.xzy,uLight2.xzy,uRockStrength,renderGuideBaseOpen);
  ${material.write}`,
      ),
  },
  occupation: {
    inputs: [
      [environment.name, 3],
      [material.name, 5],
      [macro.name, 1],
    ],
    output: occupation,
    fragment: () =>
      pass(
        environment.sampler + material.sampler + macro.sampler + occupation.out,
        `
  ${environment.read}
  GroundMaterial m;
  ${macro.read}
  ${material.read}
  vec3 opened=renderGuideOpen,light=uLight.xzy,light2=uLight2.xzy;
  float footprint=uPx,strength=uRockStrength;
  ${standMean}
  applyGroundOccupation(m,world,uPx);
  ${occupation.write}`,
      ),
  },
  crowns: {
    inputs: [],
    fragment: () =>
      pass(
        'layout(location=0) out highp uvec4 outAux;',
        `
  uvec3 hit=uForest==1?forestCanopyPack(forestCanopyNear(forestPrep(world,uPx),normalize(uLight.xzy))):uvec3(0u);
  outAux=uvec4(hit,0u);`,
        { AUX_PASS: 1 },
      ),
  },
  land: {
    inputs: [
      [occupation.name, 1],
      [surface.name, 5],
      [environment.name, 6],
      [macro.name, 3],
      [material.name, 11],
    ],
    output: land,
    fragment: () =>
      pass(
        occupation.sampler + surface.sampler + environment.sampler + macro.sampler + material.sampler + land.out,
        `
  ${readSurface}
  ${readEnvironment}
  ${macro.read}
  GroundMaterial m;
  ${material.read}
  v2MeanOpen=m;v2MeanLitter=m;
  ${occupation.read}
  if(v2MeanEnabled>.5)v2MeanLitter.occlusion*=.72;
  v2MeanCrown.normal=v2MacroNormal;v2MeanCrown.roughness=.9;v2MeanCrown.occlusion=1.;
  if(uForest==1)applyForest(m,world,uPx,uLight.xzy);
  if(uPaperMap==1){
    vec3 canopyHue=groundToDisplay(m.albedo),luma=vec3(.2126,.7152,.0722);
    applyPaperMap(m,world,uPx);
    vec3 paper=groundToDisplay(m.albedo);
    m.albedo=groundToLinear(mix(paper,canopyHue*dot(paper,luma)/max(dot(canopyHue,luma),.02),forestSeason().x*forestMapCover));
  }
  vec4 ring=textureLod(uShoreRing,(world-uShoreRingRect.xy)/uShoreRingRect.z,0.);
  v2ReliefSet(ring.ba,mix(level(0,world).yz,landS.yz,sstep(1.5,3.,uPx/uFieldCell)));
  vec3 landColor=v2DisplayShoulder(v2ShadeGround(m,vec3(0.,1.,0.),uLight.xzy,uLight2.xzy,uRockStrength));
  float crownCover=forestResolvedCover;
  ${land.write}`,
        { AUX_TEXTURE: 1 },
      ),
  },
  waterInputs: {
    inputs: [
      [surface.name, 5],
      [environment.name, 6],
    ],
    output: waterInputs,
    fragment: () =>
      pass(
        surface.sampler + environment.sampler + waterInputs.out,
        `
  ${readSurface}
  ${readEnvironment}
  ${cover}
  ${riverData}
  if(!inside||!v2w||uV2WaterVisible==0)wCover=0.;
  ${waterInputs.write}`,
      ),
  },
  waterColor: {
    inputs: [
      [surface.name, 5],
      [environment.name, 6],
      [waterInputs.name, 11],
    ],
    fragment: () =>
      pass(
        surface.sampler + environment.sampler + waterInputs.sampler + rgba,
        `
  ${readSurface}
  ${readEnvironment}
  float wCover,wKind,wDepth,wEst,wSeaIce=0.;
  ${waterInputs.read}
  if(wCover<=0.){outColor=vec4(0.);return;}
  vec3 wc=vec3(0.);
  for(int i=0;i<2;i++){
    if(i==1&&wEst<=.002)break;
    vec3 c=v2WaterColor(v2Here,world,uPx,wCover,i==0?wKind:3.,i==0?wDepth:8.);
    if(i==0&&wKind<1.5)wSeaIce=v2SeaIceCover;
    wc=i==0?c:mix(wc,c,wEst*(1.-wSeaIce));
  }
  outColor=auxUnpack4x8(auxPack4x8(vec4(clamp(wc,0.,1.),1.-wSeaIce*254./255.)));`,
      ),
  },
  waterMix: {
    inputs: [
      [surface.name, 5],
      [environment.name, 6],
      [land.name, 11],
      ['bWaterColor', 15],
    ],
    output: waterOutput,
    fragment: () =>
      pass(
        surface.sampler + environment.sampler + land.sampler + 'uniform sampler2D bWaterColor;' + waterOutput.out,
        `
  ${readSurface}
  ${readEnvironment}
  float crownCover;vec3 landColor;
  ${land.read}
  if(uGroundCapture==1){landColor=vec3(0.);crownCover=0.;forestResolvedShade=0.;}
  vec3 seaColor=sea(world);
  vec3 color=uGroundCapture==1 ? seaColor*coverage : mix(seaColor,landColor,landCover);
  if(uRelief==0)color=mix(seaColor,uPaper,landCover);
  if(uHasCave==2&&landCover>0.){
    vec4 bed=texelFetch(uCave,clamp(ivec2(px),ivec2(0),ivec2(uCanvas)-1),0);
    color=mix(color,bed.rgb*(1.-.32*forestResolvedShade),bed.a*landCover*(1.-crownCover));
  }
  ${riverData}
  if(v2w&&uV2WaterVisible==1&&wCover>0.){
    vec4 aux=texelFetch(bWaterColor,at,0);
    if(aux.a>0.){color=mix(wBase,aux.rgb,wCover);if(wKind<1.5)wSeaIce=clamp((1.-aux.a)*255./254.,0.,1.);}
  }
  ${GROUND_WATER_FINISH}
  ${waterOutput.write}`,
      ),
  },
  present: {
    inputs: [
      [surface.name, 5],
      [waterOutput.name, 6],
      ['uAux', 15],
    ],
    fragment: () => `${header}${bakeRow}
uniform vec2 uCanvas,uOrigin;
uniform float uPx,uMapW,uAlpha,uDpr,uStep,uThinW,uIndexW,uThinA,uIndexA,uFlatSlope;
uniform int uBase,uGroundCapture,uNight,uContours,uHasOverlay,uFrame;
const int uMode=3;
uniform vec4 uForestTrees;
uniform vec3 uBackground,uContourColor,uFrameColor;
uniform sampler2D uOverlay;
${MOONLIGHT_GLSL}
${surface.sampler}${waterOutput.sampler}${crownData}${rgba}
void main(){${pixel(true)}
  if(uForestTrees.w==-4.){
    uvec2 meta=texelFetch(uAux,at,0).xy;
    outColor=vec4(vec3((meta.x>>16u)&255u,meta.x>>24u,meta.y>>24u)/255.,1.);return;
  }
  if(!inside){
    if(uBase==0)discard;
    outColor=uGroundCapture==1?vec4(0.):vec4(uBackground,1.);return;
  }
  float naturalMean;
  ${readSurface}
  vec3 color;
  ${waterOutput.read}
  if(uNight==1&&uGroundCapture==0)color=moonlight(color);
  ${GROUND_DECORATION}
  outColor=vec4(color,uGroundCapture==1?coverage:uAlpha);
}`,
  },
} satisfies Record<string, { inputs: readonly (readonly [string, number])[]; output?: { name: string; layers: number }; fragment(): string }>;

export type BakedPass = keyof typeof BAKED_PASSES;

// Water inputs and water mix overwrite the same plane after the water colour pass.
const BAKE_PLANES = [surface, environment, macro, material, occupation, land, waterInputs];
export const BAKE_PLANES_BY_NAME = new Map(BAKE_PLANES.map(plane => [plane.name, plane]));
export const BAKE_BYTES_PER_PIXEL = BAKE_PLANES.reduce((bytes, plane) => bytes + 16 * plane.layers, 20); // RGBA32UI crowns + RGBA8 water colour
