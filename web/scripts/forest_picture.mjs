/** Draws one species of the forest as pictures (bake_forest_species.mjs), in a page. */
import { paintSpray } from './forest_leaves.mjs';
import { FIR_SEEDS, firPlan } from './forest_fir.mjs';
import { sprayQuad } from './forest_shapes.mjs';

const LIMBS = 112,
  // The first of them are the trunk.
  TRUNK = 8,
  SPRAYS = 200,
  CELL = 256,
  /** Every picture is drawn this many times larger, then averaged. */
  FINE = 4;

const VERTEX = `#version 300 es
in vec3 at;in vec3 facing;in vec3 leafX;in vec3 leafY;in vec3 leafZ;in vec3 st;
uniform mat3 view;uniform float reach;uniform float behind;
out vec3 n;out vec3 a;out vec3 b;out vec3 c;out vec3 uv;
void main(){vec3 p=view*at;gl_Position=vec4(p.x,p.y/reach,-.1*(p.z-(st.z<0.?behind:0.)),1.);n=view*facing;a=view*leafX;b=view*leafY;c=view*leafZ;uv=st;}`,
  // Green keeps the tone (forestSheets.ts sprayLight). Red and blue say, by their share of it, how far the foliage faces the right and the
  // top of the picture. Wood keeps its colour: the only thing redder than it is green.
  FRAGMENT = `#version 300 es
precision highp float;
in vec3 n;in vec3 a;in vec3 b;in vec3 c;in vec3 uv;
uniform sampler2D leaf;uniform vec3 bark;uniform vec3 top;uniform float tall;uniform vec3 inner;
out vec4 color;
void main(){
  if(uv.z<0.){
    // Wood inside the crown stands in deep shade among leaves (forestSheets.ts does the same with the near boughs).
    vec2 grain=floor(vec2(9.*uv.x,70.*uv.y));
    if(fract(sin(dot(grain,vec2(12.9,78.2)))*4375.5)<inner.z*smoothstep(inner.x,inner.y,uv.y)){
      color=vec4(.30*vec3(.45,1.,.5),1.);
      return;
    }
    // The round head of a fleshy stem.
    if(uv.z<-1.5&&dot(uv.xy,uv.xy)>1.)discard;
    float round=sqrt(max(0.,1.-uv.x*uv.x)),high=uv.z<-1.5?1.:smoothstep(.15,.5,.5*uv.y/tall+.5);
    vec3 wood=mix(bark,top,high);
    if(wood.g>wood.r){
      // A green stem takes the light as leaves do; its ribs run along it.
      vec3 face=normalize(a*uv.x+(uv.z<-1.5?b*uv.y:vec3(0.))+vec3(0.,0.,round));
      color=vec4((uv.z<-1.5?.45:.34+.15*abs(cos(7.*asin(clamp(uv.x,-1.,1.)))))*vec3(.45+.35*face.x,1.,.50+.45*face.y),1.);
      return;
    }
    // Furrows run along the stem and wander a little.
    wood*=(.62+.5*round+.07*sin(11.*uv.x+2.2*sin(2.3*uv.y)));
    wood.r=max(wood.r,wood.g+.016);
    color=vec4(min(vec3(1.),wood),1.);
    return;
  }
  vec4 t=texture(leaf,uv.xy);
  if(t.a<.5)discard;
  t.rgb/=t.a;
  if(t.r>t.g){color=vec4(t.rgb*uv.z,1.);return;}
  float tone=(max(.22,2.04*t.g-.08)*uv.z+.08)/2.04;
  vec2 lean=(t.rb/t.g-vec2(.45,.50))/vec2(.35,.45);
  vec3 face=normalize(normalize(n)+.55*(a*lean.x+b*lean.y+c*.5));
  color=vec4(tone*vec3(.45+.35*face.x,1.,.50+.45*face.y),1.);
}`;

export function pictures(tree, looks) {
  const made = document.createElement('canvas');
  made.width = made.height = FINE * CELL;
  const gl = made.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true }),
    program = gl.createProgram();
  for (const [type, text] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);

  // The spray: painted large, averaged to the cell the client reads.
  const spray = document.createElement('canvas');
  spray.width = spray.height = 4 * CELL;
  paintSpray(spray.getContext('2d'), 4 * CELL, tree.leaf, tree.wide, 5);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, spray);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);

  const item = i => tree.bytes.slice(12 * i, 12 * i + 12),
    signed = v => (2 * v) / 255 - 1,
    shape = { tall: tree.tall, crown: tree.crown, long: tree.long, wide: tree.wide, conifer: tree.conifer, looks },
    unit = v => v.map(x => x / Math.max(1e-9, Math.hypot(...v))),
    cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    buffer = gl.createBuffer(),
    index = gl.createBuffer(),
    FLOATS = 18;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
  ['at', 'facing', 'leafX', 'leafY', 'leafZ', 'st'].forEach((name, k) => {
    const at = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 4 * FLOATS, 12 * k);
  });
  const uniform = name => gl.getUniformLocation(program, name);
  // Boughs stay this far behind the foliage of their tree, as in forestSheets.ts.
  gl.uniform1f(uniform('behind'), looks.behind);
  gl.uniform3f(uniform('bark'), ...tree.bark.map(v => 1.15 * v));
  gl.uniform3f(uniform('top'), ...tree.top.map(v => 1.15 * v));
  gl.uniform1f(uniform('tall'), tree.tall);

  const strip = document.createElement('canvas'),
    sheet = strip.getContext('2d');
  strip.width = 14 * CELL;
  strip.height = CELL;
  const place = (source, cell) => {
    // Halved step by step: one large reduction would skip pixels.
    let from = source;
    while (from.width > CELL) {
      const half = document.createElement('canvas');
      half.width = half.height = from.width / 2;
      half.getContext('2d').drawImage(from, 0, 0, half.width, half.height);
      from = half;
    }
    sheet.drawImage(from, cell * CELL, 0);
  };

  /** rise, turn: where the eye stands. */
  const draw = (rise, turn, leaves) => {
    const sight = [Math.cos(rise) * Math.cos(turn), Math.cos(rise) * Math.sin(turn), Math.sin(rise)],
      // The atlas counts x east and y south; a picture has the top of the tree, or the north, at its top.
      right = [-Math.sin(turn), Math.cos(turn), 0],
      up = [-Math.sin(rise) * Math.cos(turn), -Math.sin(rise) * Math.sin(turn), Math.cos(rise)],
      data = [],
      order = [],
      quad = corners => {
        const base = data.length / FLOATS;
        for (const corner of corners) data.push(...corner);
        order.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      };
    // Across the trunk at the joint before its piece i.
    const jointSide = i => {
      const [x0, y0, z0] = item(i - 1),
        [, , , , x1, y1, z1] = item(i);
      return unit(cross([signed(x1) - signed(x0), signed(y1) - signed(y0), tree.tall * (signed(z1) - signed(z0))], sight));
    };
    for (let i = 0; i < LIMBS; i++) {
      const b = item(i);
      if (!b[3] && !b[7]) continue;
      const ends = [b.slice(0, 3), b.slice(4, 7)].map(([x, y, z]) => [signed(x), signed(y), tree.tall * signed(z)]),
        side = unit(
          cross(
            [0, 1, 2].map(k => ends[1][k] - ends[0][k]),
            sight,
          ),
        ),
        // The pieces of the trunk share the line they meet on: a bend would open a notch in a stout one.
        sides = [0, 1].map(k => (i + k > 0 && i + k < TRUNK && i < TRUNK ? jointSide(i + k) : side)),
        // The trunk carries its own girth.
        girth = [b[3], b[7]].map(v => Math.max(0.0035, (tree.thick * v) / 255));
      quad([0, 1, 2, 3].map(k => [...ends[k >> 1].map((v, n) => v + sides[k >> 1][n] * girth[k >> 1] * (k % 2 ? 1 : -1)), ...sight, ...side, ...Array(6).fill(0), k % 2 ? 1 : -1, ends[k >> 1][2], -1]));
    }
    // Seen from above a stem without leaves ends in a round head.
    if (!tree.bytes.some((v, i) => v && i >= 12 * LIMBS))
      for (let i = 0; i < LIMBS; i++) {
        const b = item(i),
          r = (0.95 * tree.thick * b[3]) / 255;
        if (b[3]) quad([0, 1, 2, 3].map(k => [...[signed(b[4]), signed(b[5]), tree.tall * signed(b[6])].map((v, n) => v + r * ((k % 2) * 2 - 1) * right[n] + r * ((k >> 1) * 2 - 1) * up[n]), ...sight, ...right, ...up, 0, 0, 0, (k % 2) * 2 - 1, (k >> 1) * 2 - 1, -2]));
      }
    if (leaves) for (let i = 0; i < SPRAYS; i++) if (item(LIMBS + i)[11]) quad(sprayQuad(shape, i, item(LIMBS + i), sight).map(({ p, n, u, v, tone, axes }) => [...p, ...n, ...axes.flat(), u, v, tone]));
    gl.viewport(0, 0, made.width, made.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(order), gl.DYNAMIC_DRAW);
    const foot = tree.tall * (tree.crown[0] - tree.crown[1]);
    gl.uniform3f(uniform('inner'), foot, foot + 0.6 * tree.tall * tree.crown[1], leaves ? tree.hide : 0);
    gl.uniformMatrix3fv(
      uniform('view'),
      false,
      [0, 1, 2].flatMap(k => [right[k], up[k], sight[k]]),
    );
    gl.uniform1f(uniform('reach'), tree.tall * Math.cos(rise) + Math.sin(rise));
    gl.drawElements(gl.TRIANGLES, order.length, gl.UNSIGNED_SHORT, 0);
    return made;
  };
  let cell = 0;
  looks.rises.forEach((rise, i) => {
    for (let k = 0; k < looks.turns[i]; k++) place(draw((rise * Math.PI) / 180, (2 * Math.PI * k) / looks.turns[i], true), cell++);
  });
  // East to the right, as the flat map turns its crowns.
  place(draw(Math.PI / 2, -Math.PI / 2, true), 11);
  place(draw(Math.PI / 2, -Math.PI / 2, false), 12);
  place(spray, 13);
  if (gl.isContextLost() || gl.getError()) throw Error('Graphics error while baking ' + tree.name);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return [1, 2, 4].map(divisor => {
    const smaller = document.createElement('canvas');
    smaller.width = strip.width / divisor;
    smaller.height = strip.height / divisor;
    const g = smaller.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(strip, 0, 0, smaller.width, smaller.height);
    return smaller.toDataURL('image/webp', 0.94);
  });
}

/** The crowns from above at half size, a cell per species, then the second fir and the crowns without their leaves. */
export async function plans({ columns, species, bare }) {
  const side = CELL,
    sheet = document.createElement('canvas'),
    g = sheet.getContext('2d'),
    at = cell => [(cell % columns) * side, Math.floor(cell / columns) * side];
  sheet.width = columns * side;
  sheet.height = Math.ceil((species.length + bare.length) / columns) * side;
  g.imageSmoothingQuality = 'high';
  [0, species.length].forEach((cell, i) => g.putImageData(new ImageData(firPlan(FIR_SEEDS[i], side), side), ...at(cell)));
  for (const [id, name] of species.entries()) {
    if (!id) continue;
    const image = new Image();
    image.src = '/' + name + '.webp';
    await image.decode();
    const second = bare.indexOf(name);
    for (const [cell, column] of second < 0
      ? [[id, 11]]
      : [
          [id, 11],
          [species.length + second, 12],
        ])
      g.drawImage(image, column * CELL, 0, CELL, CELL, ...at(cell), side, side);
  }
  return sheet.toDataURL('image/webp', 0.94);
}
