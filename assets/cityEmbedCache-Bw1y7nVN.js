import{d as s,r as c,w as m}from"./urbanResultCache-DgvM_xll.js";import{z as u}from"./cityEmbedOptions-CU6kNApD.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function g(t){return new Worker(""+new URL("cityEmbed.worker-HcmxoZzz.js",import.meta.url).href,{type:"module",name:t?.name})}const l="b9737c22:2026-12-08 12:50 UTC",d=18,f=2*1024*1024;async function b(t,e,r=!1,o={}){if(!globalThis.crypto?.subtle)return;let a="web";if(r){const n=await fetch("http://127.0.0.1:8791/status",{cache:"no-store",signal:AbortSignal.timeout(1200)}),i=await n.json();if(!n.ok||typeof i.build!="string")return;a="native:"+i.build}return"fmg-preview:"+await s([l,d,a,e,t,o.size??u])}async function y(t){let e;try{return await Promise.race([c(t),new Promise(r=>{e=window.setTimeout(r,80)})])}finally{window.clearTimeout(e)}}function h(t,e){const r=e.map.geometry,o=e.map.fmgRoads,a=r.coords.byteLength+r.rings.byteLength+(o?2*(o.roads.length+o.trails.length):0)+2048;a<=f&&m(t,e,a)}export{g as W,b as c,y as r,h as s};
