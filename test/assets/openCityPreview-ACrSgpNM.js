import{c as g,a as f,W as u}from"./cityEmbedCache-trDl_Qo9.js";import{e as h}from"./view-DxwI-uKM.js";import{p as v,u as W,m as E}from"./urbanPack-C8ZKKWYC.js";import"./__vite-browser-external-DAR1eDvh.js";import"./fmgNetworkRecipe-BbX68fC0.js";import"./urbanResultCache-BU-vxeXH.js";import"./i18n-CwmZS7eL.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/async function S(p,o,l){const a=o.get("previewMode");if(!["compact","detailed","houses"].includes(a??"")||p.length>65536)throw new Error("Invalid city preview link.");const c=g(p),t=o.get("previewLocal")==="1"&&["localhost","127.0.0.1","[::1]"].includes(location.hostname),m=!t&&o.get("previewThreads")==="1",i=o.get("previewStyle"),d=await f(c,m,t).catch(()=>{}),r=new u({name:`magna-city-studio profile=${t?"local":"web"} threads=${m?"auto":"off"}`});try{return await new Promise((w,n)=>{const y=()=>n(new Error("The city generator stopped."));r.onerror=r.onmessageerror=y,r.onmessage=({data:e})=>{if(e.type==="error"&&n(new Error(e.error)),e.type==="progress"&&l?.(e.progress),e.type==="studio-city")try{const s=e.settings;i&&h(i)?.studio&&(s.appearance.composition=v(i)),w({settings:s,world:W(E(e.world)),mods:[]})}catch(s){n(s)}},r.postMessage({hints:c,local:t,mode:a,layoutKey:d,studio:{fromDetailed:o.get("previewFromDetailed")==="1"}})})}finally{r.terminate()}}export{S as openCityPreview};
