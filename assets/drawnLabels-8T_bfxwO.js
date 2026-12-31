/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/let o,c;const f=new Set;function h(t,i){c=i;const n=new Set;for(const a of t)a&&n.add(a);o&&o.size===n.size&&[...n].every(a=>o.has(a))||(o=n,f.forEach(a=>a()))}function p(){const t=new Map;if(!c)return t;const{placed:i,view:n,w:a,h:u}=c;for(const{label:r,glyphs:y,path:w}of i){if(w||!y.length)continue;const d=a/2+(r.x-n.cx)*n.scale,l=u/2+(r.y-n.cy)*n.scale,e={x0:1/0,y0:1/0,x1:-1/0,y1:-1/0};for(const s of y)e.x0=Math.min(e.x0,s.x-s.w/2-d),e.x1=Math.max(e.x1,s.x+s.w/2-d),e.y0=Math.min(e.y0,s.y-s.size/2-l),e.y1=Math.max(e.y1,s.y+s.size/2-l);t.set(r.id,e)}return t}function m(){return o}const x={drawn:()=>[...o??[]],updates:0};typeof document<"u"&&(globalThis.__muNames=x);function b(){x.updates++}function g(t){return f.add(t),()=>f.delete(t)}export{m as d,b as n,g as o,h as r,p as w};
