import{de as A,df as v}from"./cityEmbed.worker-C3wbocAt.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function w(t,s,a){const o=Math.min(1,t/1.5)*(1-s)*(a/4);return Math.max(-1,Math.min(1,2.8*o-1))}function F(t){const s="bytes"in t?t:A(t),{nx:a,ny:o,cell:h,x0:f,y0:d}=s,i=new Float32Array(a*o);for(let n=0;n<i.length;n++)i[n]=w(s.value("soil_depth",n),s.value("stoniness",n),s.value("drainage",n));return Object.assign((n,e)=>{const r=Math.max(0,Math.min(a-1,(n-f)/h-.5)),l=Math.max(0,Math.min(o-1,(e-d)/h-.5)),c=Math.floor(r),m=Math.floor(l),M=Math.min(a-1,c+1),x=Math.min(o-1,m+1),y=r-c,p=l-m;return(i[m*a+c]*(1-y)+i[m*a+M]*y)*(1-p)+(i[x*a+c]*(1-y)+i[x*a+M]*y)*p},{landuseGrid:{w:a,h:o,cell:h,x0:f,y0:d,data:i}})}const N=[0,.15,.6,1,.85],u=new WeakMap;function G(t){const s=u.get(t);if(s)return s;const a=n=>{const e=t.fields.find(l=>l.id===n);if(!e)return;const r=v(e.data);if(r.length===t.nx*t.ny)return l=>e.lo+r[l]/255*(e.hi-e.lo)},o=a("soil_depth"),h=a("stoniness"),f=a("drainage");if(!o||!h||!f)return;const d=new Float32Array(t.nx*t.ny),i=new Float32Array(d.length);for(let n=0;n<d.length;n++){const e=o(n),r=h(n),l=f(n);d[n]=e>=0&&e<=3&&r>=0&&r<=1?Math.min(1,e/1.5)*(1-r):NaN,i[n]=l>=0&&l<=4?N[Math.round(l)]:NaN}const g={w:t.nx,h:t.ny,cell:t.cell,x0:t.x0,y0:t.y0,data:d,normalized:!0,drainage:i};return u.set(t,g),g}export{w as fertilityAt,F as ruralSoilField,G as ruralSoilGrid};
