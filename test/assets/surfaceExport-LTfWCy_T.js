import{i as u}from"./binary-CbLYS_qz.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function w(i,a,n){if(n.aborted)return Promise.reject(new DOMException("Surface export cancelled","AbortError"));const o=new Worker(new URL(""+new URL("surfaceExport.worker-ClAdTfqu.js",import.meta.url).href,import.meta.url),{type:"module"});return new Promise((s,c)=>{const e=(r,f)=>{n.removeEventListener("abort",t),o.terminate(),r?c(r):s(f)},t=()=>e(new DOMException("Surface export cancelled","AbortError"));n.addEventListener("abort",t,{once:!0}),o.onmessage=({data:r})=>{r.error?e(new Error(r.error)):!(r.binary instanceof ArrayBuffer)||!u(new Uint8Array(r.binary))?e(new Error("Invalid surface export reply")):e(void 0,r.binary)},o.onerror=r=>e(new Error(r.message||"Surface export worker failed")),o.onmessageerror=()=>e(new Error("Surface export transfer failed"));try{o.postMessage({decor:i,scene:a})}catch(r){e(r instanceof Error?r:new Error(String(r)))}})}export{w as exportSurfaceInWorker};
