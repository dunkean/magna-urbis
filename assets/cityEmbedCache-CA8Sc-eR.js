import{d as s,r as c,t as u,c as m}from"./urbanResultCache-B7Pw2Kj8.js";import{y as l}from"./cityEmbedOptions-BWZadHUA.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function y(e){return new Worker(""+new URL("cityEmbed.worker-Dg9lm4rj.js",import.meta.url).href,{type:"module",name:e?.name})}const f="2f466dc47:2026-12-12 19:50 UTC",w=40;async function b(e,t,r=!1,n={}){if(!globalThis.crypto?.subtle)return;let a="web";if(r){const i=await fetch("http://127.0.0.1:8791/status",{cache:"no-store",signal:AbortSignal.timeout(1200)}),o=await i.json();if(!i.ok||typeof o.build!="string")return;a="native:"+o.build}return"fmg-preview:"+await s([f,w,a,t,e,n.size??l])}async function E(e){let t;try{return await Promise.race([c(e),new Promise(r=>{t=window.setTimeout(r,1500)})])}finally{window.clearTimeout(t)}}function g(e,t){return u(e,t,m(t))}export{y as W,b as c,E as r,g as s};
