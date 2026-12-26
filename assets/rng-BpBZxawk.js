/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function l(a){a.startsWith("magna-urbis:")&&(a="burgmap"+a.slice(11));let t=1779033703,h=3144134277,s=1013904242,i=2773480762;for(let r=0;r<a.length;r++){const e=a.charCodeAt(r);t=h^Math.imul(t^e,597399067),h=s^Math.imul(h^e,2869860233),s=i^Math.imul(s^e,951274213),i=t^Math.imul(i^e,2716044179)}return t=Math.imul(s^t>>>18,597399067),h=Math.imul(i^h>>>22,2869860233),s=Math.imul(t^s>>>17,951274213),i=Math.imul(h^i>>>19,2716044179),[(t^h^s^i)>>>0,(h^t)>>>0,(s^t)>>>0,(i^t)>>>0]}class n{a;b;c;d;seedKey;spare=null;constructor(t){this.seedKey=String(t);const[h,s,i,r]=l(this.seedKey);this.a=h,this.b=s,this.c=i,this.d=r;for(let e=0;e<12;e++)this.next()}next(){this.a>>>=0,this.b>>>=0,this.c>>>=0,this.d>>>=0;const t=(this.a+this.b|0)+this.d|0;return this.d=this.d+1|0,this.a=this.b^this.b>>>9,this.b=this.c+(this.c<<3)|0,this.c=this.c<<21|this.c>>>11,this.c=this.c+t|0,t>>>0}fork(t){return new n(this.seedKey+""+t)}float(){return this.next()/4294967296}range(t,h){return t+(h-t)*this.float()}int(t,h){return t+Math.floor(this.float()*(h-t+1))}pick(t){return t[Math.floor(this.float()*t.length)]}chance(t){return this.float()<t}gauss(){if(this.spare!==null){const i=this.spare;return this.spare=null,i}let t=0;for(;t===0;)t=this.float();const h=this.float(),s=Math.sqrt(-2*Math.log(t));return this.spare=s*Math.sin(2*Math.PI*h),s*Math.cos(2*Math.PI*h)}}export{n as R};
