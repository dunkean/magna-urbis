/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const f=128;function X(c,a,n,t=0){const e=a/(2*c.scale)+t,s=n/(2*c.scale)+t;return{minX:c.cx-e,minY:c.cy-s,maxX:c.cx+e,maxY:c.cy+s}}const w=(c,a,n,t,e)=>[(t-c.cx)*c.scale+a/2,(e-c.cy)*c.scale+n/2],y=(c,a,n,t,e)=>[(t-a/2)/c.scale+c.cx,(e-n/2)/c.scale+c.cy];function h(c,a,n,t){const e=t?t.maxX-t.minX:c,s=t?t.maxY-t.minY:c;return Math.min(Math.max(1,a-24)/e,Math.max(1,n-24)/s)}function Y(c,a,n,t){return{cx:c/2,cy:c/2,scale:h(c,a,n,t)}}function A(c,a,n,t,e=128,s){const r=Math.max(h(a,n,t,s)*.8,Math.min(e,c.scale)),l=(x,M,m=0,o=a)=>{const i=(M/r-(o-m))/2;return i>0?Math.max(a/2-i,Math.min(a/2+i,x)):Math.max(m,Math.min(o,x))};return{cx:l(c.cx,n,s?.minX,s?.maxX),cy:l(c.cy,t,s?.minY,s?.maxY),scale:r}}function u(c,a,n,t,e,s){const[r,l]=y(c,e,s,n,t),x=c.scale*a;return{scale:x,cx:r-(n-e/2)/x,cy:l-(t-s/2)/x}}function C(c,a,n){return{...c,cx:c.cx-a/c.scale,cy:c.cy-n/c.scale}}export{f as M,A as c,Y as f,C as p,y as s,X as v,w,u as z};
