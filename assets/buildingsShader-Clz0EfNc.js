import{an as ae}from"./model-B4TtF4p5.js";import{aY as Y,aZ as ie,a_ as se,aP as re,a$ as ne,b0 as le,b1 as ce}from"./standaloneBuildings-C9Sb5Nxc.js";import{g as $}from"./volumes-DnKX9ASU.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const b=256,V=2*Math.PI,S=e=>`rgb(${Math.round(e)} ${Math.round(e)} ${Math.round(e)})`,z=(e,o,s,i)=>`rgb(${Math.round(e+o)} ${Math.round(e+s)} ${Math.round(e+i)})`,U=(e,o)=>(e%o+o)%o,fe=new Set([...ie,"leaf-scale","obsidian","riveted","service-panel","cassette","glazing","solar","canopy","snow","bitumen","fungal","cuticle","pores","membrane"]),he=new Set(["indian-temple","dravidian-temple","rajput-fort","south-asian-metropolis"]),K={"MAT-TILE-CLAY":"tile","MAT-PLASTER-LIME":"plaster","MAT-SLATE":"slate","MAT-STONE-ASHLAR":"stone","MAT-STONE-DRY":"stone","MAT-STONE-MORTAR":"stone","MAT-BASALT":"stone","MAT-LIMESTONE":"stone","MAT-THATCH":"thatch","MAT-REED":"reed","MAT-PALM":"palm","MAT-BARK":"bark","MAT-BAMBOO":"bamboo","MAT-WOOD-SHINGLES":"shingle","MAT-FELT":"felt","MAT-HIDE":"hide","MAT-TURF":"turf","MAT-MUD-PLASTER":"earth"};function Ke(e,o){const s=Math.abs(e[2])/(Math.hypot(e[0],e[1],e[2])||1);return s>.995?"terrace":s<.72&&/^(?:worship\.(?:temple|shrine)(?:\.|$)|(?:vimana|gopuram)$)/.test(o)?"tower":"pitch"}function de(e,o,s="pitch",i){if(o==="cuticle"||o==="pores")return o;const t=K[o]??o;if(he.has(e)){if(t==="tile")return s==="terrace"?"terrace-clay":e==="south-asian-metropolis"?"pressed-clay":"country-clay";if(t==="MAT-BURNT-BRICK")return s==="terrace"?"terrace-clay":"brick-courses";if(t==="stone"||t==="slab")return s==="tower"?"dressed-courses":s==="terrace"?e==="rajput-fort"?"sandstone-flags":"stone-flags":"roof-slabs";if((t==="plaster"||t==="lime")&&s==="terrace")return"lime-terrace"}const r=K[o]??i??o,a=/^(?:zinc|metal|lead|bitumen|glass|fungal|snow|ruin)$/.test(r)?r:Y(r,s==="terrace",e)??r;if(["lime","felt","metal","steel","zinc","glass","bitumen","plaster"].includes(a)){if(e==="futuristic-space-colony"||e==="corporate-arcology")return a==="glass"?"glazing":"cassette";if(e==="cyberpunk")return"service-panel";if(e==="solarpunk"&&a!=="plaster")return"solar";if(e==="duergar-hold"||e==="dieselpunk"||e==="dwarven"||e==="gnomish")return"riveted";if(e==="biopunk-organic-city")return"membrane";if(e==="myconid-colony")return"fungal"}if((e==="elven"||e==="merfolk-tidal")&&["tile","slate","shingle","palm"].includes(a))return"leaf-scale";if(e==="drow-enclave"&&["slab","slate","stone","paving"].includes(a))return"obsidian";if(a==="tile")return Y("tile",!1,e)??"tile";switch(a){case"plaster":return"lime";case"lead":case"zinc":case"steel":return"metal";case"glass":return"glazing";case"ruin":case"stone":return"slab";case"wood":return"shingle";case"fabric":return"felt";default:return fe.has(a)?a:""}}function M(e){let o=e|0;return()=>(o=Math.imul(o,1664525)+1013904223|0,(o>>>0)/4294967296)}function D(e,o,s,i,t,r){const a=b/o,l=b/s;for(let n=s;n>=-1;n--){const f=U(n,s);for(let h=-1;h<=o;h++){const c=U(h,o);e.save(),e.translate((h+(i?(f&1)*.5:0))*a,n*l),r(a,l,M(t^Math.imul(c+1,1757159915)^Math.imul(f+1,739982445)),c,f),e.restore()}}}function x(e,o,s,i,t,r,a){e.strokeStyle=S(o),e.lineWidth=s,e.beginPath(),e.moveTo(i,t),e.lineTo(r,a),e.stroke()}function ue(e,o,s){const i=o==="brick-courses",t=i||o==="terrace-clay",r=o==="sandstone-flags",a=i?12:t?10:o==="paving"?6:4,l=i?31:t?12:o==="dressed-courses"?11:o==="roof-slabs"?7:5,n=o==="roof-slabs"?1.45:i?.75:.95,f=(h,c)=>M(s^Math.imul(U(h,a)+1,1757159915)^Math.imul(U(c,l)+1,739982445))()-.5;D(e,a,l,!0,s,(h,c,d,u,p)=>{const g=f(u,p)*h*.3,y=h+f(u+1,p)*h*.3,w=f(0,p)*c*.22,m=c+f(0,p+1)*c*.22,v=207+(d()-.5)*(t?17:9);if(e.fillStyle=t?z(v,13,-3,-13):r?z(v,8,1,-11):z(v,1,0,-2),e.fillRect(g,w,y-g+.2,m-w+.2),x(e,v-45,n,g+.2,w,g+.2,m),x(e,v-53,n,g,m-.4,y,m-.4),i||x(e,v+19,.85,g+1,m-1.6,y-1,m-1.6),!t)for(let k=0;k<8;k++){const E=g+(y-g)*d(),N=w+(m-w)*d();x(e,v+(d()-.5)*20,.45,E,N,Math.min(y,E+1+d()*3),N+.3)}})}function pe(e,o,s){D(e,o?12:16,o?8:9,!1,s,(i,t,r,a)=>{const l=204+(r()-.5)*(o?13:22),n=p=>z(l+p,15,-2,-14);e.translate(0,t*.32*M(s^Math.imul(a+1,2246822507))());const f=e.createLinearGradient(0,0,i,0);for(const[p,g]of o?[[0,-19],[.13,5],[.24,2],[.32,-7],[.38,3],[.62,3],[.69,-7],[.77,3],[.9,4],[1,-16]]:[[0,3],[.28,-7],[.54,-2],[.8,6],[1,1]])f.addColorStop(p,n(g));if(e.fillStyle=f,e.fillRect(0,0,i+.2,t+.3),x(e,l-25,.8,i*.05,t-1.4,i*.57,t-.8),o)return;const h=i*(.56+r()*.045),c=i*.98,d=.055*i,u=e.createLinearGradient(h-d,0,c,0);u.addColorStop(0,n(-24)),u.addColorStop(.36,n(14)),u.addColorStop(.62,n(8)),u.addColorStop(1,n(-15)),e.beginPath(),e.moveTo(h,0),e.lineTo(c-d,0),e.lineTo(c,t-1),e.quadraticCurveTo((h+c)/2,t+1.3,h-d,t-.7),e.closePath(),e.fillStyle=u,e.fill(),x(e,l-32,1,h-d,t-.65,c,t-1.05)})}function me(e,o){D(e,4,4,!1,o,(s,i,t)=>{for(let r=0;r<5;r++){const a=t()*s,l=t()*i;e.beginPath(),e.moveTo(a,l),e.quadraticCurveTo(a+s*.14,l-i*.1,a+s*.29,l-i*.07),e.strokeStyle=S(205+t()*8),e.lineWidth=.7+t()*1.1,e.stroke()}})}function ve(e,o,s){const i=o==="shingle",t=o==="leaf-scale",r=o==="slab"||o==="obsidian";D(e,r?6:t?9:13,t?8:12,!0,s,(n,f,h)=>{const c=192+h()*35,d=f+h()*(r?2.4:1.5),u=t?f*.36:o==="tile"?f*.14:h()*1.5,p=.7+h()*.7,g=.45+h()*.45,y=n-.45;e.fillStyle=S(115),e.fillRect(0,0,n,f),e.beginPath(),e.moveTo(g,-.5),e.lineTo(y,-.5),e.lineTo(y,d-u),e.quadraticCurveTo(n*.84,d,n*.5,d+u*.2),e.lineTo(g+n*.09,d-u*.35),e.lineTo(g,d-u-h()*1.6),e.closePath();const w=e.createLinearGradient(0,0,0,d);if(w.addColorStop(0,S(c-18)),w.addColorStop(.35,S(c)),w.addColorStop(.91,S(c+4)),w.addColorStop(1,S(c-18)),e.strokeStyle=S(124),e.lineWidth=p*2,e.stroke(),e.fillStyle=w,e.fill(),e.clip(),o==="tile"&&h()<.34&&(e.fillStyle=h()<.6?"rgba(172,87,42,.21)":"rgba(242,180,110,.19)",e.fillRect(0,0,n,d)),t){e.fillStyle=h()<.27?"rgba(220,188,108,.26)":"rgba(82,159,141,.17)",e.fillRect(0,0,n,d),x(e,c+14,.8,n*.5,1,n*.5,d);for(let m=1;m<=4;m++){const v=m*f/5;x(e,c-15,.7,0,v-4,n*.5,v+3),x(e,c-15,.7,n,v-4,n*.5,v+3)}}else if(i){for(let m=0;m<12;m++){const v=h()*n,k=h()*f;x(e,c+(h()-.54)*54,.3+h()*.8,v,k-f*.65,v+h()*1.5,k+f*.75)}if(h()<.5){const m=n*(.2+.6*h());x(e,c-52,.75,m,d,m+.5,d-f*(.15+h()*.5))}}else if(r||o==="slate"){for(let m=0;m<4;m++){const v=n*h(),k=f*h();x(e,c+(h()-.48)*48,.4+h()*.7,v-n*.2,k+f*.1,v+n*.28,k-f*.08)}o==="obsidian"&&(e.fillStyle=z(c-20,15,-15,27),e.beginPath(),e.moveTo(n,f*.28),e.lineTo(n,f),e.lineTo(n*.64,f),e.fill(),e.strokeStyle="rgba(225,151,231,.72)",e.lineWidth=.9,e.beginPath(),e.moveTo(n,f*.28),e.lineTo(n*.64,f),e.stroke())}if(t||x(e,c+15,.8,n*.13,d-1.6,n*(.53+h()*.31),d-1.5),(o==="tile"||o==="slate"||o==="slab")&&h()<.085){let m=n*(.25+.5*h()),v=d;const k=(h()-.5)*n*.17;for(let E=0;E<4;E++){const N=m+k+(h()-.5)*3,_=v-f*(.055+h()*.1);x(e,c+25,.8,m+.9,v,N+.9,_),x(e,c-82,1.1-E*.2,m,v,N,_),m=N,v=_}}})}function ge(e,o,s){const i=o==="glazed",t=o==="bamboo";D(e,t?25:i?11:10,t?1:8,!1,s,(r,a,l)=>{const n=191+l()*(i?15:32),f=e.createLinearGradient(0,0,r,0);for(const[h,c]of[[0,-39],[.09,-18],[.28,4],[.53,10],[.61,-39],[.69,8],[.76,i?38:27],[.85,7],[1,-39]]){const d=n+c;f.addColorStop(h,i?z(d,-20+c*.18,7,5+c*.18):t?S(d):z(d,12,-2,-13))}if(e.fillStyle=f,e.fillRect(0,0,r+.1,a+.1),t){const h=l()*32;for(let c=h;c<a;c+=a/8)x(e,n-33,1.8,.4,c,r-.4,c+.4),x(e,n+18,.7,.6,c+.8,r-.8,c+1.2)}else e.strokeStyle=S(n-52),e.lineWidth=1.45,e.beginPath(),e.moveTo(0,a-1.6),e.quadraticCurveTo(.32*r,a+.8,.61*r,a-1.3),e.quadraticCurveTo(.78*r,a-4.7,r,a-1.6),e.stroke(),x(e,n+20,.6,r*.68,a-2.8,r*.8,a-3.65)})}function ye(e,o){D(e,10,6,!0,o,(s,i,t)=>{const r=s*(.4+t()*.2),a=(t()-.5)*s*.29,l=i*(.95+t()*.17);for(let n=0;n<34;n++){const f=t()-.5,h=r+f*s*1.33,c=l-Math.abs(f)*i*.45+t()*i*.12,d=Math.abs(f)*-i*.6,u=160+t()*81;x(e,u,2.1,r,d,h+a,c),x(e,u-32,.75,h+a,c-1.3,h+a,c+.25)}x(e,225,1,r,0,r+a,l)})}function be(e,o,s){const i=o?5:6,t=b/i,r=(a,l=0)=>o?z(a,5+l,0,-9-l):z(a,8+l,-1,-12-l);e.fillStyle=r(191),e.fillRect(0,0,b,b),e.lineCap="round";for(let a=i+1;a>=-1;a--){const l=M(s^Math.imul(U(a,i)+1,739982445)),n=(a+1)*t+(l()-.5)*8,f=L(o?17:12,1,l),h=L(29,1,l),c=L(19,1,l),d=u=>n+f(U(u,b)/b,0)*(o?10:17);for(let u=0;u<82;u++){const p=l()*b,g=p+1+l()*5,y=1+l()*2.2;e.strokeStyle=r(139+l()*29),e.lineWidth=.9+l()*1.1,e.globalAlpha=.12+l()*.2;for(let w=p<10?b:0;w>=(g>b-3?-b:0);w-=b)e.beginPath(),e.moveTo(p+w,d(p)+y),e.quadraticCurveTo((p+g)/2+w,d((p+g)/2)+y+.6,g+w,d(g)+y),e.stroke()}for(let u=0;u<(o?420:495);u++){const p=l()*b,g=p/b,y=h(g,0),w=3*y+(l()-.5)*5,m=d(p)+(l()-.5)*(o?8:13)-(l()<.23?l()*t*.64:0),v=t*(l()<.25?.15+l()*.47:.69+l()*.43),k=c(g,0)*(o?4:7)+(l()-.5)*(o?1.9:6),E=(l()-.5)*(o?1:4.3),N=(o?.36:.29)+l()*(o?.72:.87),_=197+y*28+(l()-.44)*53,q=l()<.31;if(!(m<-2||m-v>b+2))for(let T=p<10?b:0;T>=(p>b-10?-b:0);T-=b){const C=p+T;if(e.beginPath(),e.moveTo(C+k,m-v),e.bezierCurveTo(C+k*.8+E,m-v*.68,C+E,m-v*.3,C,m),e.strokeStyle=r(_-36,w),e.lineWidth=N+.88,e.globalAlpha=o?.24:.31,e.stroke(),e.strokeStyle=r(_,w),e.lineWidth=N,e.globalAlpha=.84,e.stroke(),q){const P=C+E*.17;e.beginPath(),e.moveTo(P,m-Math.min(7,v*.4)),e.quadraticCurveTo(P,m-2,C-(o?.12:.35),m+(o?.1:.6)),e.strokeStyle=r(_+25,w+2),e.lineWidth=o?.42:.47,e.globalAlpha=.72,e.stroke()}}}}e.globalAlpha=1}function we(e,o){e.fillStyle=S(147),e.fillRect(0,0,b,b);for(let s=0;s<2;s++)D(e,5,6,!0,o^Math.imul(s,2135587861),(i,t,r)=>{e.translate(i*r(),t*r()),e.rotate(r()*V);for(let a=0;a<4;a++){e.rotate(.9+r());const l=t*(.55+r()*.44);x(e,151+s*15,1.25,0,0,0,l);for(let n=0;n<5;n++)for(const f of[-1,1]){const h=(n+.7)*l/5,c=(5+r()*5)*(1-.09*n),d=160+s*22+r()*48,u=c*f*.58,p=h+c*.44;e.beginPath(),e.moveTo(0,h),e.quadraticCurveTo(u,h-1.6,c*f,h+c*.65),e.quadraticCurveTo(u,p+3,0,h),e.fillStyle=s?z(d,4,14,-24):z(d,-13,7,-6),e.fill(),x(e,d+15,.45,0,h,u,p)}}})}function xe(e,o){D(e,3,2,!0,o,(s,i,t)=>{const r=199+t()*15;e.fillStyle=z(r,4,0,-7),e.fillRect(0,0,s,i+.5);for(let a=0;a<65;a++){const l=t()*s,n=t()*i,f=Math.min(i,n+6+t()*50),h=(t()-.5)*3.8;e.beginPath(),e.moveTo(l,n),e.bezierCurveTo(l+h,n+4,l-h,f-5,l+h*.45,f),e.strokeStyle=S(r+(t()-.58)*37),e.lineWidth=.4+t()*1.15,e.stroke()}e.beginPath(),e.moveTo(0,i-1.2);for(let a=1;a<=9;a++)e.lineTo(a*s/9,i-t()*1.8);e.strokeStyle=S(r-25),e.lineWidth=1,e.stroke(),x(e,r-18,.9,.5,i*.15,.8,i)})}function ke(e,o,s){D(e,8,8,!1,s,(i,t,r)=>{for(let a=0;a<(o?3:38);a++){const l=i*r(),n=t*r(),f=r()*V,h=o?i*(.22+r()*.42):.8+r()*2.1,c=Math.cos(f)*h,d=Math.sin(f)*h,u=208+(r()-.55)*(o?22:32);e.beginPath(),e.moveTo(l,n),e.quadraticCurveTo(l+c*.57-d*.09,n+d*.54+c*.09,l+c,n+d),e.strokeStyle=z(u,2,0,-3),e.lineWidth=o?.7:.45,e.stroke()}})}function Se(e,o,s){const i=o==="glazing"||o==="solar",t=o==="riveted"||o==="cassette"||o==="service-panel";D(e,i||t?3:6,i?4:t?3:2,!i,s,(r,a,l)=>{const n=199+l()*19,f=e.createLinearGradient(0,0,r,i?a*.63:0),h=c=>o==="solar"?z(c,-32,-7,21):i?z(c,-18,5,11):S(c);if(f.addColorStop(0,h(n-(i?27:12))),f.addColorStop(.44,i?z(n+6,-2,12,22):S(n+5)),f.addColorStop(.46,h(n+(i?2:5))),f.addColorStop(1,h(n-4)),e.fillStyle=f,e.fillRect(0,0,r+.2,a+.2),x(e,n-(i?81:47),i?3.3:2.4,1.5,0,1.5,a),x(e,n+26,1,3,0,3,a),x(e,n-46,i?2.7:1.2,0,a-1,r,a-1),t){for(const c of[6,r-5])for(const d of[5,a-6])e.fillStyle=S(n-63),e.beginPath(),e.arc(c,d,1.35,0,V),e.fill(),e.fillStyle=S(n+25),e.fillRect(c-.7,d-.9,1.1,.9);if(o==="service-panel"&&l()<.42){e.fillStyle=S(n-21),e.fillRect(r*.3,a*.28,r*.43,a*.38);for(let c=0;c<6;c++)x(e,n-66,1.5,r*.34,a*.32+c*a*.052,r*.69,a*.32+c*a*.052);e.fillStyle="#685e66",e.fillRect(r*.29,a*.68,r*.36,4),e.fillStyle=l()<.7?"#83f3ec":"#ffc98b",e.fillRect(r*.31,a*.68+.7,r*.26,2.4)}else if(o==="cassette"){const c=a*.78;x(e,n-21,1.25,6,c,r*.3,c),x(e,n-21,1.25,r*.3,c,r*.36,c+5),x(e,n-21,1.25,r*.36,c+5,r-7,c+5),e.fillStyle=l()<.78?"#81c9db":"#dcaa6b",e.fillRect(r*.4,c+3.5,r*.23,2.5)}}else if(o==="solar"){for(let c=1;c<8;c++)x(e,n-34,.85,c*r/8,1,c*r/8,a-2);for(let c=1;c<6;c++)x(e,n+15,.65,3,c*a/6,r,c*a/6)}})}function L(e,o,s){const i=e+1,t=new Float32Array(i*(o+1));for(let r=0;r<o;r++){for(let a=0;a<e;a++)t[r*i+a]=s()-.5;t[r*i+e]=t[r*i]}return t.copyWithin(o*i,0,i),(r,a)=>{const l=r*e,n=a*o,f=Math.floor(l),h=Math.floor(n),c=h*i+f,d=l-f,u=n-h,p=d*d*(3-2*d),g=u*u*(3-2*u),y=t[c]+(t[c+1]-t[c])*p,w=t[c+i]+(t[c+i+1]-t[c+i])*p;return y+(w-y)*g}}function Te(e,o){const s=M(o),i=L(6,5,s);for(let t=0;t<3200;t++){const r=s()*b,a=s()*b,l=i(r/b,a/b)*.74,n=2+s()*5,f=s()*37,h=Array.from({length:4},()=>({dx:(l+s()-.5)*n,dy:n*(.5+.55*s()),base:s()*3-1.5}));for(const c of[0,r<10?b:-b])for(const d of[0,a<10?b:-b]){const u=r+c,p=a+d;if(!(u<-10||u>b+10||p<-10||p>b+10))for(const g of h){const y=u+g.base,w=y+g.dx;x(e,126+f,1.14,y,p,w,p-g.dy),x(e,215+f,.89,y-.45+g.dx*.25,p-g.dy*.26,w-.45,p-g.dy)}}}}function Ee(e){const o=a=>a-Math.floor(a),s=a=>Math.min(o(a),1-o(a)),i=a=>Math.sqrt(Math.max(0,1-a*a)),t=a=>Math.min(1,Math.max(0,a)),r=te(e);if(["tile","slate","shingle","slab","obsidian","leaf-scale"].includes(e)){const a=e==="leaf-scale",l=e==="slab"||e==="obsidian",n=l?6:a?9:13,f=a?8:12,h=e==="tile"?39:e==="slate"||l?28:32,c=e==="tile"?21:a?13:6,d=M(r^739),u=Array.from({length:n*f},()=>8*d()-4);return(p,g)=>{let y=Math.floor(g*f),w=o(p*n-(y&1)*.5),m=o(g*f);const v=(a?.34:e==="tile"?.15:.06)*Math.pow(w*2-1,2);m>1-v&&(w=o(w+.5),m-=1,y++);const k=t(s(w)*14),E=U(Math.floor(p*n-(y&1)*.5),n),N=u[U(y,f)*n+E]*(2*w-1);return 4+k*((h+N)*t(m+.02)+c*(1-(2*w-1)**2))}}if(["pantile","glazed","bamboo","country-clay","pressed-clay"].includes(e)){const a=e==="bamboo",l=e==="pressed-clay",n=e==="country-clay",f=a?25:l?12:n?16:e==="glazed"?11:10,h=Array.from({length:f},(c,d)=>l||n?.32*M(r^Math.imul(d+1,2246822507))():0);return(c,d)=>{const u=o(c*f),p=o(d*(n?9:8)-h[U(Math.floor(c*f),f)]);return a?4+33*i(2*u-1)+3*t(1-s(p)*17):l?6+18*p+14*i((u-.14)/.14)+14*i((u-.86)/.14):6+17*p+48*i((u-.785)/.208)+12*Math.max(0,1-i((u-.29)/.31))*(u<.59?1:0)}}if(e==="thatch"||e==="reed"||e==="palm"){const a=e==="reed",l=a?5:6,n=L(19,3,M(r^124)),f=L(58,8,M(r^313)),h=L(a?17:12,l,M(r^461));return(c,d)=>{const u=o(c),p=o(d),g=p*l+.29*h(u,p);return 30+16*n(u,p)+8*f(u,p)+13*Math.sin(Math.PI*g)**2}}if(["metal","cassette","riveted","service-panel","glazing","solar","bitumen"].includes(e)){const a=e==="solar"||e==="glazing",l=["cassette","riveted","service-panel"].includes(e),n=a||l?3:6,f=a?4:l?3:2;return(h,c)=>{const d=c*f,u=h*n-(a?0:(Math.floor(d)&1)*.5);return 8+t(1-s(u-1.5*n/b)*b/(n*2.7))*(l?21:32)+t(1-s(d)*b/(f*2))*11}}if(e==="turf"||e==="bark"){const a=L(17,14,M(r)),l=L(56,44,M(r^364));return(n,f)=>33+19*a(o(n),o(f))+9*l(o(n),o(f))}}function te(e,o=0){let s=o|0;for(let i=0;i<e.length;i++)s=Math.imul(s,31)+e.charCodeAt(i)|0;return s}function Ne(e,o,s,i=0){const t=te(s,i);switch(e.save(),e.scale(o/b,o/b),e.fillStyle=S(209),e.fillRect(0,0,b,b),s){case"tile":case"slate":case"slab":case"shingle":case"obsidian":case"leaf-scale":ve(e,s,t);break;case"paving":case"brick-courses":case"terrace-clay":case"stone-flags":case"sandstone-flags":case"roof-slabs":case"dressed-courses":ue(e,s,t);break;case"country-clay":case"pressed-clay":pe(e,s==="pressed-clay",t);break;case"lime-terrace":me(e,t);break;case"bark":xe(e,t);break;case"felt":case"hide":ke(e,s==="hide",t);break;case"pantile":case"glazed":case"bamboo":ge(e,s,t);break;case"palm":ye(e,t);break;case"thatch":case"reed":be(e,s==="reed",t);break;case"turf":Te(e,t);break;case"canopy":we(e,t);break;case"metal":case"riveted":case"cassette":case"service-panel":case"glazing":case"solar":case"bitumen":Se(e,s,t);break}e.restore();const r=M(t^199907593),a=s==="turf",l=s==="fungal"||s==="membrane",n=s==="felt"||s==="hide",f=s==="thatch"||s==="reed",h=s==="earth"||s==="bitumen",c=s==="shingle"||s==="bark",d=L(5,s==="snow"?9:5,r),u=L(a?39:s==="fungal"?10:18,a?30:s==="fungal"?9:f?6:16,r),p=L(f?146:c?112:84,f?19:c?9:79,r),g=e.getImageData(0,0,o,o),y=g.data;let w=0;for(let v=0;v<o;v++){const k=(v+.5)/o;for(let E=0;E<o;E++){const N=(E+.5)/o,_=(v*o+E)*4,q=d(N,k),T=u(N,k),C=p(N,k);let P=0,I=0,H=0,G=0;if(l)if(s==="fungal"){const R=Math.max(0,Math.min(1,(T+C*.075-.24)*8));P=22*R+T*6,I=4+10*R,H=-2+8*R,G=-4+3*R}else{const R=Math.abs(T+.12*C);P=R<.034?18:R<.069?-13:T*34,R<.034?(I=-32,H=28,G=8):(I=6,H=-4,G=10)}else if(s==="cuticle")P=3.8*Math.sin(2*Math.PI*(k*28+q*1.8+T*.38))+4*T,I=3*T,G=-3*T;else if(s==="pores"){const R=Math.cos(2*Math.PI*N*53+T)*Math.cos(2*Math.PI*k*48+.6*C);P=-11*Math.max(0,(R-.4)/.6)}else if(a)I=26*T-4,H=10,G=-18-18*T;else if(f){const R=Math.max(0,q*.55+T*.65-.1);P=-24*R+13*C,I=-11*R,H=5*R,G=6*R}else s==="earth"&&Math.abs(T+.07*C)<.015&&q>.1&&(P=-23);const j=P+(a?38:n?12:19)*q+(a?28:n?5:11)*T+(a?18:c?31:h?22:n?6:10)*C+(r()-.5)*(h?24:a?19:n?5:9);y[_]+=j+I,y[_+1]+=j+H,y[_+2]+=j+G,w+=.2126*y[_]+.7152*y[_+1]+.0722*y[_+2]}}const m=209-w/(o*o);for(let v=0;v<y.length;v+=4)y[v]+=m,y[v+1]+=m,y[v+2]+=m;e.putImageData(g,0,0)}const O=256,B=128,J=1+Math.log2(O),A=[],Z=new Map;function Je(e,o,s,i,t){const r=e==="roof"?de(o,s,i,t):re(o,s);if(!r)return 0;const a=e+"/"+r,l=Z.get(a);return l!==void 0?l:A.length===B?0:(A.push({kind:e,culture:o,material:s,style:r}),Z.set(a,A.length),A.length)}const Ze=()=>A.length,Re={rubble:[0,0,.18],coursedStone:[0,0,.08],sandstone:[0,1,.14],barkSheets:[1,0,.89],bark:[1,0,.82],lime:[0,1,.86],"lime-terrace":[0,1,.28],whitewash:[0,1,.9],felt:[1,1,.84]};let F;function ze(){return F||(F=new Image,F.src=new URL(""+new URL("houseMaterials-Bg59hmf7.webp",import.meta.url).href,import.meta.url).href),F}const X=new Set;function _e(e){if(!(!X.delete(e)||X.size)){for(const o of A)o.mips=void 0,o.profiled=!1;F=void 0}}function Ce(e,o){const s=A[e-1];if(!s||typeof document>"u")return[];if(X.add(o),s.mips)return s.mips;const i=Re[s.style],t=i&&typeof Image<"u"?ze():void 0;if(t&&!t.complete)return[];const r=[];let a;for(let l=O;l>=1;l/=2){const n=document.createElement("canvas");n.width=n.height=l;const f=n.getContext("2d",{willReadFrequently:!0});if(!f)return[];if(a)f.drawImage(a,0,0,l,l);else if(s.kind==="roof"?Ne(f,l,s.style):se(f,l,s.culture,s.material),t&&i&&t.naturalWidth){const h=t.naturalWidth/2;f.globalAlpha=i[2],f.drawImage(t,i[0]*h,i[1]*h,h,h,0,0,l,l),f.globalAlpha=1}r.push(f.getImageData(0,0,l,l)),a=n}return s.mips=r,r}function Me(e,o){const s=2*(o*11-Math.floor(o*11))-1;return 3+65*Math.sqrt(Math.max(0,1-s*s))}function Q(e){if(e.profiled)return!0;const o=e.kind==="roof"?Ee(e.style):e.style==="logs"?Me:void 0;if(!o||!e.mips)return!1;let s;for(const{width:i,data:t}of e.mips){for(let r=0;r<i;r++)for(let a=0;a<i;a++){const l=4*(r*i+a)+3;if(s){const n=4*(4*r*i+2*a)+3;t[l]=(s[n]+s[n+4]+s[n+8*i]+s[n+8*i+4])*.25}else t[l]=Math.min(240,3.2*o((a+.5)/i,(r+.5)/i))}s=t}return e.profiled=!0,!0}class Qe{constructor(o,s=!1){this.gl=o,this.relief=s}texture;ready=0;charge;capacity=0;upload(o){const s=this.gl;for(const[i,t]of A[o].mips.entries())s.texSubImage3D(s.TEXTURE_2D_ARRAY,i,0,0,o,t.width,t.height,1,s.RGBA,s.UNSIGNED_BYTE,t.data)}step(o){if(this.ready>=A.length)return!0;if(!Ce(this.ready+1,this).length)return!F||F.complete;const i=this.gl;if(this.ready===this.capacity){const t=Math.min(B,2**Math.ceil(Math.log2(Math.max(16,A.length)))),r=i.createTexture();if(!r)return!0;i.bindTexture(i.TEXTURE_2D_ARRAY,r),o?.(),i.texStorage3D(i.TEXTURE_2D_ARRAY,J,i.RGBA8,O,O,t);const a=$(i).ledger.charge({owner:"houses:surfaces",priority:"required",format:"RGBA8",width:O,height:O,layers:t,levels:J});i.texParameteri(i.TEXTURE_2D_ARRAY,i.TEXTURE_MIN_FILTER,i.LINEAR_MIPMAP_LINEAR),i.texParameteri(i.TEXTURE_2D_ARRAY,i.TEXTURE_MAG_FILTER,i.LINEAR),i.texParameteri(i.TEXTURE_2D_ARRAY,i.TEXTURE_WRAP_S,i.REPEAT),i.texParameteri(i.TEXTURE_2D_ARRAY,i.TEXTURE_WRAP_T,i.REPEAT);const l=$(i).anisotropy();l&&i.texParameterf(i.TEXTURE_2D_ARRAY,l.parameter,Math.min(4,l.max));for(let n=0;n<this.ready;n++)this.upload(n);this.texture&&i.deleteTexture(this.texture),this.charge?.release(),this.charge=a,this.texture=r,this.capacity=t}else i.bindTexture(i.TEXTURE_2D_ARRAY,this.texture);return this.relief&&Q(A[this.ready]),o?.(),this.upload(this.ready),i.bindTexture(i.TEXTURE_2D_ARRAY,null),this.ready++,this.ready>=A.length}enableRoofRelief(){if(this.relief||(this.relief=!0,!this.texture))return;const o=this.gl;o.bindTexture(o.TEXTURE_2D_ARRAY,this.texture);for(let s=0;s<this.ready;s++)Q(A[s])&&this.upload(s);o.bindTexture(o.TEXTURE_2D_ARRAY,null)}lost(){this.charge?.release(),this.charge=void 0,this.texture=void 0,this.ready=this.capacity=0}dispose(){_e(this),this.texture&&this.gl.deleteTexture(this.texture),this.lost()}}const et=`
vec3 houseFaceColor(float value){
  uint c=uint(value<0.?-value-1.:value);
  return vec3(float(c>>16u),float((c>>8u)&255u),float(c&255u))/255.;
}`,Ae=`
uniform highp sampler2DArray uHouseSurface;
uniform float uHouseSurfaceReady;
vec3 houseSurface(vec3 base, float layer, vec3 N, vec3 p, vec3 surfaceMetres){
  float variation=floor(max(0.,layer-1.)/${B}.);
  layer-=variation*${B}.;
  if(layer<.5||layer>uHouseSurfaceReady)return base;
  vec2 uv=surfaceMetres.xy/3.+vec2(variation*.237,0.);
  vec2 dx=dFdx(uv),dy=dFdy(uv);
#ifdef HOUSE_CLOSE_INSPECTION
  // Keep the original metric UVs. Sample slightly more finely at grazing
  // angles in inspection without changing tile size as the camera moves.
  if(premium){ dx*=.83;dy*=.83; }
#endif
  vec3 px=dFdx(p),py=dFdy(p);
  float footprint=max(length(dx),length(dy));
  if(footprint>=.34)return base;
  float fade=1.-smoothstep(.055,.34,footprint);
  vec3 rx=cross(py,N),ry=cross(N,px);
  float determinant=dot(px,rx);
#ifdef HOUSE_CLOSE_INSPECTION
  // Use the very same UV chart, mip footprint and pigment as the city. March
  // only on a resolved surface, in metres projected onto its tangent plane.
  // The roof profile is metric. A dark slate and a pale slate sit at
  // the same height. Walls retain their original pigment-based relief.
  bool profiled=premium && footprint<.035 && textureGrad(uHouseSurface,vec3(uv,layer-1.),dx,dy).a<.97;
  float amplitude=profiled ? .080+.023*roofRelief : reliefDepth;
  float closeWeight=ultra ? 1.-smoothstep(.006,.026,footprint) : 0.;
  if(closeWeight>0. && abs(determinant)>1e-10){
    vec3 V=normalize(eye-p);
    float facing=dot(N,V);
    vec2 shift=(dx*dot(V,rx)+dy*dot(V,ry))/determinant;
    shift*=amplitude*closeWeight*smoothstep(.04,.33,facing)/max(.33,facing);
    if(profiled)uv+=shift*.52;
    float previous=1.;
    for(int i=0;i<=10;i++){
      float stepDepth=float(i)*.1;
      vec4 texel=textureGrad(uHouseSurface,vec3(uv-shift*stepDepth,layer-1.),dx,dy);
      float height=profiled?texel.a:smoothstep(.36,.92,dot(texel.rgb,vec3(.2126,.7152,.0722)));
      float delta=1.-height-stepDepth;
      if(delta<=0.){
        float depth=max(0.,stepDepth+.1*delta/max(previous-delta,.0001));
        uv-=shift*depth;
        cavity=1.-(profiled?.15:.34)*depth*closeWeight;
        break;
      }
      previous=delta;
    }
  }
#endif
  vec4 centre=textureGrad(uHouseSurface,vec3(uv,layer-1.),dx,dy);
  vec3 ink=centre.rgb;
  vec3 pigment=mix(vec3(1.),ink/.82,.9);
  // Slow changes of exposure across the whole building, independent of the repeating units.
  // Both block grids are multiples of 256 m; these phases remain fixed as the mesh changes level.
  float phi=variation*1.87;
  float warp=sin(dot(p,vec3(-.1963495,.29,.3926991))-phi);
  float weather=sin(dot(p,vec3(.0981748,.16,.1963495))+phi+1.2*warp);
  weather+=.34*sin(dot(p,vec3(.3926991,.37,-.0981748))+phi+.65*warp);
  pigment*=vec3(1.)+weather*vec3(.023,.019,.014)-variation*vec3(.006,.009,.012);
  // Z carries distance below a real overhanging eave, or a value beyond its reach.
  pigment*=mix(.85,1.,smoothstep(0.,.48,surfaceMetres.z));
  if(footprint<.035&&abs(determinant)>1e-10){
    const float t=1./${O}.;
    const vec3 luma=vec3(.2126,.7152,.0722);
    vec4 plusU=textureGrad(uHouseSurface,vec3(uv+vec2(t,0.),layer-1.),dx,dy);
    vec4 plusV=textureGrad(uHouseSurface,vec3(uv+vec2(0.,t),layer-1.),dx,dy);
    // At arm's length a central difference keeps highlights centred on both
    // sides of a joint. Retain the cheaper forward sample on smaller houses.
    vec2 dh=vec2(dot(plusU.rgb-ink,luma),dot(plusV.rgb-ink,luma))*(.022/t);
#ifdef HOUSE_CLOSE_INSPECTION
    float recess=0.;
    vec2 slope=vec2(plusU.a,plusV.a)-centre.aa;
#endif
    if(footprint<.011){
      vec4 minusU=textureGrad(uHouseSurface,vec3(uv-vec2(t,0.),layer-1.),dx,dy);
      vec4 minusV=textureGrad(uHouseSurface,vec3(uv-vec2(0.,t),layer-1.),dx,dy);
      vec2 central=vec2(dot(plusU.rgb-minusU.rgb,luma),dot(plusV.rgb-minusV.rgb,luma))*(.046/(2.*t));
      dh=mix(central,dh,smoothstep(.004,.011,footprint));
#ifdef HOUSE_CLOSE_INSPECTION
      // Curvature isolates recessed seams even with the sun behind
      // the viewer. Reuse the normal's four samples, fading before mip blur.
      recess=(.5*max(plusU.a+minusU.a,plusV.a+minusV.a)-centre.a)*(1.-smoothstep(.004,.011,footprint));
      slope=mix(.5*vec2(plusU.a-minusU.a,plusV.a-minusV.a),slope,smoothstep(.004,.011,footprint));
#endif
    }
#ifdef HOUSE_CLOSE_INSPECTION
    if(profiled){
      dh=dh*.37+slope*(amplitude/t);
      float resolved=1.-smoothstep(.006,.026,footprint);
      // Sample up-sun in the real chart, including hips and rotated pans.
      // Contact is strongest directly beneath the previous course.
      vec2 ray=(dx*dot(light,rx)+dy*dot(light,ry))/determinant;
      float sunHeight=max(.04,dot(light,N));
      float blocker=0.;
      if(resolved>0.)for(int j=1;j<=3;j++){
        float reach=.011*float(j*j);
        float above=textureGrad(uHouseSurface,vec3(uv+ray*reach,layer-1.),dx,dy).a-centre.a;
        blocker=max(blocker,above*amplitude-sunHeight*reach);
      }
      float lip=clamp(max(-slope.y,0.)*2.,0.,1.);
      cavity*=1.-resolved*(.39*smoothstep(.001,.019,blocker)+(.22+.16*roofRelief)*lip);
      cavity*=1.-roofRelief*resolved*(.32*smoothstep(.01,.17,recess)+.19*(1.-smoothstep(.04,.40,centre.a)));
    }
#endif
    vec3 gradient=(dot(dh,dx)*rx+dot(dh,dy)*ry)/determinant;
#ifdef HOUSE_CLOSE_INSPECTION
    // Supply the perturbed normal to the complete lighting pass exactly once.
    if(premium){
      gradient*=profiled ? 1.46+.38*roofRelief : mix(.91+reliefDepth*19.,1.23+reliefDepth*34.,closeWeight);
      gradient/=max(1.,length(gradient)/(profiled?1.8:.95));
      reliefNormal=normalize(N-gradient*(1.-smoothstep(.009,.035,footprint)));
      return base*mix(vec3(1.),pigment,fade);
    }
#endif
    gradient/=max(1.,length(gradient)/.5);
    vec3 bumped=normalize(N-gradient);
    float relief=buildingLight(bumped)/buildingLight(N);
    pigment*=mix(1.,relief,1.-smoothstep(.008,.035,footprint));
  }
  return base*mix(vec3(1.),pigment,fade);
}`,Le="float grainHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}",Pe=`float wearNoise(vec2 p){
  vec2 i=floor(p),a=smoothstep(vec2(0.),vec2(1.),fract(p));
  return mix(mix(grainHash(i),grainHash(i+vec2(1,0)),a.x),
             mix(grainHash(i+vec2(0,1)),grainHash(i+vec2(1)),a.x),a.y);
}`,tt=`vec3 forecourt(vec2 p,bool modern){
  // Worn stone setts. Keep joints metric and resolve them gradually at
  // distance. Long-period stains and moss cross individual stone edges.
  vec2 d=fwidth(p);
  float aa=max(d.x,d.y);
  if(modern){
    vec2 gap=abs(fract(p/1.8+.5)-.5)*1.8;
    float seam=1.-smoothstep(.0,.009+aa,min(gap.x,gap.y));
    return vec3(.184,.20,.225)*(.98+.075*wearNoise(p*2.7)-.32*seam);
  }
  float patina=wearNoise(p*.47+vec2(3.2,1.3));
  vec2 q=p+vec2(.012*wearNoise(p*2.7),.015*wearNoise(p*1.95));
  float row=floor(q.y/.245);
  q.x+=.43*grainHash(vec2(row,7.));
  vec2 scale=vec2(.415,.245);
  vec2 blockId=floor(q/scale);
  vec2 corner=abs(fract(q/scale)-.5)*scale-scale*.5+.023;
  float seam=length(max(corner,vec2(0.)))+min(0.,max(corner.x,corner.y))-.016;
  float joint=smoothstep(-aa*.65,.003+aa*.65,seam);
  float value=grainHash(blockId);
  vec3 stone=mix(vec3(.205,.18,.141),vec3(.39,.335,.252),value);
  vec3 soil=mix(vec3(.075,.056,.035),vec3(.084,.104,.041),smoothstep(.37,.79,patina));
  vec3 paving=mix(stone,soil,.8*joint);
  paving=mix(paving,vec3(.278,.244,.193),smoothstep(.02,.13,aa));
  float grit=wearNoise(p*48.)-.5;
  return paving*(.75+.39*patina+.16*wearNoise(p*6.)+.19*grit*(1.-smoothstep(.01,.04,aa)));
}`,De=`vec3 reliefNormal;
float cavity=1., reliefDepth=.016, gloss=.03, roofRelief=0.;
`,Ue=`${Pe}
vec3 closeSurface(vec3 paint,float layer,vec3 n,vec3 vp,vec3 chart,int cls,float fp){
  vec3 originalPaint=paint;
  if(premium){
    if(cls>0 && cls<=13 && cls!=6 && n.y>.09){
      roofRelief=cls>=7 && cls<=10 ? .58 : 1.;
      // Bend pigment and height together. The chart is in metres, so
      // courses stay registered while the camera moves along a slope.
      if(cls<=5 || cls==11){
        vec2 q=chart.xy;
        chart.xy+=(.78+.26*exposure)*vec2(.029*(wearNoise(q*.81)-.5),
          .048*(wearNoise(q*vec2(.93,.46)+3.7)-.5));
      }
    }
    bool hard=cls==19 || cls==22 || cls==23 || cls==24 || cls==27 || cls==29 || cls==30;
    bool metal=cls==16 || cls==31;
    reliefDepth=metal?.006:hard?.032:cls==7 || cls==8?.038:cls<19?.024:.014;
    gloss=metal?.23:hard?.037:cls<19?.074:.045;
  }
  if(premium && (cls==7 || cls==8 || cls==9)){
    // Coherent straw bundles flow downhill even on long, uninterrupted pans.
    float clump=wearNoise(chart.xy*vec2(3.2,.39)+1.4);
    chart.x+=.053*(clump-.5);
    chart.y+=.072*(wearNoise(chart.xy*vec2(1.7,.45))-.5);
    paint*=mix(vec3(.71,.66,.59),vec3(1.02,.96,.85),clump);
    gloss=.012;
  }
  if(premium && (cls==24 || cls==14 || cls==19 || cls==15)){
    // Broad efflorescence and rain wash must not repeat every three
    // metres. Anchor the patina to the building, even across a UV seam.
    bool earth=cls==24 || cls==14;
    vec2 pos=abs(n.y)>.68 ? vp.xz : vec2(vp.x*n.z-vp.z*n.x,-vp.y);
    float field=wearNoise(pos*.74+.28*wearNoise(pos*2.7));
    float wash=wearNoise(pos*vec2(6.7,.85)+.32*field);
    float dust=smoothstep(.33,.86,.72*field+.28*wash);
    if(medina && earth) dust=.43+.31*(dust-.5);
    paint*=mix(vec3(.89,.834,.776),vec3(1.057,1.083,1.11),dust);
    if(!earth)paint=mix(originalPaint,paint,.46);
    reliefDepth=earth?.018:.009;
    gloss=earth?.007:.018;
  }
  vec3 skin=craftedSurface(paint,layer,n,vp,chart,float(cls),fp);
  if(premium && medina && (cls==24 || cls==14)){
    skin=mix(paint,skin,.69);
    reliefNormal=normalize(mix(n,reliefNormal,.70));
  }
  if(premium && modernStudio && (cls==30 || cls==16 || cls==31)){
    reliefNormal=normalize(mix(n,reliefNormal,.39));
    skin=mix(paint,skin,.83);
  }
  if(premium && cls>0 && cls<31 && fp<.042){
    // Grain smaller than an atlas texel, filtered in metres. Avoid
    // embossing the pigment of every wall as though it were cut stone.
    bool mineral=cls==24 || cls==14 || cls==19 || cls==15 || cls==22 || cls==23 || cls==29 || cls==30;
    bool fibre=cls==7 || cls==8 || cls==9 || cls==11;
    vec2 frequency=fibre ? vec2(155.,6.) : vec2(104.,104.);
    vec2 q=chart.xy*frequency;
    vec2 footprint=fwidth(q);
    float keep=1.-smoothstep(.42,1.7,max(footprint.x,footprint.y));
    float pores=wearNoise(q)-.5;
    float grit=wearNoise(q*.39+3.1)-.5;
    float strength=mineral?.168:fibre?.215:.073;
    float detail=pores*keep+.54*grit*(1.-smoothstep(.013,.042,fp));
    if(medina && (cls==24 || cls==14)) detail*=.35;
    if(modernStudio)detail*=.32;
    skin*=1.+strength*detail;
    vec3 gx=cross(dFdy(vp),n),gy=cross(n,dFdx(vp));
    float det=dot(dFdx(vp),gx);
    vec3 slope=dFdx(detail)*gx+dFdy(detail)*gy;
    if(abs(det)>1e-10)reliefNormal=normalize(reliefNormal-slope/det*(mineral?.0019:.00094));
  }
  vec3 ink=pow(max(skin,vec3(0.)),vec3(2.2));
  if(exposure < -1.) return ink;
  // Grain and tool marks belong to the stock, even when it is new.
  // Exposure controls bleaching, runoff and dirt, never texture opacity.
  float age=exposure<0. ? .07 : .31+.69*exposure;
  vec3 p=vp;
  vec2 uv=abs(n.y)>.72 ? p.xz : vec2(p.x*n.z-p.z*n.x,p.y*.37);
  float patches=wearNoise(uv*.52)+.42*wearNoise(uv*1.7)+.21*wearNoise(uv*5.);
  float streak=wearNoise(uv*vec2(5.,1.35));
  float damp=(1.-smoothstep(.0,1.4,p.y+.38*patches))*.47;
  float stain=smoothstep(.72,1.35,patches+.16*streak)*.35+damp;
  if(modernStudio || medina)age*=.55;
  float grey=dot(ink,vec3(.21,.72,.07));
  if(cls==20 || cls==21 || cls==11){
    float run=wearNoise(uv*vec2(16.,2.)+.56*streak);
    float bleach=smoothstep(.15,.94,.46*patches+.41*run+.17*streak);
    // Silver the exposed boards but retain honey in protected areas.
    float silver=age*(.13+.66*bleach);
    ink=mix(ink,vec3(1.04,1.,.94)*grey,silver);
    ink*=mix(vec3(.71,.64,.58),vec3(1.07,1.08,1.11),bleach);
    ink*=1.-age*(damp*.65+.24*smoothstep(.46,.93,run));
  }
  return mix(ink,mix(ink,vec3(grey),.32)*vec3(.86,.84,.78)*(1.-stain),age);
}`,Ie=`
uniform highp sampler2D cameraDepth;
uniform vec2 depthRange;


float ambientVisibility(vec3 normal,vec3 fromEye,mat4 cameraMatrix,vec2 uv){
  vec2 viewport=vec2(textureSize(cameraDepth,0));
  float z=1./gl_FragCoord.w;
  vec3 right=vec3(cameraMatrix[0][0],cameraMatrix[1][0],cameraMatrix[2][0]);
  vec3 up=vec3(cameraMatrix[0][1],cameraMatrix[1][1],cameraMatrix[2][1]);
  // One pixel of the projected ray at unit depth.
  vec3 stepX=2.*right/(viewport.x*dot(right,right));
  vec3 stepY=2.*up/(viewport.y*dot(up,up));
  vec3 ray=fromEye/z;
  float footprint=length(stepY)*z;
  float radius=clamp(.79/footprint,4.,120.);
  float phase=6.283185*fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
  vec2 dir=vec2(cos(phase),sin(phase));
  float sum=0.;
  for(int i=0;i<24;i++){
    float u=(float(i)+.5)/24.;
    vec2 delta=round(dir*(2.+radius*u*u));
    dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
    vec2 sampleUv=uv+delta/viewport;
    if(any(lessThan(sampleUv,vec2(0)))||any(greaterThan(sampleUv,vec2(1)))) continue;
    float depth=textureLod(cameraDepth,sampleUv,0.).x;
    float distanceZ=depthRange.x*depthRange.y/mix(depthRange.y,depthRange.x,depth);
    vec3 v=(distanceZ-z)*ray+distanceZ*(delta.x*stepX+delta.y*stepY);
    float len=length(v);
    sum+=max(0.,dot(normal,v)-.003-.09*len)/(len+.007)*(1.-smoothstep(.15,1.08,len));
  }
  return max(.27,exp(-3.9*sum/24.));
}

vec3 inspectionLight(vec3 c,vec3 n,vec3 V,vec3 lightDir,float lit,float d,float ao,vec2 screen,bool glassSurface,vec3 position){
  float up=n.y*.5+.5;
  vec3 bounce=vec3(.31,.206,.143);
  vec3 skylight=vec3(.40,.51,.685);
  vec3 diffuse=mix(bounce,skylight,up*up);
  // Light from the sky reaches the shadows, warmer ground bounce reaches
  // the underside of cornices. The small specular lobe follows the relief.
  vec3 sun=vec3(1.63,1.325,.998);
  if(modernStudio){
    diffuse=mix(vec3(.31,.345,.39),vec3(.48,.545,.63),up);
    sun=vec3(1.11,1.15,1.21);
  }
  float spec=pow(max(0.,dot(n,normalize(lightDir+V))),gloss>.1?48.:24.);
  float rim=pow(1.-clamp(dot(n,V),0.,1.),4.);
  vec3 a=cavity*(c*(diffuse*ao+sun*d*lit*mix(.52,1.,ao)) + sun*spec*gloss*(1.+rim)*lit*d*ao);
  if(glassSurface){
    vec3 reflected=reflect(-V,n);
    float glass=smoothstep(-.28,.58,reflected.y+.09*wearNoise(position.xy*4.));
    vec3 sky=mix(vec3(.09,.083,.061),vec3(.29,.50,.70),glass);
    a=mix(a,sky*ao,.23+.53*rim);
  }
  if(modernStudio) return clamp(a*(1.-.18*dot(screen,screen)),0.,1.);
  a*=1.17-.34*dot(screen,screen);
  // Gentle filmic shoulder in linear space preserves coloured highlights.
  return clamp(a*(1.22*a+.32)/(a*(1.14*a+.57)+.26),0.,1.);
}
`,Ge=`
vec3 streetSurface(vec3 rgb,vec3 paint,int c,vec3 N,vec3 p,float fp,bool crafted,float gain,float direction){
  bool wall=c>=19;
  bool tiled=c==1||c==2||c==3||c==4||c==11;
  bool mineral=c==5||c==6||c==14||c==15||c==19||c==20||c==22||c==23||c==24||c==27||c==29||c==30;
  bool fibre=c==7||c==8||c==9||c==12||c==13||c==21||c==25||c==26;
  if(!(tiled||mineral||fibre||c==10))return rgb;
  float h=length(N.xz);
  vec2 down=h>.02?N.xz/h:vec2(cos(direction),sin(direction));
  // Match coverGrainMarks on the painted pans, including the flat roof axis.
  vec2 q=vec2(dot(p.xz,vec2(down.y,-down.x)),wall?p.y:dot(p.xz,down)/max(N.y,.2));
  float nearWeight=1.-smoothstep(.035,.14,fp);
  float fine=grainKeep(.065,fp);
  float fleck=fine*grainNoise(q*16.+3.7);
  float patchTone=grainNoise(q*1.35+float(c));
  vec2 along=c==21||c==12?vec2(1.7,18.):vec2(14.,1.4);
  float streak=grainNoise(q*along+patchTone*.31)*grainKeep(.085,fp);
  // A crafted timber swatch already carries grain along each plank
  // (or across the wall on log cabins). A second fixed axis makes plaid.
  float streakGain=crafted && (c==21 || c==12) ? .012 : fibre ? .105 : .029;
  vec3 tone=vec3(1.+.037*patchTone+.045*fleck+streakGain*streak);
  float recess=clamp(dot(paint-rgb,vec3(.3,.59,.11))*11.,0.,1.);

  // Resolve the lap shadow inside the 5 cm grain texels. Only these painted
  // families have this spacing. Crafted pans already have their own courses.
  if(!crafted&&gain>0.&&tiled){
    bool rib=c==2||c==3;
    float stepY=c==4?.2:.4;
    float row=q.y/stepY;
    float across=q.x/.2+(rib?0.:.5*mod(floor(row),2.));
    float end=fract(across);
    float y=(fract(row+.5)-.5)*stepY;
    float aa=max(.002,.36*fp);
    float lap=1.-smoothstep(.009-aa,.009+aa,abs(y));
    float cut=1.-smoothstep(.005-aa,.005+aa,.2*min(end,1.-end));
    float strength=grainKeep(.2,fp)*gain;
    float crown=rib?-.105*cos(6.2831853*(end-.125)):0.;
    tone+=strength*(crown-.19*lap-.125*cut+.018+.08*(1.-smoothstep(0.,.014+aa,abs(y+.018))));
    recess=max(recess,strength*max(lap,cut));
  }
  // Broken hairlines along a warped contour in brittle finishes. Widen
  // their filter with the footprint and fade the line before it aliases.
  if(mineral&&fp<.035){
    float fracture=grainNoise(q*vec2(3.2,2.)+.105*fleck+patchTone*.42);
    float width=.022+fp*3.;
    float crack=(1.-smoothstep(.0,width,abs(fracture)))*smoothstep(.22,.62,patchTone);
    float softness=1.-smoothstep(.006,.035,fp);
#ifdef HOUSE_CLOSE_INSPECTION
    crack*=clamp(.24+.63*exposure,.025,.92);
#endif
    tone-=crack*softness*(c==19||c==24||c==14?.34:.22);
  }
  // Splash marks and rising damp die out at a ragged height. Growth favours
  // sheltered, porous joints. Keep dry earth, glazed and metallic finishes clean.
  float damp=wall&&p.y>-1000.?1.-smoothstep(.04,.76,p.y+.21*patchTone+.12*streak+.09*fleck):0.;
  tone-=damp*vec3(.15,.14,.12);
  if(c==1||c==2||c==4||c==5||c==10||c==11||c==21||c==22||c==23||c==27||c==29){
    float shade=1.-smoothstep(-.3,.65,dot(N,vec3(-.70,.62,-.36)));
    float wet=wall?damp:.42+.58*shade;
    float growth=smoothstep(.48,.91,-patchTone+.28*fleck+.22*streak+.35*recess);
    float moss=wet*growth*(.35+.65*max(recess,shade));
    vec3 olive=vec3(.74,.87,.46)*dot(rgb,vec3(.3,.59,.11));
#ifdef HOUSE_CLOSE_INSPECTION
    moss*=clamp(.38+exposure,.04,1.);
#endif
    rgb=mix(rgb,olive,nearWeight*.78*moss);
  }
  return rgb*mix(vec3(1.),tone,nearWeight);
}
// Shared Extra albedo for the world, the settings turntable and the workshop.
// Texture, wear and relief operate on the city's display-space pigments.
vec3 craftedSurface(vec3 paint,float layer,vec3 N,vec3 p,vec3 chart,float cls,float fp){
  vec3 ink=houseSurface(paint,layer,N,p,chart);
  if(fp<.14 && cls>.5 && cls<30.5)
    ink=streetSurface(ink,paint,int(cls+.5),N,p,fp,true,0.,0.);
  return ink;
}
`,W=.05;function ot(e){const o=Math.max(0,Math.min(1,(e-W)/(.6-W)));return o*o*(3-2*o)}const ee=1024,Oe=32;function Fe(e,o=new Float32Array(16)){const[s,i,t]=e,r=Math.hypot(s,i,t)||1,a=Math.hypot(s,i),l=a?-i/a:1,n=a?s/a:0,f=1/Oe;return o.set([l*f,-t*n*f/r,-s/(128*r),0,n*f,t*l*f/r,-i/(128*r),0,0,(s*n-i*l)*f/r,-t/(128*r),0,0,0,0,1]),o}class at{constructor(o,s=!1){this.gl=o,this.camera=s}width=0;height=0;depth;target;charge;unavailable=!1;matrix=new Float32Array(16);render(o,s,i){if(this.unavailable||!this.camera&&s[2]<=.05)return!1;const t=this.gl,r=Math.min(1,1536/Math.max(o.width,o.height)),a=this.camera?Math.max(1,Math.round(o.width*r)):ee,l=this.camera?Math.max(1,Math.round(o.height*r)):ee;(this.width!==a||this.height!==l)&&(this.dispose(),this.width=a,this.height=l),t.activeTexture(this.camera?t.TEXTURE5:t.TEXTURE4);try{if(this.depth)t.bindFramebuffer(t.FRAMEBUFFER,this.target);else{if(this.depth=t.createTexture()??void 0,this.target=t.createFramebuffer()??void 0,!this.depth||!this.target)return this.disable();t.bindTexture(t.TEXTURE_2D,this.depth),t.texStorage2D(t.TEXTURE_2D,1,this.camera?t.DEPTH_COMPONENT24:t.DEPTH_COMPONENT16,a,l);for(const n of[t.TEXTURE_MIN_FILTER,t.TEXTURE_MAG_FILTER])t.texParameteri(t.TEXTURE_2D,n,t.NEAREST);if(t.bindFramebuffer(t.FRAMEBUFFER,this.target),t.framebufferTexture2D(t.FRAMEBUFFER,t.DEPTH_ATTACHMENT,t.TEXTURE_2D,this.depth,0),t.drawBuffers([t.NONE]),t.readBuffer(t.NONE),t.checkFramebufferStatus(t.FRAMEBUFFER)!==t.FRAMEBUFFER_COMPLETE)return this.disable();this.charge=$(t).ledger.charge({owner:this.camera?"houses:ao":"houses:sun",priority:"required",format:this.camera?"DEPTH_COMPONENT24":"DEPTH_COMPONENT16",width:a,height:l})}t.bindTexture(t.TEXTURE_2D,null),t.viewport(0,0,a,l),t.clear(t.DEPTH_BUFFER_BIT),this.camera||t.polygonOffset(1.2,2),i(this.camera?o.camera.targetViewProjection:Fe(s,this.matrix))}finally{t.polygonOffset(-1,-2),t.bindFramebuffer(t.FRAMEBUFFER,o.target),t.viewport(0,0,o.width,o.height),t.bindTexture(t.TEXTURE_2D,this.depth??null),t.activeTexture(t.TEXTURE0)}return!0}disable(){return this.unavailable=!0,this.dispose(),!1}dispose(){this.charge?.release(),this.target&&this.gl.deleteFramebuffer(this.target),this.depth&&this.gl.deleteTexture(this.depth),this.target=this.depth=this.charge=void 0}}const qe=`
float baseOcclusion(vec3 normal,vec3 p){
  if(abs(normalize(normal).y)>.5||p.y<-1000.)return 1.;
  return mix(.72,1.,smoothstep(0.,2.4,p.y));
}
uniform int uNight;
${ae}
${ne}
// Night: moonlight on every face; the mesh's own lit windows and doors (LIT_CLASS faces, p on the facade in metres)
// glow until they are no longer resolved (from .6 to 1.8 m per pixel). glow (0 to 1) is the light that falls on a wall
// around its lit door or window (wallGlow), over the wall's own colour.
vec3 buildingNight(vec3 color,vec3 p,bool lit,float glow){
  if(uNight==0)return color;
  vec3 moon=moonlight(color);
  if(uNight==2)return moon;
  float far=smoothstep(.6,1.8,length(fwidth(p)));
  if(lit)return mix(moon,vec3(1.,.66,.28),.95-.6*far);
  return moon+vec3(1.,.58,.24)*glow*(.7*color+.08);
}
// Underdark: no sky. The town's own lanterns light it (warm, dimmed by the darkness), its lit openings glow, and
// far buildings dissolve into the cave's darkness like the ground. uCave: on, light, fog start and end (m); uCaveEye: x, z, height.
uniform vec4 uCave; uniform vec3 uCaveEye;
vec3 buildingCave(vec3 color,vec3 p,bool lit,vec3 N){
  if(uCave.x<.5)return color;
  // No sky: roofs (faces turned up) get only the lanterns' side light, darker than the walls.
  color*=vec3(1.,.84,.66)*uCave.y*mix(1.,.5,smoothstep(.45,.8,normalize(N).y));
  if(lit&&uCave.x<1.5)color=mix(color,vec3(1.,.64,.28),.9*(1.-smoothstep(.45,1.2,length(fwidth(p)))));
  vec2 d=p.xz-uCaveEye.xy;
  return mix(color,vec3(.005,.005,.007),smoothstep(uCave.z,uCave.w,sqrt(dot(d,d)+uCaveEye.z*uCaveEye.z)));
}
`,He=`
${Le}
float grainNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(grainHash(i),grainHash(i+vec2(1.,0.)),f.x),mix(grainHash(i+vec2(0.,1.)),grainHash(i+vec2(1.,1.)),f.x),f.y)*2.-1.;
}
float grainKeep(float wavelength,float fp){return 1.-smoothstep(.12,.3,fp/wavelength);}
// Dark band over the last share w of a cell, minus its mean.
float grainJoint(float f,float w){return smoothstep(1.-w,.98,f)-(.01+.5*w);}
vec3 materialGrain(vec3 color,float cls,vec3 N,vec3 p,float fp){
  // Past a metre per pixel no unit is resolved: far buildings pay nothing.
  if(cls<.5||fp>1.)return color;
  // Face coordinates in metres: x along the ridge or the wall; y down the slope of a pitched or flat face, up a
  // vertical one (walls, gables, the foot of a dome).
  float h=length(N.xz);
  vec2 d=vec2(1.,0.);
  if(h>.02)d=N.xz/h;
  vec2 q=vec2(dot(p.xz,vec2(-d.y,d.x)),p.y);
  if(N.y>.3)q.y=dot(p.xz,d)/N.y;
  // cw: one unit along and across the courses (m), then the width of the course and column joints as a share of it;
  // k: course joint, column joint, unit tone, soft term; run: scale (m) of the soft term along x and y; bond: shift of
  // every other course (broken bond), none where ribs, canes, seams or posts run through.
  int c=int(cls+.5);
  // A framed house stands on a plastered ground floor: its posts and braces begin at the storey above.
  if(c==20&&q.y<2.8)c=19;
  vec4 cw=vec4(.2,.4,.2,.12),k=vec4(.035,.012,.035,0.);vec2 run=vec2(1.);float bond=.5;                          // plain clay tiles: courses
  if(c==2){bond=0.;cw=vec4(.2,.4,.15,.35);k=vec4(.012,.035,.035,0.);}                                       // half-round tiles: ribs
  else if(c==3){bond=0.;cw=vec4(.2,.4,.12,.35);k=vec4(.006,.04,.012,0.);}                                   // glazed tiles: even ribs
  else if(c==4){cw=vec4(.25,.22,.15,.1);k=vec4(.03,.012,.02,0.);}                                   // slates
  else if(c==5){cw=vec4(.55,.4,.15,.1);k=vec4(.04,.03,.04,0.);}                                     // stone slabs, dressed courses
  else if(c==6){cw=vec4(.7,.7,.07,.07);k=vec4(.035,.035,.03,0.);}                                   // paved terrace
  else if(c==7){cw=vec4(.08,1.5,.12,.3);k=vec4(.02,0.,.03,.03);run=vec2(.12,1.2);}                  // straw thatch: strands, ledges
  else if(c==8){cw=vec4(.05,2.,.1,.3);k=vec4(.006,0.,.02,.015);run=vec2(.08,1.6);}                  // reed: fine, smooth
  else if(c==9){cw=vec4(.35,.8,.3,.2);k=vec4(.05,.012,.03,.02);run=vec2(.1,.5);}                    // palm fronds: shaggy rows
  else if(c==10){cw=vec4(.4,.4,.1,.1);k=vec4(0.,0.,0.,.05);run=vec2(.3);}                           // turf: clumps
  else if(c==11){cw=vec4(.14,.3,.2,.12);k=vec4(.035,.012,.04,0.);}                                  // shingles
  else if(c==12){cw=vec4(1.4,.8,.08,.06);k=vec4(.035,.03,.03,.012);run=vec2(.5,.07);}               // bark sheets
  else if(c==13){bond=0.;cw=vec4(.1,2.2,.05,.35);k=vec4(.012,.04,.02,0.);}                                  // split bamboo canes
  else if(c==14){cw=vec4(.9,.9,.1,.1);k=vec4(0.,0.,0.,.045);run=vec2(.5);}                          // earthen terrace: stains
  else if(c==15){cw=vec4(.9,.9,.1,.1);k=vec4(0.,0.,0.,.02);run=vec2(.6);}                           // lime, plaster domes
  else if(c==16){bond=0.;cw=vec4(.6,2.4,.03,.08);k=vec4(.02,.05,.012,0.);}                                  // lead, copper: seams, laps
  else if(c==17){bond=0.;cw=vec4(1.5,.8,.08,.05);k=vec4(.03,.025,0.,.012);run=vec2(.4);}                    // felt: strips, girth ropes
  else if(c==18){cw=vec4(1.4,1.3,.05,.05);k=vec4(.03,.03,.03,0.);}                                  // stitched hides
  else if(c==19){cw=vec4(.9,.9,.1,.1);k=vec4(0.,0.,0.,.025);run=vec2(.3,2.2);}                      // plaster wall: rain streaks
  else if(c==20){bond=0.;cw=vec4(1.2,2.8,.06,.11);k=vec4(.05,.05,0.,.012);run=vec2(.3,2.2);}                // timber frame: posts, rails
  else if(c==21){cw=vec4(2.4,.25,.18,.04);k=vec4(.035,.012,.03,.01);run=vec2(1.2,.06);}             // boards, logs
  else if(c==22){cw=vec4(.22,.075,.2,.1);k=vec4(.025,.01,.035,0.);}                                 // brick
  else if(c==23){cw=vec4(.5,.3,.15,.1);k=vec4(.04,.02,.04,0.);}                                     // stone courses
  else if(c==24){cw=vec4(.4,.14,.2,.1);k=vec4(.015,0.,.012,.03);run=vec2(.35,2.2);}                 // adobe, rammed earth: eroded
  else if(c==25){cw=vec4(.5,.9,.1,.1);k=vec4(0.,.012,.02,.03);run=vec2(.4);}                        // wattle and daub
  else if(c==26){bond=0.;cw=vec4(.1,2.2,.05,.35);k=vec4(.012,.04,.02,0.);}                                  // bamboo wall: upright canes
  else if(c==27){cw=vec4(.4,.3,.15,.1);k=vec4(.015,.01,.03,.02);run=vec2(.5);}                      // coral rag under lime
  else if(c==29){cw=vec4(.9,.45,.06,.05);k=vec4(.03,.02,.025,0.);}                                   // ashlar: large dressed courses
  else if(c==30){bond=0.;cw=vec4(1.2,2.6,.03,.03);k=vec4(.012,.012,.01,.03);run=vec2(.5,2.2);}       // concrete: formwork panels, stains
  else if(c==31){bond=0.;cw=vec4(1.5,3.2,.05,.06);k=vec4(.05,.05,.012,0.);}                          // glass: mullion grid
  // Weathering once the units are no longer resolved: w.x its strength, w.yz its stretch along and down the face.
  vec3 w=vec3(.035,1.,1.);                                                                               // fired clay, stone, earth, hides: speckle
  if(c==3||c==16||c==17)w=vec3(.014,1.,2.5);                                                             // glazed tiles, metal, felt: even
  else if(c==4||c==15||c==19||c==22)w=vec3(.02,1.,1.);                                                   // slate, lime, plaster, brick: little
  else if(c==7||c==9||c==11||c==24)w=vec3(.035,.4,2.5);                                                  // straw, fronds, shingles, eroded earth: streaks down
  else if(c==8||c==13||c==26)w=vec3(.02,.3,3.);                                                          // reed, canes: fine streaks down
  else if(c==10)w=vec3(.05,1.,1.);                                                                       // turf: clumps
  else if(c==12||c==21)w=vec3(.03,2.5,.4);                                                               // bark sheets, boards, logs: along
  else if(c==29)w=vec3(.02,1.,1.);                                                                       // ashlar: little
  else if(c==31)w=vec3(.008,1.,1.);                                                                      // glass: smooth
  // Course drift is continuous over a whole face. Keep the bed, ends and
  // individual stone tints on this one grid, including at the broken bond.
  bool masonry=c==22||c==23||c==27||c==29;
  float close=1.-smoothstep(.025,.105,fp);
  if(masonry&&close>0.){
    float rough=c==23||c==27?1.:.16;
    q+=close*rough*vec2(.054*grainNoise(q*vec2(1.7,3.8)),.016*grainNoise(q*2.7+11.));
  }
  float row=floor(q.y/cw.y);
  vec2 u=vec2(q.x/cw.x+bond*mod(row,2.),q.y/cw.y),f=fract(u);
  float keepRow=grainKeep(cw.y,fp),keepColumn=grainKeep(cw.x,fp),keepUnit=min(keepRow,keepColumn);
  float g=-k.x*grainJoint(f.y,cw.z)*keepRow-k.y*grainJoint(f.x,cw.w)*keepColumn;
  // Each noise takes four sine hashes. Skip only terms with zero weight after filtering.
  if(k.z*keepUnit>0.)g+=k.z*(grainHash(floor(u)+cls*17.)*2.-1.)*keepUnit;
  float keepSoft=grainKeep(min(run.x,run.y),fp);
  if(k.w*keepSoft>0.)g+=k.w*grainNoise(q/run+cls)*keepSoft;
  // Two octaves around six pixels, cross-faded: the tone of groups of units, as fine as the pixel at every distance.
  float weather=w.x*(1.-keepUnit)*(1.-smoothstep(.5,1.,fp));
  if(weather>0.){
    float level=log2(max(fp,.002)*6.),lo=floor(level);vec2 s=q/w.yz;
    g+=weather*mix(grainNoise(s*exp2(-lo)+cls*3.7),grainNoise(s*exp2(-lo-1.)+cls*9.1),level-lo);
  }
  // From the street, the joints of masonry and boards are plain to see, and the posts, rails and braces of a frame are dark.
  if((c>20&&c<24)||c==29)g*=1.+.9*(1.-smoothstep(.03,.15,fp));
  if(masonry&&close>0.&&keepUnit>0.){
    // Recessed mortar with an irregular arris. A cut at the top of a stone
    // exposes a sunward bevel, the underside remains in ambient shade.
    bool rough=c==23||c==27;
    float keepChip=grainKeep(.065,fp),chip=0.;
    if(keepChip>0.)chip=max(0.,grainNoise(q*19.)-.24)*keepChip;
    float radius=(c==22?.005:rough?.012:.007)+chip*(rough?.024:.008);
    vec2 edge=min(f,1.-f)*cw.xy;
    float dist=min(edge.x,edge.y),aa=max(.002,.38*fp);
    float joint=1.-smoothstep(radius-aa,radius+aa,dist);
    float lip=1.-smoothstep(0.,(rough?.017:.008)+aa,abs(dist-radius));
    vec3 sun=roofSunDirection();
    float side=edge.x<edge.y?dot(sun.xz,vec2(-d.y,d.x))*sign(f.x-.5):sun.y*sign(f.y-.5);
    float strength=close*keepUnit;
    g+=strength*(.12*side*lip-.22*joint+.013);
    // A trace of lime desaturates the joint between fired bricks.
    if(c==22)color=mix(color,vec3(dot(color,vec3(.3,.59,.11))),.52*strength*joint);
  }
  if(c==20&&fp<.5){
    // Braces come in mirrored pairs of bays, alike along a storey: one drawn at random in each bay read as a scribble.
    float brace=grainHash(vec2(floor(u.x*.125),row)+3.3),mirrored=mod(u.x,2.)<1.?f.x:1.-f.x;
    float slant=brace<.25?abs(mirrored-f.y):brace<.5?abs(1.-mirrored-f.y):1.;
    vec3 far=abs(vec3(f.x<.5?f.x:1.-f.x,f.y<.5?f.y:1.-f.y,slant))*vec3(cw.xy,.85*cw.x);
    vec3 beam=1.-smoothstep(vec3(.07)-.5*fp,vec3(.07)+.5*fp,far);
    color=mix(color,color*vec3(.47,.4,.34),.85*max(beam.x,max(beam.y,beam.z))*(1.-smoothstep(.12,.45,fp)));
  }
  return color*(1.+g);
}
`,Be=`
// The two tones of a drawn style (cityPalette.ts joineryTones) and the share of them.
uniform vec4 uJoineryInk; uniform vec3 uJoineryPaper;
float openingSpan(float x,float lo,float hi,float w){return smoothstep(lo-w,lo+w,x)*(1.-smoothstep(hi-w,hi+w,x));}
vec4 openingFront(vec3 paint,vec2 q,float style){
  vec2 w=max(.6*fwidth(q),vec2(.002));
  float bars=mod(floor(style*.5),4.),tone=mod(floor(style*.125),4.);
  vec3 dressed=tone<.5?vec3(.80,.75,.65):tone<1.5?vec3(.40,.31,.23):tone<2.5?vec3(.66,.61,.53):vec3(.55,.43,.31);
  if(mod(style,2.)>.5){
    // A leaf of planks with its two ledges, inside the frame.
    float at=q.x*5.,seam=openingSpan(abs(fract(at)-.5),-1.,.44,2.*w.x);
    vec3 leaf=paint*mix(1.,mix(.62,1.,seam),1.-smoothstep(.05,.2,w.x))*(.93+.14*grainHash(vec2(floor(at),style)));
    if(bars<2.)leaf*=1.-.22*max(openingSpan(q.y,.2,.27,w.y),openingSpan(q.y,.68,.75,w.y));
    return vec4(mix(dressed,leaf,openingSpan(q.x,.09,.91,w.x)*openingSpan(q.y,-1.,.945,w.y)),1.);
  }
  bool leaves=style>31.5;
  vec3 frame=leaves?dressed:paint;
  // Deep glass: the sky towards its head, the shade of the lintel over it.
  vec3 glass=mix(vec3(.15,.175,.19),vec3(.36,.42,.46),q.y*q.y)*mix(1.,.6,smoothstep(.78,.93,q.y));
  float cross_=bars<1.5?openingSpan(q.x,.475,.525,w.x):bars<2.5?max(openingSpan(q.x,.33,.37,w.x),openingSpan(q.x,.63,.67,w.x)):0.;
  float rail=bars<.5?openingSpan(q.y,.6,.64,w.y):bars>1.5?max(openingSpan(q.y,.35,.385,w.y),openingSpan(q.y,.645,.68,w.y)):0.;
  float pane=openingSpan(q.x,.1,.9,w.x)*openingSpan(q.y,.085,.925,w.y)*(1.-max(cross_,rail));
  vec3 rgb=mix(frame,glass,pane);
  if(leaves){
    float side=max(1.-smoothstep(-w.x,w.x,q.x),smoothstep(1.-w.x,1.+w.x,q.x));
    float slat=mix(1.,mix(.8,1.06,openingSpan(fract(q.y*9.),.2,1.,9.*w.y)),1.-smoothstep(.02,.06,w.y));
    vec3 leaf=paint*slat*mix(.7,1.,openingSpan(q.y,.03,.97,w.y));
    rgb=mix(rgb,leaf,side);pane*=1.-side;
  }
  return vec4(rgb,pane);
}
`,it=`
  extra=vec3(0.);
  if(houseLayer<.5){extra=floor(base*.5);base-=2.*extra;}`,We=`
// Light of the lit opening of a wall: a pool around it, widened with the pixel so a far one does not sparkle.
float wallGlow(vec3 extra,vec3 N,vec3 p,float height,float fp){
  if(extra.x<15.5||uNight!=1)return 0.;
  float h=length(N.xz);
  if(h<.1)return 0.;
  float along=mod(dot(p.xz,vec2(-N.z,N.x)/h)-.5*extra.y+15.75,32.)-16.;
  float rise=height-.5*extra.z,reach=1.5+min(fp,2.5);
  return (extra.x-16.)/15.*1.6*exp(-(along*along+rise*rise)/(reach*reach));
}
// Storeys of a modern town. A wall of level 11 or 12 is a house's, lit from afar; from 13 up it is a tall building's, whose
// windows are drawn here at any distance (the mesh leaves them out): bays and window shape are one draw per building (extra.y).
vec2 storeyBays(vec3 extra,float cls){return cls>30.5?vec2(1.7,3.2):vec2(2.5+.45*mod(floor(extra.y*.25),4.),3.2);}
vec2 storeyPane(vec3 extra,float cls,float height){
  if(cls>30.5)return vec2(.46,.44);
  if(height<3.2)return vec2(.42,.36);
  float shape=mod(extra.y,4.);
  return shape<1.?vec2(.51,.24):shape<2.?vec2(.2,.32):vec2(.3,.28);
}
vec2 storeyRoom(vec3 extra,float cls,vec3 N,vec3 p,float height){return vec2(dot(p.xz,vec2(-N.z,N.x)/length(N.xz)),height)/storeyBays(extra,cls);}
// 1 in a pane, its mean once the panes are under the pixel (z: how much they are resolved).
vec2 storeyShare(vec3 extra,float cls,vec2 room,float height,float fp){
  vec2 half_=storeyPane(extra,cls,height),soft_=max(vec2(.02),.6*fp/storeyBays(extra,cls)),f=abs(fract(room)-.5);
  vec2 inside=1.-smoothstep(half_-soft_*.5,half_+soft_*.5,f);
  float fine=1.-smoothstep(.9,2.4,fp);
  return vec2(mix(min(1.,4.*half_.x*half_.y),inside.x*inside.y,fine),fine);
}
vec3 storeyWindows(vec3 rgb,vec3 extra,float cls,vec3 N,vec3 p,float height,float fp){
  if(extra.x<28.5||length(N.xz)<.3)return rgb;
  vec2 room=storeyRoom(extra,cls,N,p,height),share=storeyShare(extra,cls,room,height,fp);
  float sky=mix(.45,grainHash(floor(room)+3.5),share.y);
  return mix(rgb,mix(vec3(.2,.26,.32),vec3(.5,.6,.67),.65*sky*sky),share.x*(cls>30.5?.55:.82));
}
// The same rooms at night: few are lit, more in some buildings and on some storeys. They fade before they are too small to
// be told apart, and leave an even glow without any grain: one strength and one tone for each side of a building, brighter
// at the street, so its volume reads from afar.
vec3 cityWindows(vec3 extra,float cls,vec3 N,vec3 p,float height,float fp){
  if(extra.x<26.5||uNight!=1||length(N.xz)<.3)return vec3(0.);
  float shown=extra.x>28.5?1.:smoothstep(.3,1.,fp);
  if(shown<=0.)return vec3(0.);
  vec2 room=storeyRoom(extra,cls,N,p,height),pane=storeyPane(extra,cls,10.);
  float people=grainHash(floor(extra.yx)+7.3),busy=mix(.07,.36,people*people),near=1.-smoothstep(.9,2.4,fp);
  vec3 warm=vec3(1.,.74,.42),cool=vec3(.78,.9,1.),light=mix(warm,cool,.25*step(.66,fract(people*17.)));
  light*=busy*min(1.,4.*pane.x*pane.y)*mix(1.3,3.4,smoothstep(4.,14.,fp))*mix(1.9,.45,smoothstep(0.,45.,height));
  if(near>0.){
    float draw=grainHash(floor(room)+.5),storey=.3+1.4*grainHash(vec2(floor(room.y),floor(extra.y))+1.7);
    vec3 lit=storeyShare(extra,cls,room,height,fp).x*step(1.-busy*storey,draw)*(.6+.4*fract(draw*31.))*mix(warm,cool,step(.62,fract(draw*7.13)));
    light=mix(light,lit,near);
  }
  return shown*(.72+.28*dot(normalize(N.xz),vec2(.8,.6)))*(.7+.06*(extra.x-26.))*light;
}
// Moonlit snow of a roof: lighter than the ground's, its facets apart by the light of the relief (north-west), a flat
// roof at 1.
float moonFacet(vec3 N){return 1.22*(.5+.8*max(dot(N,roofSunDirection()),0.));}
// The town palette's snow grade (cityBuildingPalette.ts roofSnowGrade): painted towns take their ground's softened snow.
// Unset (0) in a pass that knows no palette: Satellite's snow.
uniform vec3 uSnowGrade;
// rgb: the snow's own colour (shaded faces take the blue of the sky); a: its cover.
vec4 roofSnow(float extra,vec3 N,vec3 p,float fp){
  float drift=0.;
  if(fp<1.6)drift=.75*grainKeep(5.2,fp)*grainNoise(p.xz/5.2);
  if(fp<.72)drift+=.4*grainKeep(2.4,fp)*grainNoise(p.xz/2.4+17.3);
  float shade=clamp(uRoofSun.w>0.?(1.-buildingLight(N))*1.8:(N.x+N.z)*.72,0.,1.);
  vec3 grade=any(greaterThan(uSnowGrade,vec3(0.)))?uSnowGrade:vec3(1.);
  return vec4((vec3(.955,.965,.97)-shade*vec3(.18,.14,.09))*grade*(uNight==0?1.:moonFacet(N))*(1.+.12*drift),mix(.48*smoothstep(0.,.6,extra/15.),1.,smoothstep(.3,.66,extra/15.+.64*drift)));
}
`,je=`
float roofInk(vec3 edge, vec3 gx, vec3 gy, float dpr, vec3 widthPx, float alpha, vec2 fade){
  vec3 ex=dFdx(edge),ey=dFdy(edge);
  vec3 edgePixel=sqrt(ex*ex+ey*ey);
  vec3 reach=widthPx*dpr;
  if(all(greaterThanEqual(edge,edgePixel*(reach+.5))))return 0.;
  vec3 d=edge/max(edgePixel,vec3(1.e-6));
  float mpp=sqrt(max(dot(gx.xz,gx.xz),dot(gy.xz,gy.xz)))*dpr;
  vec3 ink=1.-smoothstep(max(vec3(0.),reach-.5),reach+.5,d);
  return max(ink.x,max(ink.y,ink.z))*alpha*(1.-smoothstep(fade.x,fade.y,mpp));
}
`,st=`#version 300 es
precision highp float;
precision highp int;
// Block-local x, height above the seat (m), block-local y; the normal in the 3D view's frame (x, up, y south) with the
// codes no look changes on its length (32: lit window, 33 and 34: side and top of a lot boundary strip, the side it lies
// on instead; 1024 x the crafted drawing layer); the colour slot (buildingsMesh.ts header); the terrain height under the
// building, metres as drawn at full relief.
layout(location=0) in vec4 vertex;
layout(location=1) in vec4 normalOrEnds;
layout(location=2) in vec4 paintOrHeights;
layout(location=4) in vec4 seatOrUv;
layout(location=5) in vec4 panel;
// The look table of the style on screen (buildingsLookTable.ts): per slot the colour, then snow + 16 x face code.
uniform highp sampler2D uLook;
// The selected building (buildingsLayer.ts highlight) and those hidden while they are shown open (conceal): their slots
// marked in a mask laid out as the look table, read only while there is one.
uniform highp sampler2D uSelection;
uniform bool uSelected;
uniform mat4 uProjection;
// Block origin relative to the target (x, y) and minus the target's height.
uniform vec4 uBlock; // w: local ground luma, or -1 without a sample
uniform vec3 uHouseInset; // world target x/y and whether the look table carries the inset
uniform vec4 uRoofSun;
uniform vec2 uPlanRoof; // plan strength and street-scale material simplification
flat out float planGrainFade;
uniform float uRise,uStand,uSeatScale;
uniform bool uTop;
uniform float uRoofInkDpr;
uniform vec3 uHouseShadow; // map x/y displacement and opacity
uniform bool uAuthoredRoofs;
// Lot boundary strips: CSS pixels per metre at a depth of one metre, pixels per metre between which they rise from the ground.
uniform vec3 uYard;
// Eye relative to the target.
uniform vec3 uEye;
out vec3 n; out vec3 base; out vec3 facadePosition; out vec3 grainPosition; flat out float materialClass; flat out float townGain; out float vDistance;
flat out float flatCoverDirection;
flat out float finishProfile; flat out float houseLayer; flat out vec3 extra;
out vec3 houseUv;
out vec3 roofEdge;
flat out int roofSeams;
out vec3 toCamera;
void main(){
  vec3 position=vertex.xyz,normal=normalOrEnds.xyz,albedo=paintOrHeights.xyz;
  float seat=seatOrUv.x;
  // Ordinary positions have the implicit w=1. The shared facade strip has w=0 and
  // selects exact endpoints, elevations and paint channels from the instance.
  if(vertex.w==0.){
    vec2 corner=panel.z>0.?vertex.yx:vertex.xy;
    bool end=corner.x>0.,high=corner.y>0.;
    position.xz=end?normalOrEnds.zw:normalOrEnds.xy;
    position.y=high?paintOrHeights.y:paintOrHeights.x;
    normal=vec3(paintOrHeights.z,0.,paintOrHeights.w);
    albedo=vec3(end?seatOrUv.z:seatOrUv.x,high?seatOrUv.w:seatOrUv.y,panel.y);
    seat=panel.x;
  }
  seat*=uSeatScale;
  n=normalize(normal);
  float code=floor((length(normal)-1.)*32.+.5);
  houseLayer=floor(code/1024.);code-=houseLayer*1024.;
  finishProfile=floor(max(0.,houseLayer-1.)/512.);
  houseLayer-=finishProfile*512.;
  bool swatch=houseLayer>.5;
  houseUv=vec3(albedo.xy,albedo.z<0.?albedo.y:100.);
  // The face's paint in the look on screen: a crafted face holds its slot on z (negative under the eaves), any other on x.
  vec3 a=abs(albedo);
  float packedSlot=swatch?(albedo.z<0.?-albedo.z-1.:albedo.z):a.x;
  int slot=int(packedSlot);
  ivec2 address=ivec2(slot&1023,slot>>10);
  vec4 ink=texelFetch(uLook,address,0);
  if(ink.a<0.){gl_Position=vec4(2.,2.,2.,1.);return;}
  // 16384 over the code: the look leaves this face's edges bare (buildingsMesh.ts BARE_EDGES).
  bool bare=ink.a>=16384.;
  if(bare)ink.a-=16384.;
  // Inspect the sign bits directly so zero channels can carry a negative zero. Crafted faces use the slot fraction.
  int inkSides=int(fract(packedSlot)*8.);
  roofEdge=uRoofInkDpr<=0.||bare?vec3(1.):swatch?vec3(equal(ivec3(inkSides)&ivec3(1,2,4),ivec3(0))):vec3(greaterThanEqual(floatBitsToInt(albedo),ivec3(0)));
  flatCoverDirection=swatch?0.:a.z;
  base=ink.rgb;
  // The selection's red (selectionOverlay.ts) over the faces of the selected building.
  if(uSelected){
    float mark=texelFetch(uSelection,ivec2(slot&1023,slot>>10),0).r;
    if(mark>.75)base=mix(base,vec3(.9,.17,.21),.55);
    else if(mark>.25){gl_Position=vec4(2.,2.,2.,1.);return;}
  }
  // The table's code (buildingsMesh.ts faceCode: the material class, plus 64 x the grain gain in sixteenths of a face the
  // town look painted) unless the face has its own. Block-local metres keep the grain's hashes exact.
  float lookCode=floor(ink.a/16.);
  // Lot masonry, boards and wattle carry a grain class directly. House
  // classes come from the look table below.
  // Explicit class 17 on a yard face denotes foliage. Decode before
  // fetching roof classes from the look table, which also uses 17.
  bool hedge=!swatch&&code==17.;
  if(hedge)code=0.;
  bool lotGrain=!swatch&&code>20.5&&code<25.5;
  if(code<.5)code=lookCode;
  // extra: the snow (1 to 15) of the table, or the night light of a wall (16 to 31) with the place of its lit opening.
  float glow=mod(a.y,32.);
  extra=!swatch&&glow>15.5?vec3(glow,floor(a.y/32.),a.z):vec3(ink.a-16.*lookCode,0.,0.);
  if(swatch&&extra.x>.5)houseLayer=0.;
  // A plain opening: its style and its place on the rectangle (buildingsMesh.ts, opening), in the looks that draw it.
  bool opening=!swatch&&glow<15.5&&a.z>63.5;
  if(opening){
    float style=a.z-64.,leaf=style>31.5?${le.toFixed(3)}:0.;
    extra=vec3(0.,0.,lookCode>.5?a.z:0.);
    houseUv=vec3(fract(a.x)>.25?1.+leaf:-leaf,a.y-1.,100.);
    flatCoverDirection=0.;
    if(code<31.5)code=0.;
  }
  float painted=floor(code/64.);
  materialClass=code-64.*painted;townGain=painted/15.;
  bool roof=materialClass>=35.;
  // Negative seam codes use the plain outline. -2 identifies a textured
  // roof so that plan lighting never changes wall finishes or the grove.
  roofSeams=roof?(swatch?-2:(int(a.y)&7)):-1;
  if(roof)materialClass-=35.;
  if(roof&&uAuthoredRoofs)townGain=max(townGain,.001);
  vec3 place=position;
  if(uHouseInset.z>0.){
    vec3 inset=texelFetch(uLook,address+ivec2(1024,0),0).xyz;
    place.xz+=(inset.xy-(uHouseInset.xy+uBlock.xy+place.xz))*inset.z;
  }
  if(uHouseShadow.z>0.){
    vec2 p=uBlock.xy+place.xz+uHouseShadow.xy*clamp(.83+.024*place.y,.83,1.14);
    gl_Position=roof&&n.y>.05?uProjection*vec4(p,(seat+.18)*uRise+uBlock.z,1.):vec4(2.,2.,2.,1.);
    if(uTop&&roof&&n.y>.05)gl_Position.z=clamp(-seat*.00001,-.95,.95);
    return;
  }
  planGrainFade=hedge?-2.:lotGrain?-1.:0.;
  if(roof&&n.y>.05&&uPlanRoof.x>0.){
    // A gently sloped luma adjustment keeps the order of light and dark pans.
    float luma=dot(base,vec3(.30,.59,.11));
    float nearGround=uBlock.w<0.?0.:1.-smoothstep(0.,.24,abs(luma-uBlock.w));
    // Favour a dark mass on a pale ground at equal luma, a pale one on dark ground.
    float split=mix(-.035,.035,smoothstep(.23,.43,uBlock.w));
    float shift=mix(-.09,.09,smoothstep(split-.035,split+.035,luma-uBlock.w))*nearGround;
    float pan=uRoofSun.w>0.?(uRoofSun.w-1.)*dot(n.xz,uRoofSun.xz):dot(n.xz,vec2(-.89,-.46));
    base=clamp(base*(1.+.23*uPlanRoof.x*pan)+uPlanRoof.x*shift,0.,1.);
    planGrainFade=.55*uPlanRoof.x*uPlanRoof.y;
  }
  if(materialClass>32.5){
    // Let distant parcel lines fall below a pixel, then sink before the block is left out.
    float pixels=uYard.x/max((uProjection*vec4(uBlock.xy+place.xz,seat*uRise+place.y*uStand+uBlock.z,1.)).w,1.);
    float stand=smoothstep(uYard.y,uYard.z,pixels);
    place.xz+=n.xz*(stand*clamp(.22/pixels-.1,0.,.42));
    place.y*=stand;
    n=materialClass>33.5?vec3(0.,1.,0.):n;
    materialClass=0.;
  }
  grainPosition=place;facadePosition=place;
  vec3 world=vec3(uBlock.xy+place.xz,seat*uRise+place.y*uStand+uBlock.z);
  vDistance=length(world-uEye);
  toCamera=(uEye-world).xzy;
  gl_Position=uProjection*vec4(world,1.);
  // Orthographic plan pixels ignore height; the depth buffer still chooses the uppermost roof.
  if(uTop) gl_Position.z=clamp(-(seat+place.y)*.00001,-.95,.95);
  // Lying flat among standing trees (treesLayer.ts LEAST_STAND), a gate's roof, its vault and the wall walk would share one depth: it is read as if they stood a little.
  else if(uStand<${W}){
    vec4 lifted=uProjection*vec4(world.xy,world.z+place.y*(${W}-uStand),1.);
    gl_Position.z=lifted.z/lifted.w*gl_Position.w;
  }
}`,$e=`
float daylightGain(){
  return uRoofSun.w>0. ? clamp(uRoofSun.w-1.,0.,1.) : 1.;
}
vec3 nearDaylight(vec3 face,vec3 detail,float incidence,float fp){
  float gain=daylightGain();
  // Subtle cool sky on raised faces, warm reflected ground light below.
  float up=clamp(.5+.5*detail.y,0.,1.);
  vec3 fill=mix(vec3(1.055,.99,.915),vec3(.975,1.005,1.05),up);
  float occlusion=0.;
  float shade=0.;
  // The mesh tags wall charts beneath actual eaves. Ignore gables, bare
  // parapets, roofs and untagged faces. Use a nominal 30 cm projection.
  float depth=houseUv.z;
  if(depth>=0. && depth<1.6 && abs(face.y)<.5){
    occlusion=.115*(1.-smoothstep(.0,.54,depth));
    float reach=min(1.32,.30*max(light.y,0.)/max(.18,incidence));
    float width=.055+1.6*fp;
    shade=.27*smoothstep(.02,.38,incidence)*smoothstep(.0,.15,light.y)
              *(1.-smoothstep(reach-width,reach+width,depth));
  }
  return mix(vec3(1.),fill*(1.-occlusion-shade),gain);
}
float openingShade(vec2 q,vec3 face,float fp,float weight){
  // Panels outside the jambs are shutters. Only shade the recess.
  if(q.x<=.0 || q.x>=1.)return 1.;
  vec3 sun=roofSunDirection();
  float side=dot(sun,vec3(-face.z,0.,face.x));
  float jamb=side>0.?1.-q.x:q.x;
  float edge=min(1.-q.y,min(q.x,1.-q.x));
  float width=.025+fp;
  float ao=1.-smoothstep(.0,.135+width,edge);
  float shadow=1.-smoothstep(-width,width,min(jamb-.12*abs(side),1.-q.y-.14*max(sun.y,0.)));
  return 1.-weight*daylightGain()*(.13*ao+.18*shadow*smoothstep(.02,.42,dot(face,sun)));
}
`,oe=e=>`#version 300 es
precision highp float;
precision highp int;
in vec3 n; in vec3 base; in vec3 facadePosition; in vec3 grainPosition; flat in float materialClass; flat in float townGain; in float vDistance;
flat in float flatCoverDirection;
flat in float finishProfile; flat in float houseLayer; flat in vec3 extra;
in vec3 houseUv;
flat in float planGrainFade;
in vec3 roofEdge; flat in int roofSeams;
uniform float uRoofInkDpr; uniform vec4 uRoofInk; uniform vec3 uRoofInkWidth;
uniform vec3 uHouseShadow;
// Haze distance (m) and share; haze colour.
uniform vec2 uAir;
uniform vec3 uHaze;
out vec4 color;
${qe}
${He}
${Be}
${We}
${ce}
${e?`
#define HOUSE_CLOSE_INSPECTION
in vec3 toCamera;
uniform highp sampler2D uSunDepth;
uniform mat4 uSunClip;
uniform mat4 uProjection;
uniform vec2 uScreenSize;
uniform vec3 uEye;
uniform vec2 uDepthGain; // sunlight, ambient occlusion
uniform bool uTop;
uniform vec4 uEffects;
float localSun(vec3 normal){
  vec3 world=uEye-toCamera.xzy;
  vec3 q=(uSunClip*vec4(world+normal.xzy*.035,1.)).xyz*.5+.5;
  float edge=max(abs(q.x-.5),abs(q.y-.5));
  if(edge>=.495 || q.z<=0. || q.z>=1.)return 1.;
  // The light map only spans the nearby streets. Fade the edge and
  // filter the depth comparisons, never the depths themselves.
  vec2 texels=vec2(textureSize(uSunDepth,0));
  vec2 p=q.xy*texels-.5, f=fract(p);
  ivec2 uv=ivec2(floor(p));
  float z=q.z-.00015;
  vec4 lit=step(vec4(z),vec4(texelFetch(uSunDepth,uv,0).r,
      texelFetch(uSunDepth,uv+ivec2(1,0),0).r,
      texelFetch(uSunDepth,uv+ivec2(0,1),0).r,
      texelFetch(uSunDepth,uv+ivec2(1,1),0).r));
  float blocked=1.-mix(mix(lit.x,lit.y,f.x),mix(lit.z,lit.w,f.x),f.y);
  return 1.-blocked*(1.-smoothstep(.38,.495,edge));
}
vec3 eye, light;
bool premium=false, ultra=false, modernStudio=false, medina=false;
float exposure=.38;
${De}
`:""}
${Ae}
${Ge}
${e?Ue+Ie+$e:""}
${je}
// One leaf in a jittered cell. The two sides of the midrib face different ways.
// Block-local coordinates stay fixed on a hedge when the eye turns.
float hedgeLeaf(vec2 coord,float footprint){
  vec3 seed=fract(floor(coord).xyx*vec3(.1031,.11369,.13787));
  seed+=dot(seed,seed.yzx+19.19);
  vec3 r=fract((seed.xxy+seed.yzz)*seed.zyx);
  vec2 q=fract(coord)-.5-.29*(r.xy-.5);
  vec2 axis=normalize(vec2(r.z-.5,.035+.3*r.x));
  vec2 local=vec2(dot(q,axis),dot(q,vec2(axis.y,-axis.x)));
  vec2 d=local*vec2(2.4+.88*r.y,4.2+1.9*r.x);
  float aa=clamp(footprint*4.,.065,.8);
  float blade=1.-smoothstep(.85-aa,1.+aa,dot(d,d)+.47*abs(d.x));
  float fold=smoothstep(-aa,aa,d.y);
  // Neighbouring leaves can catch light or face into the bush. A bright
  // centre in every cell reads as rows of dots on a long side.
  return blade*(.74*r.z+.28*fold+.16*d.x-.44);
}
vec3 hedgeFoliage(vec3 paint,vec3 p,vec3 normal,float fp){
  // Two oblique cuts through the same bush avoid a change of projection at
  // the shoulders. Vary broad clumps first, then resolve overlapping leaves.
  vec2 a=vec2(.83*p.x+.56*p.z,p.y+.27*p.z);
  vec2 b=vec2(.83*p.z-.56*p.x,p.y-.33*p.x);
  float crown=grainNoise(a*3.3)+.72*grainNoise(b*5.2);
  float keepBuds=grainKeep(.105,fp),buds=0.;
  if(keepBuds>0.)buds=grainNoise((a+b)*7.3)*keepBuds;
  float light=.98+.25*crown+.28*buds;
  float warm=.06*crown+.04*buds;
  if(fp<.033){
    float keep=1.-smoothstep(.008,.033,fp);
    // Fade a projection as it turns edge-on. Its elongated specks used
    // to read as bright parallel streaks down the sides of long hedges.
    float wa=abs(dot(normal,vec3(-.56,-.224,.83))),wb=abs(dot(normal,vec3(-.83,-.274,-.56)));
    vec2 bend=vec2(.62*buds+.36*crown,.55*crown-.31*buds);
    vec2 q=a*12.7+bend,r=b*13.3-bend.yx;
    mat2 turn=mat2(.8,.6,-.6,.8);
    float leaf=hedgeLeaf(q,fp*12.7)+.8*hedgeLeaf(turn*q*1.41+4.3,fp*18.);
    float fine=hedgeLeaf(r,fp*13.3)+.8*hedgeLeaf(turn*r*1.47+11.,fp*19.5);
    float spray=mix(leaf,fine,wb/max(wa+wb,.0000001));
    light+=keep*(.85*spray+.19*grainNoise((a-b)*19.+bend));
    warm+=keep*.09*spray;
  }
  // Cooler recessed twigs, warm tips and a darker root zone.
  return paint*vec3(.92+warm,1.+.23*warm,1.09-.72*warm)*light*mix(.84,1.,smoothstep(.04,.94,p.y));
}
void main(){
  ${e?"if(uHouseShadow.z<0.){color=vec4(0.);return;}":""}
  if(uHouseShadow.z>0.){
    color=vec4(uHouseShadow.z*vec3(.13,.11,.08),uHouseShadow.z);
    return;
  }
  vec3 N=normalize(n);
  vec3 gx=dFdx(grainPosition),gy=dFdy(grainPosition);
  float fp=length(abs(gx)+abs(gy));
  // Class 32 marks a lit window (no grain of its own).
  bool lit=materialClass>31.5;float cls=lit?0.:materialClass;
  bool front=houseLayer<.5&&extra.z>63.5&&extra.x<.5;
  vec3 rgb;
  ${e?`
  float litSun=uDepthGain.x>0. && vDistance<185. ? mix(1.,localSun(N),uDepthGain.x) : 1.;
  float ambient=1., studio=0.;
  if(uDepthGain.y>0. && fp<.115 && vDistance<160.){
    float w=(1.-smoothstep(.062,.115,fp))*(1.-smoothstep(80.,160.,vDistance));
    ambient=mix(1.,ambientVisibility(N.xzy,-toCamera.xzy,uProjection,gl_FragCoord.xy/uScreenSize),w*uDepthGain.y);
  }`:""}
  if(planGrainFade< -1.5&&fp<.14)rgb=hedgeFoliage(base,grainPosition,N,fp);
  else ${e?`
  // Keep the map's own daylight, weather, shadows and fog. Stop paying for
  // inspection below the point where individual courses cease to resolve.
  if(!uTop && houseLayer>.5 && fp<.115 && vDistance<185. && uCave.x<.5){
    float weight=(1.-smoothstep(.062,.115,fp))*(1.-smoothstep(105.,185.,vDistance));
    premium=true; ultra=uEffects.y>.5 && weight>.5;
    float tradition=mod(finishProfile,4.);
    medina=uEffects.w>.5 && tradition==1.;
    exposure=uEffects.z<.5 ? -2. : (finishProfile>=4. ? .94 : .38);
    light=normalize(roofSunDirection());
    eye=grainPosition+toCamera;
    reliefNormal=N;
    modernStudio=uEffects.w>.5 && (tradition==2. || cls==16. || cls==30. || cls==31.);
    vec3 surface=closeSurface(base,houseLayer,N,grainPosition,houseUv,int(cls+.5),fp);
    if(uEffects.y<.5){reliefNormal=N;cavity=1.;}
    float incidence=dot(light,N),bump=dot(light,reliefNormal);
    float relief=clamp(1.+.45*(bump-incidence),.6,1.35);
    vec3 rich=pow(max(surface,vec3(0.)),vec3(1./2.2))*cavity*relief;
    if(uNight==0 && uEffects.x>.5){
      rich*=nearDaylight(N,reliefNormal,incidence,fp);
      // The map keeps its sun angle, sky strength and haze. The BRDF,
      // material cavities, reflected light and highlights match HouseView.
      studio=weight*daylightGain();
      vec3 inspected=inspectionLight(surface,reliefNormal,normalize(toCamera),light,litSun,max(0.,bump),ambient,vec2(0.),cls==16.,grainPosition);
      rich=mix(rich,pow(inspected,vec3(1./2.2)),daylightGain());
    }
    rgb=rich;
    if(weight<1.){
      ultra=false; premium=false;
      rgb=mix(craftedSurface(base,houseLayer,N,grainPosition,houseUv,cls,fp),rich,weight);
    }
  }else`:""}
  if(houseLayer>.5)rgb=craftedSurface(base,houseLayer,N,grainPosition,houseUv,cls,fp);
  else if(townGain>0.&&cls>.5&&cls<18.5)rgb=coverGrainMarks(base,cls,N,grainPosition,townGain,flatCoverDirection);
  else rgb=materialGrain(base,cls,N,grainPosition,fp);
  if(planGrainFade> -1.5 && houseLayer<.5 && !front && fp<.14 && cls>.5 && cls<30.5) rgb=streetSurface(rgb,base,int(cls+.5),N,grainPosition,fp,false,townGain,flatCoverDirection);
  // In a straight-down view the close swatch replaces the pan colour
  // without the sky fill of the inspection pass. Keep the pigment and
  // soften deep joints before snow and ink. Fade out as the map tilts.
  if(roofSeams==-2 && houseLayer>.5 && N.y>.05 && uAir.y<1. && uNight==0 && uCave.x<.5){
    float resolved=(1.-smoothstep(.18,.48,fp))*(1.-uAir.y);
    vec3 fill=.34*base*(1.-base);
    rgb+=resolved*(fill+.48*max(base-rgb,vec3(0.)));
  }
  rgb=mix(rgb,base,planGrainFade<0.?smoothstep(.035,.14,fp):planGrainFade);
  if(front){vec4 opening=openingFront(base,houseUv.xy,extra.z-64.);rgb=mix(opening.rgb,mix(uJoineryInk.rgb,uJoineryPaper,min(1.,1.15*dot(opening.rgb,vec3(.3,.59,.11)))),uJoineryInk.a);lit=lit&&opening.a>.5;}
  ${e?`
  if(!uTop && uEffects.x>.5 && front && uNight==0 && uCave.x<.5 && fp<.115 && vDistance<185.){
    float closeWeight=(1.-smoothstep(.062,.115,fp))*(1.-smoothstep(105.,185.,vDistance));
    rgb*=openingShade(houseUv.xy,N,fp,closeWeight);
  }`:""}
  if(uCave.x<.5)rgb=storeyWindows(rgb,extra,cls,N,grainPosition,facadePosition.y,fp);
  // Snow over the cover, in the light the cover is in: a face the town look painted carries its night already.
  if(extra.x>.5&&extra.x<15.5&&uCave.x<.5){
    vec4 snow=roofSnow(extra.x,N,grainPosition,fp);
    rgb=mix(rgb,townGain>0.&&uNight!=0?moonlight(snow.rgb):snow.rgb,snow.a);
  }
  // The town look already includes slope light and ambience on faces it paints.
  if(townGain<=0.&&uCave.x>.5){
    // Underdark: no sky. The town's lanterns light the walls (warm, dimmed by the darkness), roofs get their side
    // light only, and the lit openings glow while they are resolved.
    rgb*=baseOcclusion(n,facadePosition)*vec3(1.,.84,.66)*uCave.y*mix(1.,.5,smoothstep(.45,.8,N.y));
    if(lit&&uCave.x<1.5)rgb=mix(rgb,vec3(1.,.64,.28),.9*(1.-smoothstep(.45,1.2,length(fwidth(facadePosition)))));
  }else if(townGain<=0.){
    float light=buildingLight(N);
    if(planGrainFade< -1.5)light=mix(light,.87,.62*(1.-smoothstep(.035,.14,fp)));
    ${e?"light=mix(light,1.,studio);":""}
    rgb=buildingNight(rgb*light*baseOcclusion(n,facadePosition),facadePosition,lit,wallGlow(extra,N,grainPosition,facadePosition.y,fp))+cityWindows(extra,cls,N,grainPosition,facadePosition.y,fp);
  }
  ${e?`
  // Joinery and trim have no surface layer but still receive contact light.
  float shade=.39*(1.-litSun)*daylightGain()*smoothstep(.02,.35,dot(N,roofSunDirection()));
  rgb*=mix((1.-shade)*mix(.48,1.,ambient),1.,studio);`:""}
  if(uRoofInkDpr>0.){
    if(uRoofInk.a>0.){
      vec3 widths=roofSeams<0?vec3(uRoofInkWidth.x):mix(vec3(uRoofInkWidth.y),vec3(uRoofInkWidth.z),notEqual(ivec3(roofSeams)&ivec3(1,2,4),ivec3(0)));
      // The cartographic outlines still read at the scale of a town.
      rgb=mix(rgb,uRoofInk.rgb,roofInk(roofEdge,gx,gy,uRoofInkDpr,widths,uRoofInk.a,vec2(3.,7.)));
    }else rgb*=1.-roofInk(roofEdge,gx,gy,uRoofInkDpr,vec3(.32),.38,vec2(1.5,4.));
  }
  // The far town dissolves into the cave's darkness as the ground does (uHaze is that darkness then), else into the haze.
  float haze=uCave.x>.5?smoothstep(uCave.z,uCave.w,vDistance)*uAir.y:min(.62,1.-exp(-pow(vDistance/uAir.x,2.)*.11))*uAir.y;
  color=vec4(mix(rgb,uHaze,haze),1.);
}`,rt=oe(!1),nt=oe(!0);export{He as B,Ie as C,tt as F,Le as G,Qe as H,We as R,Ge as S,rt as W,De as a,Ae as b,Ue as c,qe as d,je as e,et as f,it as g,Je as h,B as i,ot as j,at as k,Ze as l,st as m,nt as n,Pe as o,Ke as r};
