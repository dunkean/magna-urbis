import{d as n,a as o,r as s,t as c,c as u}from"./urbanResultCache-BcnxlNtz.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function d(t){return new Worker(""+new URL("cityEmbed.worker-Bute9mqC.js",import.meta.url).href,{type:"module",name:t?.name})}const m="b3be1139a:2026-12-26 14:27 UTC",l=47;async function f(t,e=!1){if(!globalThis.crypto?.subtle)return;let a=e?"native":await n()??"web";if(e){const r=await fetch("http://127.0.0.1:8791/status",{cache:"no-store",signal:AbortSignal.timeout(1200)}),i=await r.json();if(!r.ok||typeof i.build!="string")return;a="native:"+i.build}return"fmg-preview:"+await o([m,l,a,t])}async function p(t){let e;try{return await Promise.race([s(t),new Promise(a=>{e=window.setTimeout(a,1500)})])}finally{window.clearTimeout(e)}}function b(t,e){return c(t,e,u(e))}export{d as W,f as c,p as r,b as s};
