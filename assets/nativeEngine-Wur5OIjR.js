import{n as i}from"./occupation.worker-CK0kPsMu.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const c=r=>[(1-r)**3/6,(3*r**3-6*r*r+4)/6,(-3*r**3+3*r*r+3*r+1)/6,r**3/6],h=r=>[-.5*(1-r)**2,1.5*r*r-2*r,-1.5*r*r+r+.5,.5*r*r],n=8;Array.from({length:n+1},(r,e)=>c(e/n));Array.from({length:n+1},(r,e)=>h(e/n));async function f(r,e,t){const o=await i(r,e,{method:"POST",headers:{"Content-Type":t instanceof Blob?"application/octet-stream":"application/json"},body:t});if(!o.ok){const a=await o.text();try{throw new Error(JSON.parse(a).error??a)}catch(s){throw s instanceof SyntaxError?new Error(a||`Moteur local : HTTP ${o.status}`):s}}return o}export{f as nativeRequest};
