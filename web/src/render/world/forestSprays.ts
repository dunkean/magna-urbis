/** The nearest Satellite trees: the atlas specimens' own boughs, and sprays of leaves standing where their foliage grows
 * (scripts/bake_forest_species.mjs). Each spray turns about its bough to face the eye, has its own depth and its own light, so a
 * crown reads as a volume from every side. Crossed pictures of a whole tree could only mix their three outlines.
 *
 * One rule carries the level of detail, in the vertex shader: the height of a tree on screen alone says how far it has gone from
 * its cards to its sprays, and how many sprays share its crown. The layer only picks a mesh holding enough of them
 * (treesNear.ts), so neither a change of mesh nor a neighbour changes a tree. */
import { gpuContext } from '../gpu/context';
import { createTexture } from '../gpu/targets';
import looks from './forest/looks.json';
import { isConifer, TREE_SPECIES } from '../vegetation/species';
import url from './forest/species/sprays.bin?url';
import { checkWorldUpload, keepingUploadState, releaseWorldTexture, type WorldTexture } from './worldTexture';

/** Markers of the near meshes' quads (treesShader.ts meshVertex.y): the boughs, then the sprays. */
const LIMB = 60,
  SPRAY = 200;
/** CSS pixels of height at which the sprays replace the picture of the whole tree, at the earliest: about its own pixels. */
export const SPRAY_PIXELS = 170;
/** The change ends at this many times the height it starts at. */
const SPRAY_BAND = 1.5;

/** Quads of the boughs among `limbs` (the trunk is a mesh of its own) and of `sprays` sprays, appended to a mesh of the atlas. */
export function appendSprays(vertices: number[], indices: number[], limbs: number, sprays: number): void {
  for (let i = limbs ? FOREST_TRUNK : 0; i < limbs + sprays; i++) {
    const start = vertices.length / 4;
    for (let k = 0; k < 4; k++) vertices.push(-9, i < limbs ? LIMB + i : SPRAY + i - limbs, k % 2, k >> 1);
    indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
  }
}

/** Strips of wood and sprays of a tree, as scripts/bake_forest_species.mjs writes them: three RGBA8 texels each, boughs (both ends and their
 * radii), then sprays (centre and open sky, direction and a draw of its own, middle of its lobe and length). The first strips are the trunk. */
export const FOREST_LIMBS = 112,
  FOREST_SPRAYS = 200;
export const FOREST_TRUNK = 8;

const UNIT = 2,
  WIDTH = 3 * (FOREST_LIMBS + FOREST_SPRAYS),
  BYTES = 4 * WIDTH * TREE_SPECIES.length;
let file: Promise<Uint8Array> | undefined;
/** The table as it is stored, a row per species by number. Every layer shares the one download. */
const loadSprays = (): Promise<Uint8Array> =>
  (file ??= (async () => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Forest sprays rejected with HTTP ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== BYTES) throw new Error('Unexpected size of the forest sprays');
    return bytes;
  })().catch(error => {
    file = undefined;
    throw error;
  }));

/** The specimens' boughs and sprays, read by the vertex shader. Fetched, sent to the card and given back with the pictures of the species
 * (forestAtlas.ts), and by the same rules: in work slices only, a refused upload waits for more room, a broken file for `reset`. */
export class SprayTable {
  private texture?: WorldTexture;
  private request?: Promise<Uint8Array>;
  private data?: Uint8Array;
  private refusedAt = -1;

  get ready(): boolean {
    return !!this.texture;
  }

  prepare(gl: WebGL2RenderingContext, invalidate: () => void): void {
    if (this.texture || gl.isContextLost()) return;
    if (!this.request) {
      const request = (this.request = loadSprays());
      request.then(
        data => {
          if (this.request !== request) return;
          this.data = data;
          invalidate();
        },
        error => console.warn('Forest sprays unavailable, the nearest trees keep their pictures', error),
      );
    }
    if (!this.data) return;
    const room = gpuContext(gl).ledger.available();
    if (room <= this.refusedAt) return;
    this.texture = upload(gl, this.data);
    if (this.texture) invalidate();
    else if (!gl.isContextLost()) this.refusedAt = Math.max(room, BYTES - 1);
  }

  bind(gl: WebGL2RenderingContext, location: WebGLUniformLocation | null): boolean {
    gl.uniform1i(location, UNIT);
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.texture?.handle ?? null);
    gl.activeTexture(gl.TEXTURE0);
    return !!this.texture;
  }

  reset(gl: WebGL2RenderingContext, lost: boolean): void {
    if (this.texture) releaseWorldTexture(gl, this.texture, lost);
    this.texture = this.request = this.data = undefined;
    this.refusedAt = -1;
  }
}

const upload = (gl: WebGL2RenderingContext, data: Uint8Array): WorldTexture | undefined =>
  keepingUploadState(gl, () => {
    const made = createTexture(gl, { owner: 'world:forest-sprays', priority: 'required', format: 'RGBA8', width: WIDTH, height: TREE_SPECIES.length, filter: 'nearest' });
    if (!made.ok) return;
    try {
      checkWorldUpload(gl, 'Forest sprays', () => {
        gl.bindTexture(gl.TEXTURE_2D, made.handle);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WIDTH, TREE_SPECIES.length, gl.RGBA, gl.UNSIGNED_BYTE, data);
      });
      return made;
    } catch {
      releaseWorldTexture(gl, made);
      return;
    }
  });

/** Needs crownCentre, treeLight, uRelief, uFacing and uTreeUp of the tree program. */
export const SPRAY_VS = `
uniform highp sampler2D uSprays;
const bool SPECIES_NEEDLE[${TREE_SPECIES.length}]=bool[${TREE_SPECIES.length}](${TREE_SPECIES.map((_, id) => isConifer(id)).join(',')});
// How far the sky open to a spray changes its tone.
const float SKY=${looks.sky.toFixed(2)};
// 0: cards, 1: sprays. A tree lying flat keeps the plan picture the ground shows.
float sprayShare(float pixels){
  return smoothstep(uSpray.x,${SPRAY_BAND.toFixed(2)}*uSpray.x,pixels)*smoothstep(.10,.45,uRelief.y);
}
vec4 sprayTexel(int item,int part,float row){return texelFetch(uSprays,ivec2(3*item+part,int(row)),0);}
// The middle of the trunk at a share of its length: the stem bends as the tree grew.
vec3 trunkPoint(float along,float row,mat2 turn,vec3 root,float radius,float height){
  float k=along*${FOREST_TRUNK}.;
  int i=min(${FOREST_TRUNK - 1},int(k));
  vec3 p=2.*mix(sprayTexel(i,0,row).xyz,sprayTexel(i,1,row).xyz,k-float(i))-1.;
  return root+vec3(turn*p.xy*radius,(p.z+.97)/1.94*height);
}
// The boughs of a tree start where its neighbours let the light in: low at the edge of a wood, high inside (TreeInstance crown length).
float boughs(float rise){
  float above=rise-1.+treeShape.y/max(.01,treeShape.x);
  return above<-.06?0.:smoothstep(-.16,.06,above);
}
// A bough seen from any side: a tapered strip about its axis. grain.x carries the side for the bark's rounding.
// thick: half width of the thickest one, in half widths of the tree.
void limbVertex(int i,float row,float thick,mat2 turn,vec3 root,float radius,float height,out vec3 pos,out float width){
  vec4 a=2.*sprayTexel(i,0,row)-1.,b=2.*sprayTexel(i,1,row)-1.;
  vec3 from=root+vec3(turn*a.xy*radius,(a.z+.97)/1.94*height),to=root+vec3(turn*b.xy*radius,(b.z+.97)/1.94*height);
  vec3 axis=to-from;
  width=radius*thick*.5*(1.+mix(a.w,b.w,meshVertex.w))*boughs(.5*(max(a.z,b.z)+.97)/.97);
  vec3 side=cross(axis,eye-from);
  // Each piece runs a little into the next one, so that a bend does not open.
  pos=mix(from,to,meshVertex.w)+axis*inversesqrt(max(dot(axis,axis),1.e-8))*width*.4*(2.*meshVertex.w-1.)+side*inversesqrt(max(dot(side,side),1.e-8))*width*(2.*meshVertex.z-1.);
}
// One spray: a twig with its leaves, laid along an end branch of the tree and turned about it its own way, so that it is seen from its
// side, from below or from its tip as the branches are. It only turns a little towards the eye, and never thins to a line.
// light: sky, sun and height in the crown (bodyLight), and the tone under other foliage. sun: as the leaves see it (across, along, out).
void sprayVertex(int i,float row,mat2 turn,vec3 root,float radius,float height,out vec3 pos,out vec3 light,out float tone,out vec3 sun){
  vec4 a=sprayTexel(${FOREST_LIMBS}+i,0,row),b=sprayTexel(${FOREST_LIMBS}+i,1,row),c=sprayTexel(${FOREST_LIMBS}+i,2,row);
  float tall=lookTall(row),upright=height/(1.94*tall);
  int species=int(row+.5);
  bool conifer=SPECIES_NEEDLE[species];
  // Middle and half height of the crown.
  vec2 body=SPECIES_CROWN[species];
  vec3 at=2.*a.xyz-1.,dir=2.*b.xyz-1.;
  vec3 centre=root+vec3(turn*at.xy*radius,(at.z+.97)/1.94*height);
  vec3 axis=normalize(vec3(turn*dir.xy*radius,dir.z*upright)+vec3(0.,0.,1.e-4)),sight=normalize(eye-centre);
  float size=SPECIES_LONG[species]*c.w*.5*(radius+upright)*boughs((at.z+.97)/1.94);
  vec2 own=fract(vec2(7.3,3.7)*b.w+vec2(.618,.381)*float(i));
  float hand=own.y<.5?-1.:1.,roll=${looks.roll.toFixed(3)}*(own.x-.5);
  vec3 level=normalize(cross(axis,vec3(.001,0.,1.)));
  vec3 face=cross(level,axis)*cos(roll)+level*sin(roll);
  vec3 tip=axis-${looks.open.along.toFixed(3)}*dot(axis,sight)*sight;
  float reach=max(.55,length(tip));
  tip=normalize(tip);
  vec3 side=normalize(cross(tip,(dot(face,sight)<0.?-face:face)+${looks.open.side.toFixed(3)}*sight));
  pos=centre+size*(side*(meshVertex.z-.5)*hand*SPECIES_WIDE[species]+tip*reach*(meshVertex.w-.5));
  sun=vec3(hand*dot(treeLight,side),dot(treeLight,tip),dot(treeLight,cross(side,tip)));
  // The crown's light belongs to the place in the crown: it runs on from one spray to the next, out of the lobe and of the crown
  // (sprayQuad of scripts/forest_shapes.mjs draws the same for the pictures).
  float rise=1.94*(pos.z-root.z)/max(.01,height)-.97;
  vec3 p=vec3(transpose(turn)*(pos.xy-root.xy)/radius,tall*rise),lobe=(2.*c.xyz-1.)*vec3(1.,1.,tall);
  vec3 n=normalize(vec3(p.xy,conifer?.35:p.z-body.x*tall)+(conifer?.8:1.7)*(p-lobe));
  light=vec3(bodyParts(n.z,dot(n,vec3(transpose(turn)*treeLight.xy,treeLight.z)),rise),rise);
  // What stands inside or under other foliage is dark, and shows between the boughs.
  tone=mix(conifer?${looks.inside.conifer.toFixed(2)}:${looks.inside.broad.toFixed(2)},1.,smoothstep(.25,.95,length(vec3(p.xy,(rise-body.x)/body.y))))*mix(1.-SKY,1.+SKY,a.w);
}
`;
