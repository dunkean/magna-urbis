import{s as A}from"./viewDepth-D6h_rScQ.js";import"./view-CGyexG6U.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const v={width:841.89,height:595.28},L={width:792,height:612},r=[10,7],h=72;function O(S,R,o,d){const b=Math.ceil(o[0]/r[1])*Math.ceil(o[1]/r[0])<Math.ceil(o[0]/r[0])*Math.ceil(o[1]/r[1]),[s,a]=b?[r[1],r[0]]:r,[j,w]=b?[d.height,d.width]:[d.width,d.height],M=Math.ceil(o[0]/s-1e-6),y=Math.ceil(o[1]/a-1e-6),C=M*y,P=[],l=[];let p=0;const c=e=>{const n=typeof e=="string"?A(e,!0):e;P.push(n),p+=n.length},g=(e,n)=>{l.push(p),c(`${l.length} 0 obj
${e}
`),n!==void 0&&(c(`stream
`),c(n),c(`
endstream
`)),c(`endobj
`)},t=e=>String(Math.round(e*1e3)/1e3);c(`%PDF-1.4
%âãÏÓ
`),g("<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>"),g(`<< /Type /Pages /Count ${C} /Kids [${Array.from({length:C},(e,n)=>`${5+2*n} 0 R`).join(" ")}] >>`),g(`<< /Type /XObject /Subtype /Image /Width ${R[0]} /Height ${R[1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${S.length} >>`,S),g("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");for(let e=0;e<y;e++)for(let n=0;n<M;n++){const T=Math.min(s,o[0]-n*s)*h,u=Math.min(a,o[1]-e*a)*h,i=(j-s*h)/2,f=w-(w-a*h)/2,m=f-u,x=[i,i+T].flatMap($=>[`${t($)} ${t(f+4)} m ${t($)} ${t(f+14)} l`,`${t($)} ${t(m-4)} m ${t($)} ${t(m-14)} l`]).concat([m,f].flatMap($=>[`${t(i-14)} ${t($)} m ${t(i-4)} ${t($)} l`,`${t(i+T+4)} ${t($)} m ${t(i+T+14)} ${t($)} l`])),B=[`q ${t(i)} ${t(m)} ${t(T)} ${t(u)} re W n`,`${t(o[0]*h)} 0 0 ${t(o[1]*h)} ${t(i-n*s*h)} ${t(f+e*a*h-o[1]*h)} cm /Map Do Q`,`0.5 w 0.35 G ${x.join(" ")} S`,`BT /F 9 Tf 0.35 g ${t(i+6)} ${t(m-13)} Td (${String.fromCharCode(65+e%26)}${n+1}) Tj ET`].join(`
`);g(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${t(j)} ${t(w)}] /Resources << /XObject << /Map 3 0 R >> /Font << /F 4 0 R >> >> /Contents ${l.length+2} 0 R >>`),g(`<< /Length ${B.length} >>`,B)}const D=p;c(`xref
0 ${l.length+1}
0000000000 65535 f 
${l.map(e=>`${String(e).padStart(10,"0")} 00000 n 
`).join("")}trailer
<< /Size ${l.length+1} /Root 1 0 R >>
startxref
${D}
%%EOF
`);const F=new Uint8Array(p);let E=0;for(const e of P)F.set(e,E),E+=e.length;return{pdf:F,sheets:[M,y]}}export{v as A4,L as LETTER,r as SHEET_SQUARES,O as battlePdf};
