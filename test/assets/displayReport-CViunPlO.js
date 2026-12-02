/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const r={renderers:{},fallbacks:[],losses:[],programs:new Map},t=(s,e,n)=>{s.push({what:e,why:n instanceof Error?n.message:String(n),at:Math.round(performance.now())}),s.length>32&&s.shift()};function c(s,e){e&&(r.renderers[s]=e)}function f(s,e){t(r.fallbacks,s,e)}function i(s,e){t(r.losses,s,e)}function l(s,e,n=!1){const o={owner:s,key:e,startedAt:performance.now(),...n?{sync:n}:{}},a=`${s}:${e}`;return r.programs.delete(a),r.programs.set(a,o),r.programs.size>256&&r.programs.delete(r.programs.keys().next().value),o}function p(s,e){!s||s.ms!==void 0||(s.ms=Math.round((performance.now()-s.startedAt)*10)/10,e!==void 0&&(s.failed=e instanceof Error?e.message:String(e)))}function d(){return{renderers:{...r.renderers},fallbacks:[...r.fallbacks],losses:[...r.losses],programs:[...r.programs.values()].map(s=>({...s}))}}export{p as a,f as b,i as c,d,c as e,l as n};
