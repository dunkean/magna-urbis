import { INSPECTION_GLSL } from './inspection';
import { STREET_SURFACE_GLSL } from '../../render/world/streetSurface';
import { BUILDING_GRAIN_GLSL } from '../../render/world/buildingsShader';
import { HOUSE_SURFACE_GLSL, HouseSurfaceTexture } from '../../render/houseSurfaceTexture';
/** The opened house on a canvas of its own: turned by hand, drawn only when something changes. */
import { FLOOR_PATTERN_GLSL } from '../../render/world/openHousesLayer';
import { STRIDE, type HouseModel } from './model';
import type { Point } from './contract';

const FOV = 0.6,
  /** Radians a second, as the turntable of the whole building. */
  SPIN = 0.32,
  SHADOW = 1536;
const VERTEX = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c; layout(location=3) in vec3 f;
uniform mat4 view, sun; out vec3 vn, vc, vs; out vec3 vf; out vec3 vp;
void main(){ vn=n; vc=c; vf=f; vp=p; vec4 s=sun*vec4(p+n*.03,1.); vs=s.xyz*.5+.5; gl_Position=view*vec4(p,1.); }`;
// Same UVs, textures, close-up relief and eave shading as the MU Extra pass.
// The condition adds local wear in object space so marks don't swim on orbit.
const EXTRA = `
uniform float exposure;
#define HOUSE_CLOSE_INSPECTION
uniform bool ultra, premium, modernStudio, medina;
uniform vec3 eye;
vec3 reliefNormal;
float cavity=1., reliefDepth=.016, gloss=.03, roofRelief=0.;
float buildingLight(vec3 n){return .5+max(0.,dot(n,light));}
vec3 roofSunDirection(){return light;}
${BUILDING_GRAIN_GLSL}
${HOUSE_SURFACE_GLSL}
${STREET_SURFACE_GLSL}
float wearNoise(vec2 p){
  vec2 i=floor(p),a=smoothstep(vec2(0.),vec2(1.),fract(p));
  return mix(mix(floorHash(i),floorHash(i+vec2(1,0)),a.x),
             mix(floorHash(i+vec2(0,1)),floorHash(i+vec2(1)),a.x),a.y);
}
vec3 exterior(vec3 c){
  float layer=floor(-vf.z+.5);
  vec3 chart=vec3(vf.xy, -vf.z-layer>.125 ? vf.y : 2.);
  // Match the metric material class, relief and street finish of MU.
  int cls=int(floor(fract(-vf.z-layer+.001)*256.))%64;
  vec3 n=normalize(vn);
  float fp=length(abs(dFdx(vp))+abs(dFdy(vp)));
  vec3 paint=pow(max(c,vec3(0.)),vec3(1./2.2));
  if(premium){
    if(cls>0 && cls<=13 && cls!=6 && n.y>.09){
      roofRelief=cls>=7 && cls<=10 ? .58 : 1.;
      // Bend pigment and height together. The chart is in metres, so
      // courses stay registered while the camera moves along a slope.
      if(cls<=5 || cls==11){
        vec2 q=chart.xy;
        chart.xy+=(.78+.26*exposure)*vec2(.029*(wearNoise(q*.81)-.5),
          .048*(wearNoise(q*vec2(.93,.46)+3.7)-.5));
      }
    }
    bool hard=cls==19 || cls==22 || cls==23 || cls==24 || cls==27 || cls==29 || cls==30;
    bool metal=cls==16 || cls==31;
    reliefDepth=metal?.006:hard?.032:cls==7 || cls==8?.038:cls<19?.024:.014;
    gloss=metal?.23:hard?.037:cls<19?.074:.045;
  }
  if(premium && (cls==7 || cls==8 || cls==9)){
    // Coherent straw bundles flow downhill even on long, uninterrupted pans.
    float clump=wearNoise(chart.xy*vec2(3.2,.39)+1.4);
    chart.x+=.053*(clump-.5);
    chart.y+=.072*(wearNoise(chart.xy*vec2(1.7,.45))-.5);
    paint*=mix(vec3(.71,.66,.59),vec3(1.02,.96,.85),clump);
    gloss=.012;
  }
  if(premium && (cls==24 || cls==14 || cls==19 || cls==15)){
    // Broad efflorescence and rain wash must not repeat every three
    // metres. Anchor the patina to the building, even across a UV seam.
    bool earth=cls==24 || cls==14;
    vec2 pos=abs(n.y)>.68 ? vp.xz : vec2(vp.x*n.z-vp.z*n.x,-vp.y);
    float field=wearNoise(pos*.74+.28*wearNoise(pos*2.7));
    float wash=wearNoise(pos*vec2(6.7,.85)+.32*field);
    float dust=smoothstep(.33,.86,.72*field+.28*wash);
    if(medina && earth) dust=.43+.31*(dust-.5);
    paint*=mix(vec3(.89,.834,.776),vec3(1.057,1.083,1.11),dust);
    if(!earth)paint=mix(pow(max(c,vec3(0.)),vec3(1./2.2)),paint,.46);
    reliefDepth=earth?.018:.009;
    gloss=earth?.007:.018;
  }
  vec3 skin=craftedSurface(paint,layer,n,vp,chart,float(cls),fp);
  if(premium && medina && (cls==24 || cls==14)){
    skin=mix(paint,skin,.69);
    reliefNormal=normalize(mix(n,reliefNormal,.70));
  }
  if(premium && modernStudio && (cls==30 || cls==16 || cls==31)){
    reliefNormal=normalize(mix(n,reliefNormal,.39));
    skin=mix(paint,skin,.83);
  }
  if(premium && cls>0 && cls<31 && fp<.042){
    // Grain smaller than an atlas texel, filtered in metres. Avoid
    // embossing the pigment of every wall as though it were cut stone.
    bool mineral=cls==24 || cls==14 || cls==19 || cls==15 || cls==22 || cls==23 || cls==29 || cls==30;
    bool fibre=cls==7 || cls==8 || cls==9 || cls==11;
    vec2 frequency=fibre ? vec2(155.,6.) : vec2(104.,104.);
    vec2 q=chart.xy*frequency;
    vec2 footprint=fwidth(q);
    float keep=1.-smoothstep(.42,1.7,max(footprint.x,footprint.y));
    float pores=wearNoise(q)-.5;
    float grit=wearNoise(q*.39+3.1)-.5;
    float strength=mineral?.168:fibre?.215:.073;
    float detail=pores*keep+.54*grit*(1.-smoothstep(.013,.042,fp));
    if(medina && (cls==24 || cls==14)) detail*=.35;
    if(modernStudio)detail*=.32;
    skin*=1.+strength*detail;
    vec3 gx=cross(dFdy(vp),n),gy=cross(n,dFdx(vp));
    float det=dot(dFdx(vp),gx);
    vec3 slope=dFdx(detail)*gx+dFdy(detail)*gy;
    if(abs(det)>1e-10)reliefNormal=normalize(reliefNormal-slope/det*(mineral?.0019:.00094));
  }
  vec3 ink=pow(max(skin,vec3(0.)),vec3(2.2));
  // Grain and tool marks belong to the stock, even when it is new.
  // Exposure controls bleaching, runoff and dirt, never texture opacity.
  float age=exposure<0. ? .07 : .31+.69*exposure;
  vec3 p=vp;
  vec2 uv=abs(vn.y)>.72 ? p.xz : vec2(p.x*vn.z-p.z*vn.x,p.y*.37);
  float patches=wearNoise(uv*.52)+.42*wearNoise(uv*1.7)+.21*wearNoise(uv*5.);
  float streak=wearNoise(uv*vec2(5.,1.35));
  float damp=(1.-smoothstep(.0,1.4,p.y+.38*patches))*.47;
  float stain=smoothstep(.72,1.35,patches+.16*streak)*.35+damp;
  if(modernStudio || medina)age*=.55;
  float grey=dot(ink,vec3(.21,.72,.07));
  if(cls==20 || cls==21 || cls==11){
    float run=wearNoise(uv*vec2(16.,2.)+.56*streak);
    float bleach=smoothstep(.15,.94,.46*patches+.41*run+.17*streak);
    // Silver the exposed boards but retain honey in protected areas.
    float silver=age*(.13+.66*bleach);
    ink=mix(ink,vec3(1.04,1.,.94)*grey,silver);
    ink*=mix(vec3(.71,.64,.58),vec3(1.07,1.08,1.11),bleach);
    ink*=1.-age*(damp*.65+.24*smoothstep(.46,.93,run));
  }
  return mix(ink,mix(ink,vec3(grey),.32)*vec3(.86,.84,.78)*(1.-stain),age);
}`;
const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vn, vc, vs, vf, vp; uniform sampler2DShadow shade; uniform vec3 light; uniform float edge; out vec4 o;
${FLOOR_PATTERN_GLSL}
vec3 surfacePattern(vec3 c,vec3 f){
  vec2 a=fwidth(f.xy); float k=floor(f.z+.5);
  if(k==9.){
    vec2 p=f.xy;
    float beam=max(floorLine(p.x/1.65,1.65,a.x*2.),floorLine(p.y/2.6,2.6,a.y*2.));
    float brace=min(abs(fract(p.x/1.65)-fract(p.y/2.6)),abs(fract(p.x/1.65)+fract(p.y/2.6)-1.));
    beam=max(beam,(1.-smoothstep(.017,.045,brace))*(1.-smoothstep(.035,.22,max(a.x,a.y))));
    return c*mix(1.,.26,beam);
  }
  if(k==10.) return floorPattern(c,vec3(f.yx,1.));
  if(k==11.){
    float rib=.87+.26*smoothstep(-.8,.85,sin(f.x*31.4));
    rib=mix(rib,1.,smoothstep(.025,.16,a.x));
    float row=floor(f.y/.34);
    return c*rib*(.91+.18*floorTone(vec2(floor(f.x/.20),row),.20,max(a.x,a.y)))*(1.-.33*floorLine(f.y/.34,.34,a.y));
  }
  if(k==12.){
    float seam=floorLine(f.x/.62,.62,a.x), row=floor(f.x/.62);
    return c*(.91+.15*floorTone(vec2(row,7.),.62,a.x))*(1.-.32*seam);
  }
  if(k==13.) return floorPattern(c,vec3(f.xy*vec2(2.6,2.3),2.));
  if(k==14.) return floorPattern(c,vec3(f.xy*vec2(3.2,3.8),2.));
  if(ultra && k==16.)return c;
  if(k==15.) {
    if(premium)return forecourt(vp.xz);
    vec2 p=vp.xz;
    vec2 d=max(fwidth(p),vec2(.0001));
    vec2 big=abs(fract(p/5.+.5)-.5)*5./d;
    vec2 fine=abs(fract(p+.5)-.5)/d;
    float grid=1.-smoothstep(.15,.82,min(big.x,big.y));
    float minor=(1.-smoothstep(.1,.65,min(fine.x,fine.y)))*(1.-smoothstep(.08,.2,max(d.x,d.y)));
    float grain=wearNoise(p*2.)*.022+wearNoise(p*.21)*.065;
    return vec3(.33,.31,.255)*(1.+grain-grid*.14-minor*.065);
  }
  return floorPattern(c,f);
}
void main(){
  reliefNormal=normalize(vn);
  vec3 c=vf.z<-.5 ? exterior(vc) : surfacePattern(vc,vf);
  if(vf.z>19.5){ o=vec4(pow(c*1.5,vec3(1./2.2)),1.); return; }
  float lit=0.; if(ultra)lit=filteredSun();else { for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) lit+=texture(shade,vec3(vs.xy+vec2(i,j)*(ultra?.68:1.3)/${SHADOW}.,vs.z-(ultra?.00058:.0012)));
  lit/=9.; }
  vec3 n=reliefNormal;
  if(ultra && vf.z>.5 && vf.z<15.5){
    // Floor seams and interior linings already have metric procedural
    // patterns. Use their local height slope, including rotated rooms.
    vec3 rx=cross(dFdy(vp),n),ry=cross(n,dFdx(vp));
    float det=dot(dFdx(vp),rx);
    float height=.007*clamp(dot(c/max(vc,vec3(.008)),vec3(.21,.72,.07)),.0,1.3);
    vec3 grad=dFdx(height)*rx+dFdy(height)*ry;
    if(abs(det)>1e-10)n=normalize(n-grad/det);
  }
  float d=max(0.,dot(n,light));
  vec3 sky=mix(vec3(.30,.27,.25),vec3(.52,.55,.60),n.y*.5+.5);
  vec3 a=c*(sky+vec3(1.02,.93,.78)*d*lit);
  if(premium)a=inspectLight(c,n,lit,d);
  float far=smoothstep(edge*.72,edge,length(vp.xz));
  o=vec4(pow(a,vec3(1./2.2)),1.)*(1.-far);
}`;
const DEPTH = `#version 300 es
layout(location=0) in vec3 p; uniform mat4 sun; void main(){ gl_Position=sun*vec4(p,1.); }`;

type V3 = [number, number, number];
const unit = (v: V3): V3 => {
    const l = Math.hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  },
  cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Looking from `eye` at `at`, y up; `project` takes view coordinates (column major). */
function look(eye: V3, at: V3, project: number[]): Float32Array {
  const z = unit([eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]),
    x = unit(cross([0, 1, 0], z)),
    y = cross(z, x),
    v = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1],
    out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += project[k * 4 + r] * v[c * 4 + k];
  return out;
}
export interface Orbit {
  yaw: number;
  pitch: number;
  zoom: number;
}

export class HouseView {
  readonly orbit: Orbit = { yaw: 0, pitch: 0.95, zoom: 1 };
  private readonly gl: WebGL2RenderingContext;
  private readonly draws: WebGLProgram;
  private readonly depths: WebGLProgram;
  private readonly array: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;
  private readonly surfaces: HouseSurfaceTexture;
  private shade: WebGLTexture;
  private ultra = false;
  private premium = false;
  private cameraDepth?: { texture: WebGLTexture; target: WebGLFramebuffer; w: number; h: number };
  private readonly target: WebGLFramebuffer;
  private readonly abort = new AbortController();
  private readonly resize: ResizeObserver;
  private model?: HouseModel;
  private aim: [number, number] = [0, 0];
  private shaded = false;
  private needsFit = false;
  private frame = 0;
  /** Fingers and buttons on the picture, by pointer. */
  private readonly held = new Map<number, { x: number; y: number }>();
  private turning = false;
  private last = 0;

  /** `drawn`: after each picture, with what puts a point of the map on it (CSS pixels). */
  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly drawn: (project: (p: Point, height: number) => [number, number], camera: Float32Array) => void,
    lost: () => void,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true });
    if (!gl) throw new Error('WebGL2 is unavailable.');
    this.gl = gl;
    this.surfaces = new HouseSurfaceTexture(gl);
    this.draws = this.program(VERTEX, FRAGMENT.replace('vec3 surfacePattern',EXTRA+INSPECTION_GLSL+'\nvec3 surfacePattern'));
    this.depths = this.program(DEPTH, `#version 300 es\nprecision mediump float; void main(){}`);
    this.array = gl.createVertexArray()!;
    this.buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, STRIDE * 4, i * 12);
    }
    this.target = gl.createFramebuffer()!;
    this.shade = this.shadowMap();

    const { signal } = this.abort;
    this.resize = new ResizeObserver(() => this.request());
    this.resize.observe(canvas);
    canvas.addEventListener('webglcontextlost', lost, { signal });
    const { held } = this;
    canvas.addEventListener(
      'pointerdown',
      event => {
        held.set(event.pointerId, { x: event.clientX, y: event.clientY });
        canvas.setPointerCapture(event.pointerId);
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      event => {
        const from = held.get(event.pointerId);
        if (!from) return;
        const [dx, dy] = [event.clientX - from.x, event.clientY - from.y],
          other = [...held].find(([id]) => id !== event.pointerId)?.[1];
        held.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (other) this.zoomBy(Math.hypot(from.x - other.x, from.y - other.y) / Math.max(1, Math.hypot(event.clientX - other.x, event.clientY - other.y)));
        else if (event.buttons & 6 || event.shiftKey) this.slide(dx, dy);
        else {
          this.orbit.yaw -= dx * 0.008;
          this.orbit.pitch = Math.max(0.15, Math.min(1.55, this.orbit.pitch + dy * 0.008));
        }
        this.request();
      },
      { signal },
    );
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(name, event => void held.delete(event.pointerId), { signal });
    canvas.addEventListener('contextmenu', event => event.preventDefault(), { signal });
    canvas.addEventListener(
      'wheel',
      event => {
        event.preventDefault();
        this.zoomBy(Math.exp(event.deltaY * 0.001));
      },
      { signal, passive: false },
    );
    canvas.addEventListener(
      'keydown',
      event => {
        const turn = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[event.key];
        if (turn) {
          this.orbit.yaw += turn[0];
          this.orbit.pitch = Math.max(0.15, Math.min(1.55, this.orbit.pitch + turn[1]));
          this.request();
        } else if (event.key === '+' || event.key === '-') this.zoomBy(event.key === '+' ? 0.85 : 1.18);
        else return;
        event.preventDefault();
      },
      { signal },
    );
  }
  /** Turns by itself, until a hand takes it. */
  set spinning(on: boolean) {
    this.turning = on;
    this.last = 0;
    if (on) this.request();
  }
  private zoomBy(by: number): void {
    this.orbit.zoom = Math.max(0.2, Math.min(2.2, this.orbit.zoom * by));
    this.request();
  }
  private slide(dx: number, dy: number): void {
    if (!this.model) return;
    const metres = (2 * this.distance() * Math.tan(FOV / 2)) / this.canvas.clientHeight,
      { yaw } = this.orbit,
      far = this.model.radius;
    this.aim[0] = Math.max(-far, Math.min(far, this.aim[0] - (dx * Math.cos(yaw) + dy * Math.sin(yaw)) * metres));
    this.aim[1] = Math.max(-far, Math.min(far, this.aim[1] + (dx * Math.sin(yaw) - dy * Math.cos(yaw)) * metres));
  }
  private depthPass(w:number,h:number,view:Float32Array,count:number) {
    const gl=this.gl;
    if(!this.cameraDepth) this.cameraDepth={texture:gl.createTexture()!,target:gl.createFramebuffer()!,w:0,h:0};
    const depth=this.cameraDepth;
    gl.bindFramebuffer(gl.FRAMEBUFFER,depth.target);
    if(w!==depth.w || h!==depth.h) {
      gl.bindTexture(gl.TEXTURE_2D,depth.texture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,w,h,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth.texture,0);
      depth.w=w;
      depth.h=h;
    }
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.depths);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.depths,'sun'),false,view);
    gl.drawArrays(gl.TRIANGLES,0,count);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  }
  private shadowMap(): WebGLTexture {
    const gl=this.gl, shade=gl.createTexture()!;
    const size=this.ultra ? SHADOW*2 : SHADOW;
    gl.bindTexture(gl.TEXTURE_2D, shade);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
    for (const [name, value] of [
      [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shade, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return shade;
  }
  private program(vertex: string, fragment: string): WebGLProgram {
    const { gl } = this,
      program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'The 3D view could not be prepared.');
    return program;
  }

  /** `face`: turns to the front of the house, for a new one. */
  show(model: HouseModel, face: boolean, ultra = false, aaa = false): void {
    this.premium = ultra || aaa;
    const { gl } = this;
    if (ultra !== this.ultra) {
      this.ultra = ultra;
      const previous = this.shade;
      this.shade = this.shadowMap();
      gl.deleteTexture(previous);
    }
    this.canvas.classList.toggle('ultra',this.premium);
    this.model = model;
    this.shaded = false;
    if (face) this.reset();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, model.data, gl.STATIC_DRAW);
    this.request();
  }
  /** A contact sheet copies the frame before the browser clears WebGL. */
  drawStill(model: HouseModel) {
    this.show(model, true);
    cancelAnimationFrame(this.frame);
    this.frame=0;
    this.draw(performance.now());
  }
  reset(): void {
    if (!this.model) return;
    Object.assign(this.orbit, { yaw: this.model.facing + (this.canvas.closest('.atelier .model') ? 0.46 : 0.3), pitch: this.model.pitch ?? 0.95, zoom: 1 });
    this.aim = [0, 0];
    this.needsFit = !this.canvas.clientWidth || !this.canvas.clientHeight;
    if (!this.needsFit) this.fit();
    this.request();
  }
  request(): void {
    if (!this.frame && !this.abort.signal.aborted) this.frame = requestAnimationFrame(time => ((this.frame = 0), this.draw(time)));
  }
  private distance(): number {
    const { clientWidth: w, clientHeight: h } = this.canvas,
      half = Math.atan(Math.tan(FOV / 2) * Math.min(1, w / Math.max(1, h))),
      { radius, bounds } = this.model!,
      size = bounds ? Math.hypot(radius, (bounds[1] - bounds[0]) / 2) : radius;
    return ((size + 1) / Math.sin(half)) * 0.8 * this.orbit.zoom;
  }
  /** Steps back just enough to see the whole house. */
  private fit(): void {
    const { yaw, pitch } = this.orbit,
      { corners, centre, floor, bounds } = this.model!,
      vertical = bounds ? bounds.map(y => y - floor - 0.6) : [-floor - 0.6, 1.4],
      tall = Math.tan(FOV / 2) * 0.86,
      wide = (tall * this.canvas.clientWidth) / Math.max(1, this.canvas.clientHeight);
    let least = 0;
    for (const p of corners)
      for (const y of vertical) {
        const [x, z] = [p.x - centre.x, p.y - centre.y],
          near = x * Math.sin(yaw) + z * Math.cos(yaw);
        least = Math.max(least, near * Math.cos(pitch) + y * Math.sin(pitch) + Math.max(Math.abs(x * Math.cos(yaw) - z * Math.sin(yaw)) / wide, Math.abs(y * Math.cos(pitch) - near * Math.sin(pitch)) / tall));
      }
    if (least) this.orbit.zoom = Math.max(0.2, Math.min(2.2, least / this.distance()));
  }
  private draw(time: number): void {
    const { gl, canvas, model } = this,
      dpr = Math.min(2, (devicePixelRatio || 1) * (this.ultra ? 1.5 : 1)),
      [w, h] = [Math.round(canvas.clientWidth * dpr), Math.round(canvas.clientHeight * dpr)];
    if (!model || !w || !h || gl.isContextLost()) return;
    if (this.needsFit) {
      this.needsFit = false;
      this.fit();
    }
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    if (this.turning && !this.held.size) {
      if (this.last) this.orbit.yaw += Math.min(0.1, (time - this.last) / 1000) * SPIN;
      this.last = time;
      this.request();
    } else this.last = 0;
    const { yaw, pitch } = this.orbit,
      edge = model.radius + 7,
      light = this.premium && model.studio!=='modern' ? unit([Math.sin(model.facing-0.64),.98,Math.cos(model.facing-0.64)]) : unit([-0.5, 1.05, 0.38]),
      height = model.bounds ? Math.max(0, model.bounds[1]) : 0,
      wide = 1 / (edge + 1 + height * 0.51),
      reach = Math.max(60, edge + height + 10),
      depth = reach * 2 - 10,
      sun = look([light[0] * reach, light[1] * reach, light[2] * reach], [0, 0, 0], [wide, 0, 0, 0, 0, wide, 0, 0, 0, 0, -2 / depth, 0, 0, 0, -1 - 10 / depth, 1]);
    gl.bindVertexArray(this.array);
    gl.enable(gl.DEPTH_TEST);
    if (!this.shaded) {
      this.shaded = true;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
      const size=this.ultra ? SHADOW*2 : SHADOW;
      gl.viewport(0, 0, size, size);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.depths);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.depths, 'sun'), false, sun);
      gl.drawArrays(gl.TRIANGLES, 0, model.count);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    const distance = this.distance(),
      at: V3 = [this.aim[0], model.floor + 0.6, this.aim[1]],
      eye: V3 = [at[0] + Math.sin(yaw) * Math.cos(pitch) * distance, at[1] + Math.sin(pitch) * distance, at[2] + Math.cos(yaw) * Math.cos(pitch) * distance],
      f = 1 / Math.tan(FOV / 2),
      extent = 2 * edge + height,
      [near, far] = [Math.max(0.3, distance - extent), distance + extent],
      view = look(eye, at, [f / (w / h), 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
    gl.viewport(0, 0, w, h);
    if(this.ultra)this.depthPass(w,h,view,model.count);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.draws);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.draws, 'view'), false, view);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.draws, 'sun'), false, sun);
    gl.uniform3f(gl.getUniformLocation(this.draws, 'light'), ...light);
    gl.uniform1f(gl.getUniformLocation(this.draws, 'edge'), edge);
    gl.uniform1i(gl.getUniformLocation(this.draws,'modernStudio'),Number(this.premium && model.studio==='modern'));
    gl.uniform1i(gl.getUniformLocation(this.draws,'medina'),Number(this.premium && model.studio==='medina'));
    gl.uniform1i(gl.getUniformLocation(this.draws,'premium'),Number(this.premium));
    gl.uniform1i(gl.getUniformLocation(this.draws,'ultra'),Number(this.ultra));
    gl.uniform3f(gl.getUniformLocation(this.draws,'eye'),...eye);
    gl.uniform2f(gl.getUniformLocation(this.draws,'depthRange'),near,far);
    gl.uniform1i(gl.getUniformLocation(this.draws,'cameraDepth'),2);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D,this.ultra ? this.cameraDepth!.texture : null);
    gl.activeTexture(gl.TEXTURE0);
    // A cold atlas may wait for MU's material sheet. Resume on a future
    // frame instead of blocking the editor while the image decodes.
    if(model.exposure!==undefined || this.ultra){
      let ready;
      do {
        ready=this.surfaces.ready;
        if(this.surfaces.step())break;
        if(ready===this.surfaces.ready){this.request();break;}
      }while(!gl.isContextLost());
    }
    if(this.premium)this.surfaces.enableRoofRelief();
    gl.uniform1f(gl.getUniformLocation(this.draws,'exposure'),model.exposure??0);
    gl.uniform1i(gl.getUniformLocation(this.draws,'uHouseSurface'),1);
    gl.uniform1f(gl.getUniformLocation(this.draws,'uHouseSurfaceReady'),this.surfaces.ready);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.surfaces.texture??null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shade);
    gl.drawArrays(gl.TRIANGLES, 0, model.count);
    this.drawn((p, height) => {
      const v = [p.x - model.centre.x, height, p.y - model.centre.y, 1],
        c = [0, 1, 3].map(r => v.reduce((sum, value, k) => sum + value * view[k * 4 + r], 0));
      return [((c[0] / c[2] + 1) / 2) * canvas.clientWidth, ((1 - c[1] / c[2]) / 2) * canvas.clientHeight];
    }, view);
  }
  dispose(): void {
    if(this.cameraDepth){
      this.gl.deleteTexture(this.cameraDepth.texture);
      this.gl.deleteFramebuffer(this.cameraDepth.target);
    }
    this.surfaces.dispose();
    this.abort.abort();
    this.resize.disconnect();
    cancelAnimationFrame(this.frame);
    if (!this.gl.isContextLost()) this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
