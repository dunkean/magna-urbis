/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function l(y,e){let o=1/0,c={pt:y[0],i:0,t:0,d:1/0};for(let n=0;n+1<y.length;n++){const t=y[n],i=y[n+1],x=i.x-t.x,s=i.y-t.y,r=x*x+s*s,u=r===0?0:Math.max(0,Math.min(1,((e.x-t.x)*x+(e.y-t.y)*s)/r)),a=t.x+u*x,h=t.y+u*s,f=Math.hypot(e.x-a,e.y-h);f<o&&(o=f,c={pt:{x:a,y:h},i:n,t:u,d:f})}return c}function d(y,e,o,c){const n={x:e.x-y.x,y:e.y-y.y},t={x:c.x-o.x,y:c.y-o.y},i=n.x*t.y-n.y*t.x;if(Math.abs(i)<1e-12)return null;const x={x:o.x-y.x,y:o.y-y.y},s=(x.x*t.y-x.y*t.x)/i,r=(x.x*n.y-x.y*n.x)/i;return s<0||s>1||r<0||r>1?null:{t:s,u:r}}export{l as n,d as s};
