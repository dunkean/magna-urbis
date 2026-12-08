/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function c(s){const t={roads:"",trails:""};for(const o of s.roads??[]){if(!o.editorSource?.startsWith("draw:fmg-")||o.path.length<2)continue;const n=o.kind==="major"?"roads":"trails";t[n]+="M"+o.path.map(({x:e,y:i})=>`${e.toFixed(2)},${i.toFixed(2)}`).join("L")}return t.roads||t.trails?t:void 0}function*f({layers:s,rings:t,coords:o}){let n=0,e=0;const i=()=>{const a=new Array(t[n++]);for(let r=0;r<a.length;r++)a[r]={x:o[e++],y:o[e++]};return a};for(;n<t.length;){const a=t[n++],r=t[n++],d=i(),l=r>1?Array.from({length:r-1},i):void 0;yield{layer:s[a>>>1],closed:!!(a&1),points:d,holes:l}}}export{c as f,f as u};
