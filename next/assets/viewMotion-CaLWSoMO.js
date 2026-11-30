/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const c=160,a=(e,t,s,o,n)=>!!e&&e.w===s&&e.h===o&&e.dpr===n&&e.view.cx===t.cx&&e.view.cy===t.cy&&e.view.scale===t.scale&&(e.view.pitch??0)===(t.pitch??0)&&(e.view.yaw??0)===(t.yaw??0)&&e.view.eye===t.eye;class h{last;movingUntil=0;timer;owed=!1;get frame(){return this.last}note(t,s,o,n,r){const i=this.last;return i?a(i,t,s,o,n)?!1:(i.view.cx=t.cx,i.view.cy=t.cy,i.view.scale=t.scale,i.view.pitch=t.pitch,i.view.yaw=t.yaw,i.view.eye=t.eye,i.w=s,i.h=o,i.dpr=n,this.movingUntil=r+160,!0):(this.last={view:{...t},w:s,h:o,dpr:n},!1)}phase(t=performance.now()){return t<this.movingUntil?"moving":"resting"}get restOwed(){return this.owed}awaitRest(t,s,o){this.owed&&!s&&this.timer!==void 0||(this.owed=!0,clearTimeout(this.timer),this.timer=setTimeout(()=>{this.timer=void 0,this.owed&&o()},Math.max(1,this.movingUntil-t+1)))}restDone(){this.owed=!1,clearTimeout(this.timer),this.timer=void 0}}export{c as S,h as V,a as s};
