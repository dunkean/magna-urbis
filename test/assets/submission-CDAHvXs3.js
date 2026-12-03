import{c as s}from"./i18n-29wAdNSk.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/class E extends Error{constructor(n,e,r,i,o,a,c){super(r,c),this.stage=n,this.owner=e,this.generation=i,this.revision=o,this.code=a,this.name="GpuStageError"}}function f(t){const n=t.isContextLost()?null:t.fenceSync(t.SYNC_GPU_COMMANDS_COMPLETE,0);return n&&t.flush(),{sync:n,generation:s(t)}}function S(t,n){if(t.isContextLost()||n.generation!==s(t))return"lost";if(!n.sync)return"failed";const e=t.clientWaitSync(n.sync,0,0);return e===t.ALREADY_SIGNALED||e===t.CONDITION_SATISFIED?"signaled":e===t.TIMEOUT_EXPIRED?"pending":"failed"}function d(t,n){n.sync&&!t.isContextLost()&&n.generation===s(t)&&t.deleteSync(n.sync)}export{E as G,d,f as i,S as p};
