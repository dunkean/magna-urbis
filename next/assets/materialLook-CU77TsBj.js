import{F as a,t as s}from"./urbanPack-C0-wDhpA.js";import{W as i,w as l}from"./softwareGl-BlFvYHDk.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function f(e,o,t,r=!0){return+(r&&t&&!o&&e<=1)}const m=`
vec3 moonlight(vec3 c){float y=dot(c,vec3(.2126,.7152,.0722));return c*vec3(.16,.23,.38)+vec3(.018,.029,.065)*(.35+y);}
`;function p(e,o){return e?`<defs><filter id="${o}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values=".1638268 .0128736 .0012996 0 .0063 .0061654 .2507408 .0020938 0 .01015 .013819 .046488 .384693 0 .02275 0 0 0 1 0"/></filter></defs><g filter="url(#${o})">${e}</g>`:""}const v=`${i}${a}
uniform vec2 uWaterSeason;
${l("materialWaterRamp",s("render3d").water)}
vec3 materialWater(vec2 world,float position,float px){
  float shelf=1.-smoothstep(0.,.035,position);
  float rim=smoothstep(.002,.006,position)*(1.-smoothstep(.012,.025,position));
  vec3 color=waterSurfaceShade(materialWaterRamp(position),world,px,shelf,rim,1.);
  color=mix(color,color*vec3(.80,.90,1.)+vec3(0.,.01,.02),.35*uWaterSeason.x);
  // Frozen as a whole (same rule as the regime of rivers and lakes), never by depth: a depth-graded sheet left white
  // patches on the shallow or narrow reaches of an open river.
  float ice=step(.5,uWaterSeason.y);
  return mix(color,vec3(.84,.89,.91),ice);
}
`;export{m as M,v as a,f as g,p as m};
