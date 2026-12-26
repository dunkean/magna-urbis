/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const h="device=handheld";function u(){const c=globalThis;try{const t=new URLSearchParams(c.location?.search??"").get("device");if(t==="handheld")return!0;if(t==="desktop")return!1}catch{}return typeof c.matchMedia=="function"?c.matchMedia("(hover: none) and (pointer: coarse)").matches:typeof c.name=="string"&&c.name.split(/\s+/).includes(h)}let M;const d=()=>M??=u(),Y=c=>d()&&!c.split(/\s+/).includes(h)?`${c} ${h}`:c,w=128;function g(c,t,a,e=0){const n=t/(2*c.scale)+e,s=a/(2*c.scale)+e;return{minX:c.cx-n,minY:c.cy-s,maxX:c.cx+n,maxY:c.cy+s}}const p=(c,t,a,e,n)=>[(e-c.cx)*c.scale+t/2,(n-c.cy)*c.scale+a/2],X=(c,t,a,e,n)=>[(e-t/2)/c.scale+c.cx,(n-a/2)/c.scale+c.cy];function f(c,t,a,e){const n=e?e.maxX-e.minX:c,s=e?e.maxY-e.minY:c;return Math.min(Math.max(1,t-24)/n,Math.max(1,a-24)/s)}function R(c,t,a,e){return{cx:c/2,cy:c/2,scale:f(c,t,a,e)}}function T(c,t,a,e,n=w,s){const i=Math.max(f(t,a,e,s)*.8,Math.min(n,c.scale)),o=(r,y,x=0,m=t)=>{const l=(y/i-(m-x))/2;return l>0?Math.max(t/2-l,Math.min(t/2+l,r)):Math.max(x,Math.min(m,r))};return{cx:o(c.cx,a,s?.minX,s?.maxX),cy:o(c.cy,e,s?.minY,s?.maxY),scale:i}}function k(c,t,a,e,n,s){const[i,o]=X(c,n,s,a,e),r=c.scale*t;return{scale:r,cx:i-(a-n/2)/r,cy:o-(e-s/2)/r}}function A(c,t,a){return{...c,cx:c.cx-t/c.scale,cy:c.cy-a/c.scale}}export{w as M,T as c,Y as d,R as f,d as h,A as p,X as s,g as v,p as w,k as z};
