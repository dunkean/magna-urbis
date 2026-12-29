/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const g=Array.from({length:32},(q,s)=>{const o=(s+.37)*2*Math.PI/32;return[Math.cos(o),Math.sin(o)]}),A=.5*(Math.sqrt(3)-1),M=(3-Math.sqrt(3))/6;class d{perm=new Uint8Array(512);constructor(s){const o=new Uint8Array(256);for(let t=0;t<256;t++)o[t]=t;for(let t=255;t>0;t--){const a=Math.floor(s.float()*(t+1)),c=o[t];o[t]=o[a],o[a]=c}for(let t=0;t<512;t++)this.perm[t]=o[t&255]}noise(s,o){const t=this.perm,a=(s+o)*A,c=Math.floor(s+a),n=Math.floor(o+a),f=(c+n)*M,e=s-(c-f),i=o-(n-f),h=e>i?1:0,p=e>i?0:1,m=e-h+M,w=i-p+M,b=e-1+2*M,j=i-1+2*M,G=c&255,N=n&255;let u=0,r=.5-e*e-i*i;if(r>0){const l=g[t[G+t[N]]&31];r*=r,u+=r*r*(l[0]*e+l[1]*i)}if(r=.5-m*m-w*w,r>0){const l=g[t[G+h+t[N+p]]&31];r*=r,u+=r*r*(l[0]*m+l[1]*w)}if(r=.5-b*b-j*j,r>0){const l=g[t[G+1+t[N+1]]&31];r*=r,u+=r*r*(l[0]*b+l[1]*j)}return 75*u}fbm(s,o,t=5,a=2,c=.5){let n=1,f=1,e=0,i=0;for(let h=0;h<t;h++)e+=n*this.noise(s*f+h*17.3,o*f-h*9.1),i+=n,n*=c,f*=a;return e/i}ridged(s,o,t=5,a=2,c=.5){let n=1,f=1,e=0,i=0,h=1;for(let p=0;p<t;p++){let m=1-Math.abs(this.noise(s*f+p*31.7,o*f+p*5.3));m*=m,m*=h,h=Math.min(1,Math.max(0,m*1.6)),e+=n*m,i+=n,n*=c,f*=a}return e/i}warped(s,o,t=.5,a=5){const[c,n]=this.warp(s,o,t);return this.fbm(c,n,a)}warp(s,o,t){return[s+t*this.fbm(s+5.2,o+1.3,3),o+t*this.fbm(s-3.7,o+8.1,3)]}}export{d as N};
