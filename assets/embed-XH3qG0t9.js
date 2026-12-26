const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./cityEmbed-CPtK1njT.js","./cityEmbedInput-2TWhG_NE.js","./mapLabels-D_HXbYhD.js","./viewDepth-D6h_rScQ.js","./view-CGyexG6U.js","./preload-helper-B7SoxsF6.js","./wasmThreads-XJdyD7qV.js","./cityEmbedMessages-CdAxtJcd.js","./cityEmbedPreview-BhgtZXLb.js","./cityEmbedCache-Ce9leW-d.js","./urbanResultCache-BcnxlNtz.js"])))=>i.map(i=>d[i]);
import"./__vite-browser-external-DpS5aosc.js";import{_ as c}from"./preload-helper-B7SoxsF6.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const m=600;async function f(){const e=new URL(location.href),i=navigator.userAgentData;if(crossOriginIsolated||e.searchParams.get("profile")==="local"||e.searchParams.get("threads")==="off"||!i||i.mobile||!i.brands.some(({brand:t,version:a})=>t==="Chromium"&&Number(a)>=137))return!1;try{const t=new URL("./embed.html",e).pathname,a=navigator.serviceWorker;if((await a.getRegistration(t))?.active)return!1;const s=await a.register(new URL("./embed-isolation.js",e),{scope:t}),r=s.active??s.waiting??s.installing;if(!r)return!1;const n=await new Promise(o=>{const l=()=>{r.state==="activated"?o(!0):r.state==="redundant"&&o(!1)};r.addEventListener("statechange",l),l(),setTimeout(()=>o(!1),m)});return n&&location.reload(),n}catch{return!1}}window.parent===window?await c(()=>import("./cityEmbed-CPtK1njT.js"),__vite__mapDeps([0,1,2,3,4,5,6,7]),import.meta.url):await f()||await c(()=>import("./cityEmbedPreview-BhgtZXLb.js"),__vite__mapDeps([8,5,9,10,7,4,6]),import.meta.url);
