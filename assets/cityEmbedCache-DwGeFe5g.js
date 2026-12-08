import{d as c,r as n,w as d,t as l}from"./urbanResultCache-BU-vxeXH.js";import{D as f}from"./cityEmbedOptions-JG7ZOd7f.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function b(e){return new Worker(""+new URL("cityEmbed.worker-DFN3ZQIW.js",import.meta.url).href,{type:"module",name:e?.name})}const u="4f7e900f:2026-12-08 10:10 UTC",m=14;async function y(e,t,r=!1,o={}){if(!globalThis.crypto?.subtle)return;let a="web";if(r){const i=await fetch("http://127.0.0.1:8791/status",{cache:"no-store",signal:AbortSignal.timeout(1200)}),s=await i.json();if(!i.ok||typeof s.build!="string")return;a="native:"+s.build}return"fmg-preview:"+await c([u,m,a,t,e,o.size??f])}const g=e=>n(e+":overview"),h=e=>n(e+":detailed"),v=(e,t)=>d(e+":detailed",t);async function E(e,t){const r=t.fmgRoads;return l(e+":overview",t,t.image.size+(r?2*(r.roads.length+r.trails.length):0)+512)}export{b as W,h as a,E as b,y as c,g as r,v as s};
