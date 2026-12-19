import{d as s,a as c,r as u,t as m,c as l}from"./urbanResultCache-BcnxlNtz.js";import{C as w}from"./cityEmbedOptions-DuuW0h9F.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function y(e){return new Worker(""+new URL("cityEmbed.worker-Ck-gtUN-.js",import.meta.url).href,{type:"module",name:e?.name})}const d="e82e0553b:2026-12-19 00:42 UTC",f=45;async function v(e,t,a=!1,o={}){if(!globalThis.crypto?.subtle)return;let r=a?"native":await s()??"web";if(a){const i=await fetch("http://127.0.0.1:8791/status",{cache:"no-store",signal:AbortSignal.timeout(1200)}),n=await i.json();if(!i.ok||typeof n.build!="string")return;r="native:"+n.build}return"fmg-preview:"+await c([d,f,r,t,e,o.size??w])}async function E(e){let t;try{return await Promise.race([u(e),new Promise(a=>{t=window.setTimeout(a,1500)})])}finally{window.clearTimeout(t)}}function g(e,t){return m(e,t,l(t))}export{y as W,v as c,E as r,g as s};
