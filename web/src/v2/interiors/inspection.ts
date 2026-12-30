import { CLOSE_LIGHT_GLSL } from '../../render/closeLighting';
import { FORECOURT_GLSL } from '../../render/forecourt';

/** Optional close inspection in HouseView. All lengths are in scene metres.
 * The view-depth pass reuses the visible mesh and camera, including section
 * cuts and the stairwell. No shadow or AO is painted into the roof artwork. */
export const INSPECTION_GLSL = `
uniform mat4 view;
${CLOSE_LIGHT_GLSL}

float filteredSun(){
  // Soft penumbra around posts, eaves and projecting trim. Use an extra
  // slope bias so a sloping roof cannot cast stripes across itself.
  float bias=.00026+.00046*(1.-max(0.,dot(normalize(vn),light)));
  vec2 v=vec2(1.,0.);
  float result=0.;
  for(int i=0;i<20;i++){
    float r=sqrt((float(i)+.5)/20.);
    result+=texture(shade,vec3(vs.xy+v*r*3.1/3072.,vs.z-bias));
    v=mat2(-.73737,.67549,-.67549,-.73737)*v;
  }
  return result/20.;
}

${FORECOURT_GLSL}

vec3 inspectLight(vec3 c,vec3 n,float lit,float d){
  vec2 uv=gl_FragCoord.xy/vec2(textureSize(cameraDepth,0));
  float ao=ambientVisibility(normalize(vn),vp-eye,view,uv);
  return inspectionLight(c,n,normalize(eye-vp),light,lit,d,ao,uv-.5,vf.z==16.,vp);
}
`;
