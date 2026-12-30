import{aq as Mo,ar as So,as as Ro,at as To,au as _o,av as Ao,aw as lt,ax as Eo,ay as Io,az as Lo,a2 as V,aA as jt,d as Te,aB as Vt,a0 as qe,g as Fe,aC as zo,aD as No,aE as Xt,v as At,aF as Kt,aG as Jt,aH as Co,aI as Zt,aJ as Qt,aK as eo,ab as to,aL as oo,aM as Po,aN as Oo,aO as Et,aP as Go,aQ as Bo,aR as Do,aS as Fo,aT as Ho,aU as Wo,aV as Uo,aW as qo,a6 as $o,aX as Yo,aY as jo,aZ as Vo}from"./standaloneCastle-CxaSWrjW.js";import{c as ht,l as ao,O as Xo,n as Ko}from"./services-DY_o9CoX.js";import{O as so}from"./i18n-B_Z63a-j.js";import{bb as Jo,bc as Zo,bd as It,be as Qo,bf as Lt}from"./main-IiJSZtyh.js";import{V as Me}from"./viewDepth-BNb7Yrqn.js";import{g as zt}from"./volumes-CPE2F4Kn.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const ea=.1,dt=e=>/^city3d:detail:(?:chimney|flue|flashing|skylight|plant)(?:$|[-@])/.test(e);function ta({normal:e,points:t}){if(e[2]<.999*Math.hypot(...e))return!1;const[a,s,n]=t;return Math.abs((s[0]-a[0])*(n[1]-a[1])-(n[0]-a[0])*(s[1]-a[1]))/2>=ea}const oa=/^city3d:tree:|^city3d:cover:(?:cuticle|pores|fungal)|^city3d:detail:lamella/,aa=.5;function sa(e,t=!1,a=!1,s=!1){const n=new Uint8Array(e.length),r=s?new Uint8Array(e.length):void 0,o=new Map;for(let l=0;l<e.length;l++){const{surface:i,normal:f,points:h,material:c,materials:d,hiddenEdge:u,roofInk:b}=e[l],g=c??d.cladding;if(i!=="roof"||f[2]<=.001||(s?/^city3d:(road|water)/:/^city3d:(tree|road|water)/).test(g)||/^city3d:detail:stone-wall-/.test(g)||!t&&g.startsWith("city3d:wall")&&!ta(e[l]))continue;r&&oa.test(g)&&(r[l]=1);const m=h.map(p=>p.map(x=>Math.round(x*1e3)).join(",")),v=Math.hypot(...f);n[l]=b??7;for(let p=0;p<3;p++){const x=(p+1)%3,R=1<<p;if(x===u){n[l]&=~R;continue}const w=m[x],k=m[(p+2)%3],S=w<k?`${w}|${k}`:`${k}|${w}`,C=o.get(S);if(!C){o.set(S,{face:l,bit:R});continue}const L=e[C.face].normal,E=(f[0]*L[0]+f[1]*L[1]+f[2]*L[2])/(v*Math.hypot(...L));t||f===L||E>=.99999||r?.[l]&&r[C.face]&&E>=aa?(n[C.face]&=~(C.bit|C.bit<<3),n[l]&=~(R|R<<3)):a&&(n[C.face]|=(n[C.face]&C.bit)<<3,n[l]|=(n[l]&R)<<3)}}return n}const xs=5,Nt=new WeakMap;function na(e,t){let a=Nt.get(e);if(!a){const s=[1/0,1/0,1/0,-1/0,-1/0,-1/0],n=(r,o,l)=>{s[0]=Math.min(s[0],r),s[1]=Math.min(s[1],o),s[2]=Math.min(s[2],l),s[3]=Math.max(s[3],r),s[4]=Math.max(s[4],o),s[5]=Math.max(s[5],l)};if(e.culture?.culture==="myconid-colony")for(const r of e.volumes){const o=Mo(r,"myconid-colony");if(o!==r.roof_mesh)for(const l of o.faces)for(const i of l.vertices){const f=o.vertices[i];n(f.x,f.y,f.z)}}for(const[r,o]of So(e)??[])if(r===o.volume)for(const l of o.mesh.vertices)n(l.x,l.y,l.z);for(const r of Ro(e)?.mesh.vertices??[])n(r.x,r.y,r.z);for(const r of To(e)?.mesh.vertices??[])n(r.x,r.y,r.z);for(const r of _o(e)?.mesh.vertices??[])n(r.x,r.y,r.z);for(const r of e.volumes)Ao(e,r,o=>{for(const l of o.points)n(...l)});Nt.set(e,s),a=s}for(let s=0;s<3;s++)t[s]=Math.min(t[s],a[s]),t[s+3]=Math.max(t[s+3],a[s+3])}const ce=256,ut=2*Math.PI,B=e=>`rgb(${Math.round(e)} ${Math.round(e)} ${Math.round(e)})`,q=(e,t,a,s)=>`rgb(${Math.round(e+t)} ${Math.round(e+a)} ${Math.round(e+s)})`,He=(e,t)=>(e%t+t)%t,ra=new Set([...Eo,"leaf-scale","obsidian","riveted","service-panel","cassette","glazing","solar","canopy","snow","bitumen","fungal","cuticle","pores","membrane"]),ia=new Set(["indian-temple","dravidian-temple","rajput-fort","south-asian-metropolis"]),Ct={"MAT-TILE-CLAY":"tile","MAT-PLASTER-LIME":"plaster","MAT-SLATE":"slate","MAT-STONE-ASHLAR":"stone","MAT-STONE-DRY":"stone","MAT-STONE-MORTAR":"stone","MAT-BASALT":"stone","MAT-LIMESTONE":"stone","MAT-THATCH":"thatch","MAT-REED":"reed","MAT-PALM":"palm","MAT-BARK":"bark","MAT-BAMBOO":"bamboo","MAT-WOOD-SHINGLES":"shingle","MAT-FELT":"felt","MAT-HIDE":"hide","MAT-TURF":"turf","MAT-MUD-PLASTER":"earth"};function Pt(e,t){const a=Math.abs(e[2])/(Math.hypot(e[0],e[1],e[2])||1);return a>.995?"terrace":a<.72&&/^(?:worship\.(?:temple|shrine)(?:\.|$)|(?:vimana|gopuram)$)/.test(t)?"tower":"pitch"}function la(e,t,a="pitch",s){if(t==="cuticle"||t==="pores")return t;const n=Ct[t]??t;if(ia.has(e)){if(n==="tile")return a==="terrace"?"terrace-clay":e==="south-asian-metropolis"?"pressed-clay":"country-clay";if(n==="MAT-BURNT-BRICK")return a==="terrace"?"terrace-clay":"brick-courses";if(n==="stone"||n==="slab")return a==="tower"?"dressed-courses":a==="terrace"?e==="rajput-fort"?"sandstone-flags":"stone-flags":"roof-slabs";if((n==="plaster"||n==="lime")&&a==="terrace")return"lime-terrace"}const r=Ct[t]??s??t,o=/^(?:zinc|metal|lead|bitumen|glass|fungal|snow|ruin)$/.test(r)?r:lt(r,a==="terrace",e)??r;if(["lime","felt","metal","steel","zinc","glass","bitumen","plaster"].includes(o)){if(e==="futuristic-space-colony"||e==="corporate-arcology")return o==="glass"?"glazing":"cassette";if(e==="cyberpunk")return"service-panel";if(e==="solarpunk"&&o!=="plaster")return"solar";if(e==="duergar-hold"||e==="dieselpunk"||e==="dwarven"||e==="gnomish")return"riveted";if(e==="biopunk-organic-city")return"membrane";if(e==="myconid-colony")return"fungal"}if((e==="elven"||e==="merfolk-tidal")&&["tile","slate","shingle","palm"].includes(o))return"leaf-scale";if(e==="drow-enclave"&&["slab","slate","stone","paving"].includes(o))return"obsidian";if(o==="tile")return lt("tile",!1,e)??"tile";switch(o){case"plaster":return"lime";case"lead":case"zinc":case"steel":return"metal";case"glass":return"glazing";case"ruin":case"stone":return"slab";case"wood":return"shingle";case"fabric":return"felt";default:return ra.has(o)?o:""}}function $e(e){let t=e|0;return()=>(t=Math.imul(t,1664525)+1013904223|0,(t>>>0)/4294967296)}function oe(e,t,a,s,n,r){const o=ce/t,l=ce/a;for(let i=a;i>=-1;i--){const f=He(i,a);for(let h=-1;h<=t;h++){const c=He(h,t);e.save(),e.translate((h+(s?(f&1)*.5:0))*o,i*l),r(o,l,$e(n^Math.imul(c+1,1757159915)^Math.imul(f+1,739982445)),c,f),e.restore()}}}function T(e,t,a,s,n,r,o){e.strokeStyle=B(t),e.lineWidth=a,e.beginPath(),e.moveTo(s,n),e.lineTo(r,o),e.stroke()}function ca(e,t,a){const s=t==="brick-courses",n=s||t==="terrace-clay",r=t==="sandstone-flags",o=s?12:n?10:t==="paving"?6:4,l=s?31:n?12:t==="dressed-courses"?11:t==="roof-slabs"?7:5,i=t==="roof-slabs"?1.45:s?.75:.95,f=(h,c)=>$e(a^Math.imul(He(h,o)+1,1757159915)^Math.imul(He(c,l)+1,739982445))()-.5;oe(e,o,l,!0,a,(h,c,d,u,b)=>{const g=f(u,b)*h*.3,m=h+f(u+1,b)*h*.3,v=f(0,b)*c*.22,p=c+f(0,b+1)*c*.22,x=207+(d()-.5)*(n?17:9);if(e.fillStyle=n?q(x,13,-3,-13):r?q(x,8,1,-11):q(x,1,0,-2),e.fillRect(g,v,m-g+.2,p-v+.2),T(e,x-45,i,g+.2,v,g+.2,p),T(e,x-53,i,g,p-.4,m,p-.4),s||T(e,x+19,.85,g+1,p-1.6,m-1,p-1.6),!n)for(let R=0;R<8;R++){const w=g+(m-g)*d(),k=v+(p-v)*d();T(e,x+(d()-.5)*20,.45,w,k,Math.min(m,w+1+d()*3),k+.3)}})}function fa(e,t,a){oe(e,t?12:16,t?8:9,!1,a,(s,n,r,o)=>{const l=204+(r()-.5)*(t?13:22),i=b=>q(l+b,15,-2,-14);e.translate(0,n*.32*$e(a^Math.imul(o+1,2246822507))());const f=e.createLinearGradient(0,0,s,0);for(const[b,g]of t?[[0,-19],[.13,5],[.24,2],[.32,-7],[.38,3],[.62,3],[.69,-7],[.77,3],[.9,4],[1,-16]]:[[0,3],[.28,-7],[.54,-2],[.8,6],[1,1]])f.addColorStop(b,i(g));if(e.fillStyle=f,e.fillRect(0,0,s+.2,n+.3),T(e,l-25,.8,s*.05,n-1.4,s*.57,n-.8),t)return;const h=s*(.56+r()*.045),c=s*.98,d=.055*s,u=e.createLinearGradient(h-d,0,c,0);u.addColorStop(0,i(-24)),u.addColorStop(.36,i(14)),u.addColorStop(.62,i(8)),u.addColorStop(1,i(-15)),e.beginPath(),e.moveTo(h,0),e.lineTo(c-d,0),e.lineTo(c,n-1),e.quadraticCurveTo((h+c)/2,n+1.3,h-d,n-.7),e.closePath(),e.fillStyle=u,e.fill(),T(e,l-32,1,h-d,n-.65,c,n-1.05)})}function ha(e,t){oe(e,4,4,!1,t,(a,s,n)=>{for(let r=0;r<5;r++){const o=n()*a,l=n()*s;e.beginPath(),e.moveTo(o,l),e.quadraticCurveTo(o+a*.14,l-s*.1,o+a*.29,l-s*.07),e.strokeStyle=B(205+n()*8),e.lineWidth=.7+n()*1.1,e.stroke()}})}function da(e,t,a){const s=t==="shingle",n=t==="leaf-scale",r=t==="slab"||t==="obsidian";oe(e,r?6:n?9:13,n?8:12,!0,a,(i,f,h)=>{const c=192+h()*35,d=f+h()*(r?2.4:1.5),u=n?f*.36:t==="tile"?f*.14:h()*1.5,b=.7+h()*.7,g=.45+h()*.45,m=i-.45;e.fillStyle=B(115),e.fillRect(0,0,i,f),e.beginPath(),e.moveTo(g,-.5),e.lineTo(m,-.5),e.lineTo(m,d-u),e.quadraticCurveTo(i*.84,d,i*.5,d+u*.2),e.lineTo(g+i*.09,d-u*.35),e.lineTo(g,d-u-h()*1.6),e.closePath();const v=e.createLinearGradient(0,0,0,d);if(v.addColorStop(0,B(c-18)),v.addColorStop(.35,B(c)),v.addColorStop(.91,B(c+4)),v.addColorStop(1,B(c-18)),e.strokeStyle=B(124),e.lineWidth=b*2,e.stroke(),e.fillStyle=v,e.fill(),e.clip(),t==="tile"&&h()<.34&&(e.fillStyle=h()<.6?"rgba(172,87,42,.21)":"rgba(242,180,110,.19)",e.fillRect(0,0,i,d)),n){e.fillStyle=h()<.27?"rgba(220,188,108,.26)":"rgba(82,159,141,.17)",e.fillRect(0,0,i,d),T(e,c+14,.8,i*.5,1,i*.5,d);for(let p=1;p<=4;p++){const x=p*f/5;T(e,c-15,.7,0,x-4,i*.5,x+3),T(e,c-15,.7,i,x-4,i*.5,x+3)}}else if(s){for(let p=0;p<12;p++){const x=h()*i,R=h()*f;T(e,c+(h()-.54)*54,.3+h()*.8,x,R-f*.65,x+h()*1.5,R+f*.75)}if(h()<.5){const p=i*(.2+.6*h());T(e,c-52,.75,p,d,p+.5,d-f*(.15+h()*.5))}}else if(r||t==="slate"){for(let p=0;p<4;p++){const x=i*h(),R=f*h();T(e,c+(h()-.48)*48,.4+h()*.7,x-i*.2,R+f*.1,x+i*.28,R-f*.08)}t==="obsidian"&&(e.fillStyle=q(c-20,15,-15,27),e.beginPath(),e.moveTo(i,f*.28),e.lineTo(i,f),e.lineTo(i*.64,f),e.fill(),e.strokeStyle="rgba(225,151,231,.72)",e.lineWidth=.9,e.beginPath(),e.moveTo(i,f*.28),e.lineTo(i*.64,f),e.stroke())}if(n||T(e,c+15,.8,i*.13,d-1.6,i*(.53+h()*.31),d-1.5),(t==="tile"||t==="slate"||t==="slab")&&h()<.085){let p=i*(.25+.5*h()),x=d;const R=(h()-.5)*i*.17;for(let w=0;w<4;w++){const k=p+R+(h()-.5)*3,S=x-f*(.055+h()*.1);T(e,c+25,.8,p+.9,x,k+.9,S),T(e,c-82,1.1-w*.2,p,x,k,S),p=k,x=S}}})}function ua(e,t,a){const s=t==="glazed",n=t==="bamboo";oe(e,n?25:s?11:10,n?1:8,!1,a,(r,o,l)=>{const i=191+l()*(s?15:32),f=e.createLinearGradient(0,0,r,0);for(const[h,c]of[[0,-39],[.09,-18],[.28,4],[.53,10],[.61,-39],[.69,8],[.76,s?38:27],[.85,7],[1,-39]]){const d=i+c;f.addColorStop(h,s?q(d,-20+c*.18,7,5+c*.18):n?B(d):q(d,12,-2,-13))}if(e.fillStyle=f,e.fillRect(0,0,r+.1,o+.1),n){const h=l()*32;for(let c=h;c<o;c+=o/8)T(e,i-33,1.8,.4,c,r-.4,c+.4),T(e,i+18,.7,.6,c+.8,r-.8,c+1.2)}else e.strokeStyle=B(i-52),e.lineWidth=1.45,e.beginPath(),e.moveTo(0,o-1.6),e.quadraticCurveTo(.32*r,o+.8,.61*r,o-1.3),e.quadraticCurveTo(.78*r,o-4.7,r,o-1.6),e.stroke(),T(e,i+20,.6,r*.68,o-2.8,r*.8,o-3.65)})}function ma(e,t,a){const s=t==="palm",n=t==="reed";oe(e,s?10:13,s?6:4,!0,a,(r,o,l)=>{const i=r*(.4+l()*.2),f=(l()-.5)*r*.29,h=o*(.95+l()*.17);for(let c=0;c<(s?34:71);c++){const d=l()-.5,u=i+d*r*1.33,b=h-(s?Math.abs(d)*o*.45:0)+l()*o*.12,g=s?i:u+f+(l()-.5)*3,m=s?Math.abs(d)*-o*.6:-o*l()*.22,v=160+l()*81;T(e,v,s?2.1:n?.65:.9,g,m,u+f,b),T(e,v-32,s?.75:.5,u+f,b-1.3,u+f,b+.25)}s&&T(e,225,1,i,0,i+f,h)})}function ga(e,t){e.fillStyle=B(147),e.fillRect(0,0,ce,ce);for(let a=0;a<2;a++)oe(e,5,6,!0,t^Math.imul(a,2135587861),(s,n,r)=>{e.translate(s*r(),n*r()),e.rotate(r()*ut);for(let o=0;o<4;o++){e.rotate(.9+r());const l=n*(.55+r()*.44);T(e,151+a*15,1.25,0,0,0,l);for(let i=0;i<5;i++)for(const f of[-1,1]){const h=(i+.7)*l/5,c=(5+r()*5)*(1-.09*i),d=160+a*22+r()*48,u=c*f*.58,b=h+c*.44;e.beginPath(),e.moveTo(0,h),e.quadraticCurveTo(u,h-1.6,c*f,h+c*.65),e.quadraticCurveTo(u,b+3,0,h),e.fillStyle=a?q(d,4,14,-24):q(d,-13,7,-6),e.fill(),T(e,d+15,.45,0,h,u,b)}}})}function pa(e,t){oe(e,3,2,!0,t,(a,s,n)=>{const r=199+n()*15;e.fillStyle=q(r,4,0,-7),e.fillRect(0,0,a,s+.5);for(let o=0;o<65;o++){const l=n()*a,i=n()*s,f=Math.min(s,i+6+n()*50),h=(n()-.5)*3.8;e.beginPath(),e.moveTo(l,i),e.bezierCurveTo(l+h,i+4,l-h,f-5,l+h*.45,f),e.strokeStyle=B(r+(n()-.58)*37),e.lineWidth=.4+n()*1.15,e.stroke()}e.beginPath(),e.moveTo(0,s-1.2);for(let o=1;o<=9;o++)e.lineTo(o*a/9,s-n()*1.8);e.strokeStyle=B(r-25),e.lineWidth=1,e.stroke(),T(e,r-18,.9,.5,s*.15,.8,s)})}function va(e,t,a){oe(e,8,8,!1,a,(s,n,r)=>{for(let o=0;o<(t?3:38);o++){const l=s*r(),i=n*r(),f=r()*ut,h=t?s*(.22+r()*.42):.8+r()*2.1,c=Math.cos(f)*h,d=Math.sin(f)*h,u=208+(r()-.55)*(t?22:32);e.beginPath(),e.moveTo(l,i),e.quadraticCurveTo(l+c*.57-d*.09,i+d*.54+c*.09,l+c,i+d),e.strokeStyle=q(u,2,0,-3),e.lineWidth=t?.7:.45,e.stroke()}})}function ya(e,t,a){const s=t==="glazing"||t==="solar",n=t==="riveted"||t==="cassette"||t==="service-panel";oe(e,s||n?3:6,s?4:n?3:2,!s,a,(r,o,l)=>{const i=199+l()*19,f=e.createLinearGradient(0,0,r,s?o*.63:0),h=c=>t==="solar"?q(c,-32,-7,21):s?q(c,-18,5,11):B(c);if(f.addColorStop(0,h(i-(s?27:12))),f.addColorStop(.44,s?q(i+6,-2,12,22):B(i+5)),f.addColorStop(.46,h(i+(s?2:5))),f.addColorStop(1,h(i-4)),e.fillStyle=f,e.fillRect(0,0,r+.2,o+.2),T(e,i-(s?81:47),s?3.3:2.4,1.5,0,1.5,o),T(e,i+26,1,3,0,3,o),T(e,i-46,s?2.7:1.2,0,o-1,r,o-1),n){for(const c of[6,r-5])for(const d of[5,o-6])e.fillStyle=B(i-63),e.beginPath(),e.arc(c,d,1.35,0,ut),e.fill(),e.fillStyle=B(i+25),e.fillRect(c-.7,d-.9,1.1,.9);if(t==="service-panel"&&l()<.42){e.fillStyle=B(i-21),e.fillRect(r*.3,o*.28,r*.43,o*.38);for(let c=0;c<6;c++)T(e,i-66,1.5,r*.34,o*.32+c*o*.052,r*.69,o*.32+c*o*.052);e.fillStyle="#685e66",e.fillRect(r*.29,o*.68,r*.36,4),e.fillStyle=l()<.7?"#83f3ec":"#ffc98b",e.fillRect(r*.31,o*.68+.7,r*.26,2.4)}else if(t==="cassette"){const c=o*.78;T(e,i-21,1.25,6,c,r*.3,c),T(e,i-21,1.25,r*.3,c,r*.36,c+5),T(e,i-21,1.25,r*.36,c+5,r-7,c+5),e.fillStyle=l()<.78?"#81c9db":"#dcaa6b",e.fillRect(r*.4,c+3.5,r*.23,2.5)}}else if(t==="solar"){for(let c=1;c<8;c++)T(e,i-34,.85,c*r/8,1,c*r/8,o-2);for(let c=1;c<6;c++)T(e,i+15,.65,3,c*o/6,r,c*o/6)}})}function tt(e,t,a){const s=e+1,n=new Float32Array(s*(t+1));for(let r=0;r<t;r++){for(let o=0;o<e;o++)n[r*s+o]=a()-.5;n[r*s+e]=n[r*s]}return n.copyWithin(t*s,0,s),(r,o)=>{const l=r*e,i=o*t,f=Math.floor(l),h=Math.floor(i),c=h*s+f,d=l-f,u=i-h,b=d*d*(3-2*d),g=u*u*(3-2*u),m=n[c]+(n[c+1]-n[c])*b,v=n[c+s]+(n[c+s+1]-n[c+s])*b;return m+(v-m)*g}}function wa(e,t,a,s=0){let n=s|0;for(let p=0;p<a.length;p++)n=Math.imul(n,31)+a.charCodeAt(p)|0;switch(e.save(),e.scale(t/ce,t/ce),e.fillStyle=B(209),e.fillRect(0,0,ce,ce),a){case"tile":case"slate":case"slab":case"shingle":case"obsidian":case"leaf-scale":da(e,a,n);break;case"paving":case"brick-courses":case"terrace-clay":case"stone-flags":case"sandstone-flags":case"roof-slabs":case"dressed-courses":ca(e,a,n);break;case"country-clay":case"pressed-clay":fa(e,a==="pressed-clay",n);break;case"lime-terrace":ha(e,n);break;case"bark":pa(e,n);break;case"felt":case"hide":va(e,a==="hide",n);break;case"pantile":case"glazed":case"bamboo":ua(e,a,n);break;case"palm":case"thatch":case"reed":ma(e,a,n);break;case"canopy":ga(e,n);break;case"metal":case"riveted":case"cassette":case"service-panel":case"glazing":case"solar":case"bitumen":ya(e,a,n);break}e.restore();const r=$e(n^199907593),o=a==="turf",l=a==="fungal"||a==="membrane",i=a==="felt"||a==="hide",f=a==="earth"||a==="bitumen",h=a==="shingle"||a==="bark",c=tt(5,a==="snow"?9:5,r),d=tt(o?39:a==="fungal"?10:18,o?30:a==="fungal"?9:16,r),u=tt(h?112:84,h?9:79,r),b=e.getImageData(0,0,t,t),g=b.data;let m=0;for(let p=0;p<t;p++){const x=(p+.5)/t;for(let R=0;R<t;R++){const w=(R+.5)/t,k=(p*t+R)*4,S=d(w,x),C=u(w,x);let L=0,E=0,P=0,Z=0;if(l)if(a==="fungal"){const H=Math.max(0,Math.min(1,(S+C*.075-.24)*8));L=22*H+S*6,E=4+10*H,P=-2+8*H,Z=-4+3*H}else{const H=Math.abs(S+.12*C);L=H<.034?18:H<.069?-13:S*34,H<.034?(E=-32,P=28,Z=8):(E=6,P=-4,Z=10)}else if(a==="cuticle")L=3.8*Math.sin(2*Math.PI*(x*28+c(w,x)*1.8+S*.38))+4*S,E=3*S,Z=-3*S;else if(a==="pores"){const H=Math.cos(2*Math.PI*w*53+S)*Math.cos(2*Math.PI*x*48+.6*C);L=-11*Math.max(0,(H-.4)/.6)}else o?(E=46*S-6,P=10,Z=-18-18*S):a==="earth"&&Math.abs(S+.07*C)<.015&&c(w,x)>.1&&(L=-23);const X=L+(o?38:i?12:19)*c(w,x)+(o?60:i?5:11)*S+(o||h?31:f?22:i?6:10)*C+(r()-.5)*(f?24:o?19:i?5:9);g[k]+=X+E,g[k+1]+=X+P,g[k+2]+=X+Z,m+=.2126*g[k]+.7152*g[k+1]+.0722*g[k+2]}}const v=209-m/(t*t);for(let p=0;p<g.length;p+=4)g[p]+=v,g[p+1]+=v,g[p+2]+=v;e.putImageData(b,0,0)}const de=256,ve=128,Ot=1+Math.log2(de),ae=[],Gt=new Map;function he(e,t,a,s,n){const r=e==="roof"?la(t,a,s,n):Lo(t,a);if(!r)return 0;const o=e+"/"+r,l=Gt.get(o);return l!==void 0?l:ae.length===ve?0:(ae.push({kind:e,culture:t,material:a,style:r}),Gt.set(o,ae.length),ae.length)}const ks=()=>ae.length,ba={rubble:[0,0,.95],coursedStone:[0,0,.16],sandstone:[0,1,.14],barkSheets:[1,0,.89],bark:[1,0,.82],lime:[0,1,.86],"lime-terrace":[0,1,.28],whitewash:[0,1,.9],felt:[1,1,.84]};let ue;function xa(){return ue||(ue=new Image,ue.src=new URL(""+new URL("houseMaterials-Bg59hmf7.webp",import.meta.url).href,import.meta.url).href),ue}const ct=new Set;function ka(e){if(!(!ct.delete(e)||ct.size)){for(const t of ae)t.mips=void 0;ue=void 0}}function Ma(e,t){const a=ae[e-1];if(!a||typeof document>"u")return[];if(t&&ct.add(t),a.mips)return a.mips;const s=ba[a.style],n=s&&typeof Image<"u"?xa():void 0;if(n&&!n.complete)return[];const r=[];for(let o=de;o>=1;o/=2){const l=document.createElement("canvas");l.width=l.height=o;const i=l.getContext("2d",{willReadFrequently:!0});if(!i)return[];if(r.length)i.drawImage(r[r.length-1],0,0,o,o);else if(a.kind==="roof"?wa(i,o,a.style):Io(i,o,a.culture,a.material),n&&s&&n.naturalWidth){const f=n.naturalWidth/2;i.globalAlpha=s[2],i.drawImage(n,s[0]*f,s[1]*f,f,f,0,0,o,o),i.globalAlpha=1}r.push(l)}return a.mips=r,r}class Ms{constructor(t){this.gl=t}texture;ready=0;charge;step(t){if(this.ready>=ae.length)return!0;const a=Ma(this.ready+1,this);if(!a.length)return!ue||ue.complete;const s=this.gl;if(this.texture)s.bindTexture(s.TEXTURE_2D_ARRAY,this.texture);else{if(this.texture=s.createTexture()??void 0,!this.texture)return!0;s.bindTexture(s.TEXTURE_2D_ARRAY,this.texture),t?.(),s.texStorage3D(s.TEXTURE_2D_ARRAY,Ot,s.RGBA8,de,de,ve),this.charge=zt(s).ledger.charge({owner:"houses:surfaces",priority:"required",format:"RGBA8",width:de,height:de,layers:ve,levels:Ot}),s.texParameteri(s.TEXTURE_2D_ARRAY,s.TEXTURE_MIN_FILTER,s.LINEAR_MIPMAP_LINEAR),s.texParameteri(s.TEXTURE_2D_ARRAY,s.TEXTURE_MAG_FILTER,s.LINEAR),s.texParameteri(s.TEXTURE_2D_ARRAY,s.TEXTURE_WRAP_S,s.REPEAT),s.texParameteri(s.TEXTURE_2D_ARRAY,s.TEXTURE_WRAP_T,s.REPEAT);const n=zt(s).anisotropy();n&&s.texParameterf(s.TEXTURE_2D_ARRAY,n.parameter,Math.min(4,n.max))}t?.();for(const[n,r]of a.entries())s.texSubImage3D(s.TEXTURE_2D_ARRAY,n,0,0,this.ready,r.width,r.height,1,s.RGBA,s.UNSIGNED_BYTE,r);return s.bindTexture(s.TEXTURE_2D_ARRAY,null),this.ready++,this.ready>=ae.length}lost(){this.charge?.release(),this.charge=void 0,this.texture=void 0,this.ready=0}dispose(){ka(this),this.texture&&this.gl.deleteTexture(this.texture),this.lost()}}const Ss=`
vec3 houseFaceColor(float value){
  uint c=uint(value<0.?-value-1.:value);
  return vec3(float(c>>16u),float((c>>8u)&255u),float(c&255u))/255.;
}`,Sa=`
uniform highp sampler2DArray uHouseSurface;
uniform float uHouseSurfaceReady;
vec3 houseSurface(vec3 base, float layer, vec3 N, vec3 p, vec3 surfaceMetres){
  float variation=floor(max(0.,layer-1.)/${ve}.);
  layer-=variation*${ve}.;
  if(layer<.5||layer>uHouseSurfaceReady)return base;
  vec2 uv=surfaceMetres.xy/3.+vec2(variation*.237,0.);
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  float footprint=max(length(dx),length(dy));
  float fade=1.-smoothstep(.055,.34,footprint);
  vec3 ink=textureGrad(uHouseSurface,vec3(uv,layer-1.),dx,dy).rgb;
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
  vec3 px=dFdx(p),py=dFdy(p);
  vec3 rx=cross(py,N),ry=cross(N,px);
  float determinant=dot(px,rx);
  if(footprint<.035&&abs(determinant)>1e-10){
    const float t=1./${de}.;
    const vec3 luma=vec3(.2126,.7152,.0722);
    vec3 plusU=textureGrad(uHouseSurface,vec3(uv+vec2(t,0.),layer-1.),dx,dy).rgb;
    vec3 plusV=textureGrad(uHouseSurface,vec3(uv+vec2(0.,t),layer-1.),dx,dy).rgb;
    // At arm's length a central difference keeps highlights centred on both
    // sides of a joint. Retain the cheaper forward sample on smaller houses.
    vec2 dh=vec2(dot(plusU-ink,luma),dot(plusV-ink,luma))*(.022/t);
    if(footprint<.011){
      vec3 minusU=textureGrad(uHouseSurface,vec3(uv-vec2(t,0.),layer-1.),dx,dy).rgb;
      vec3 minusV=textureGrad(uHouseSurface,vec3(uv-vec2(0.,t),layer-1.),dx,dy).rgb;
      vec2 central=vec2(dot(plusU-minusU,luma),dot(plusV-minusV,luma))*(.046/(2.*t));
      dh=mix(central,dh,smoothstep(.004,.011,footprint));
    }
    vec3 gradient=(dot(dh,dx)*rx+dot(dh,dy)*ry)/determinant;
    gradient/=max(1.,length(gradient)/.5);
    vec3 bumped=normalize(N-gradient);
    float relief=buildingLight(bumped)/buildingLight(N);
    pigment*=mix(1.,relief,1.-smoothstep(.008,.035,footprint));
  }
  return base*mix(vec3(1.),pigment,fade);
}`,ot=3,Bt=Math.PI*2;function Dt(e,t,a,s=0,n){const r=e[0]?.outer??[];let o=0,l=0;for(const v of r)o+=v.x,l+=v.y;o/=r.length||1,l/=r.length||1;let i=0,f=0,h=1,c=0,d=1/0,u=0;const b=[];for(const[v,p]of r.entries()){const x=r[(v+1)%r.length],R=x.x-p.x,w=x.y-p.y,k=Math.hypot(R,w),S=Math.hypot(p.x-o,p.y-l);d=Math.min(d,S),u=Math.max(u,S),!(k<.001)&&(b.push({x:p.x,y:p.y,dx:R/k,dy:w/k,length:k,start:i}),i+=k,k>f&&(f=k,h=R/k,c=w/k))}const g=r.reduce((v,p)=>Math.max(v,Math.abs((p.x-o)*c-(p.y-l)*h)),.01),m=Math.max(ot,Math.round(i/ot)*ot);return{cx:o,cy:l,ax:h,ay:c,halfWidth:g,edges:b,eave:t,rise:a,overhang:s,form:n,radius:u,round:r.length>=7&&d>.75*u,loop:m,stretch:i?m/i:1}}function Ra(e,t,a){if(e.round){const o=Math.atan2(a.y-e.cy,a.x-e.cx);return l=>{const i=Math.atan2(l[1]-e.cy,l[0]-e.cx);return[(i/Bt+Math.round((o-i)/Bt))*e.loop,e.eave-l[2]]}}let s,n=1/0;const r=Math.hypot(t[0],t[1])||1;for(const o of e.edges){if(Math.abs(o.dx*t[1]-o.dy*t[0])<.91*r)continue;const l=a.x-o.x,i=a.y-o.y,f=Math.min(o.length,Math.max(0,l*o.dx+i*o.dy)),h=(l-f*o.dx)**2+(i-f*o.dy)**2;h<n&&(s=o,n=h)}if(s){const o=s;return l=>[(o.start+(l[0]-o.x)*o.dx+(l[1]-o.y)*o.dy)*e.stretch,e.eave-l[2]]}return o=>[(-(o[0]-e.cx)*t[1]+(o[1]-e.cy)*t[0])/r,e.eave-o[2]]}function Ta(e){const t=new Map,a=Dt(e.footprint,e.ground_z_m,0);if(!V(e))for(const s of e.volumes){const n=Dt(s.footprint,s.z_m+s.wall_height_m,s.roof_height_m,s.overhang_m,s.displayRoofForm);t.set(s.materials,n);for(const r of s.levels)r.materials&&t.set(r.materials,n)}return(s,n,r)=>{const o=t.get(s.materials)??a,[l,i,f]=s.normal,h=Math.hypot(l,i);if(r&&h>.01){const g=p=>(-(p[0]-o.cx)*i+(p[1]-o.cy)*l)/h,m=Math.min(...s.points.map(g)),v=Math.max(...s.points.map(p=>p[2]));return p=>[g(p)-m,v-p[2]]}const c=n.startsWith("city3d:tree:crown")||n.startsWith("city3d:cover:fungal"),d=n.startsWith("city3d:cover:")||n===s.materials.cladding;if(!c&&(!d&&Math.abs(f)<.85||Math.abs(f)<.09&&o.form!=="barrel")){const[g,m,v]=s.points,p=Ra(o,s.normal,{x:(g[0]+m[0]+v[0])/3,y:(g[1]+m[1]+v[1])/3}),x=o.form==="gable"&&Math.abs(l*o.ax+i*o.ay)>.7;return p.underEave=s.surface==="wall"&&!x&&o.overhang>.09&&!s.material,p}if(d&&o.form==="barrel"&&o.rise>.01)return g=>{const m=g[0]-o.cx,v=g[1]-o.cy,p=Math.atan2((-m*o.ay+v*o.ax)/o.halfWidth,Math.max(0,g[2]-o.eave)/o.rise);return[m*o.ax+v*o.ay,p*(o.halfWidth+o.rise)*.5]};if(c||o.round||o.form==="dome"||o.form==="tent"||o.form==="cone"||h<.02){const g=o.radius>.01?Math.min(1.45,Math.hypot(o.radius,o.rise)/o.radius):1;return m=>{const v=m[0]-o.cx,p=m[1]-o.cy;return[(v*o.ax+p*o.ay)*g,(-v*o.ay+p*o.ax)*g]}}const u=l/h,b=i/h;return g=>{const m=g[0]-o.cx,v=g[1]-o.cy;return[-m*b+v*u,(m*u+v*b)*f-(g[2]-o.eave)*h]}}}const Be=10,_a=1024;function mt(e,t=!1){t&&e.culture?.culture==="wizard-city"&&!V(e)&&(e=jt(e));const a=[1/0,1/0,e.ground_z_m,-1/0,-1/0,e.ground_z_m+Te(e)],s=V(e)?[]:e.structural_features;for(const n of[e.footprint,e.roof_footprint,...s.map(r=>r.surface)])for(const r of n)for(const o of r.outer)a[0]=Math.min(a[0],o.x),a[1]=Math.min(a[1],o.y),a[3]=Math.max(a[3],o.x),a[4]=Math.max(a[4],o.y);if(!V(e))for(const n of[...e.volumes.map(r=>r.foundation),...e.structural_foundations??[]])n&&(a[2]=Math.min(a[2],n.z_min_m));for(const n of s)a[2]=Math.min(a[2],n.z_m),a[5]=Math.max(a[5],n.z_m+n.height_m);for(const n of s)for(const r of n.vertices3d){const o=[r.x,r.y,r.z];for(let l=0;l<3;l++)a[l]=Math.min(a[l],o[l]),a[l+3]=Math.max(a[l+3],o[l])}if(t&&!V(e)&&e.volumes.length){const n=Vt(e);if(n)for(const r of n.lines)for(const o of r.points){const l=r.half+.48;a[0]=Math.min(a[0],o.x-l),a[1]=Math.min(a[1],o.y-l),a[2]=Math.min(a[2],o.g-.2),a[3]=Math.max(a[3],o.x+l),a[4]=Math.max(a[4],o.y+l),a[5]=Math.max(a[5],o.g+r.height+Math.max(.85,r.height*.22))}else na(e,a)}return a}const Ye=e=>/^city3d-(wall|bridge|quay|harbour|stairs)/.test(e.id)||!Number.isFinite(e.ground_z_m)?1/0:e.ground_z_m,Aa=(e,t,a,s,n,r,o)=>{o[0]=n,o[1]=r??Math.min(n,t)},no=(e,t)=>e+(t===void 0?0:64*Math.max(1,Math.min(15,Math.round(t*15))));function W(e){return e.startsWith("rgb")?e.match(/[\d.]+/g).slice(0,3).map(Number).map(t=>t/255):[1,3,5].map(t=>parseInt(e.slice(t,t+2),16)/255)}function Ea(e){const t=/^city3d:(cover|wall|road):(.+)$/.exec(e??"");return t?t[1]==="cover"?Po(t[2]):t[1]==="wall"?Oo(t[2]):to.road[t[2]]??-1:-1}const Ia={tile:1,pantile:2,glazed:3,slate:4,slab:5,paving:6,thatch:7,reed:8,palm:9,turf:10,shingle:11,bark:12,bamboo:13,earth:14,lime:15,metal:16,felt:17,hide:18},Se={plaster:19,timber:20,wood:21,brick:22,stone:23,earth:24,wattle:25,bamboo:26,coral:27,hide:18,ashlar:29,concrete:30,glass:31,steel:16},Ft=16,ro=e=>Math.max(1,Math.min(15,Math.round(e*15))),La=new Set(["concrete","glass","steel"]),za=/church|cathedral|temple|mosque|minaret|shrine|pagoda|worship|religious|monument|stadium|arena|silo|tank|chimney|wall|gate|beacon|lighthouse|defensive|castle/;function Na(e,t,a,s){const n=s?0:e==="mixed"?.9:e==="domestic"?.85:e==="workshop"?.45:0;return a<n?Math.round(10*Math.min(1,.55+.04*t)*(.6+.4*a/n)):0}const Ca=(e,t,a)=>(t*a[0]-e*a[1])/(Math.hypot(a[0],a[1])||1);function Pa(e,t,a,s,n){for(const r of e){let o;for(const u of t)u.along>r.low-.5&&u.along<r.high+.5&&Math.abs(u.plane-r.plane)<.35&&u.normal[0]*r.normal[0]+u.normal[1]*r.normal[1]>.95&&(!o||u.height<o.height-.1||u.height<o.height+.1&&u.along<o.along)&&(o=u);const l=a===void 0||s?r.level>10&&n?r.low:void 0:a;if(!o&&l===void 0)continue;const i=o?o.along:l,f=o?o.height:1.4,h=r.batch.data,c=Math.floor((i%32+32)%32*2)%64,d=Math.max(0,Math.min(63,Math.round(f*2)));for(let u=0;u<3;u++){const b=r.at+u*Be,g=(m,v)=>{const p=h[b+m];h[b+m]=p<0||Object.is(p,-0)?p-v:p+v};if(n){g(7,Ft+r.level+32*c),g(8,d);continue}g(6,2*(Ft+r.level)),g(7,2*c),g(8,2*d)}}}const Ht=32,Oa=/dwelling|house|lodging|inn|shop|craft|workshop/,Ga=64,Ba=W("#826549"),Wt={roof:W("#e7ddca"),wall:W("#e4d8bf")},Da=33,Fa=34,Pe=new Map,Oe=new Map;function Re(e){let t=Pe.get(e);return t===void 0&&(Pe.size>4096&&Pe.clear(),Pe.set(e,t=/^city3d:(cover|wall):([a-z]+)$/.exec(e))),t}function io(e){const t=e??"";let a=Oe.get(t);return a===void 0&&(Oe.size>4096&&Oe.clear(),Oe.set(t,a=/@([0-9a-f]{6}|[0-9a-f]{3})$/.exec(t))),a}function Ha(e,t,a){const s=Re(e??"");if(!s)return 0;if(s[1]==="wall")return Se[s[2]]??0;const n=lt(s[2],Math.abs(t[2])>.995*(Math.hypot(t[0],t[1],t[2])||1),a);return n?Ia[n]:0}const Wa={tile:"tile",thatch:"thatch",wood:"shingle",stone:"slab",earth:"earth",fabric:"felt",snow:"snow",plain:"lime"},Ua={tile:"brick",thatch:"wattle",wood:"wood",stone:"stone",earth:"earth",fabric:"hide",snow:"snow",plain:"plaster"};function qa(e,t,a,s,n){const r=t.indexOf("@");if(r>=0&&t.startsWith("city3d:")&&(t=t.slice(0,r)),t==="city3d:tree:trunk")return he("wall",a,"trunk");if(t==="city3d:tree:crown")return he("roof",a,"canopy");const o=Re(t);if(o?.[1]==="wall")return o[2]in Se?he("wall",a,o[2]):0;if(o?.[1]==="cover")return he("roof",a,o[2],Pt(e.normal,n));if(t&&t!==e.materials.coating&&t!==e.materials.cladding)return 0;const l=s.get(t),i=e.surface==="roof";return t&&!l?0:i?he("roof",a,t,Pt(e.normal,n),Wa[l??"plain"]):he("wall",a,Ua[l??"plain"])}function $a(e,t,a,s){if(a<0)return[0,0];const n=Ho(a),r=t[0],o=t[1],l=Math.abs(t[2]),i=Math.hypot(r,o);if(l<.3&&i>1e-6)return[(e[0]*-o+e[1]*r)/i/n,-e[2]/n];const f=i<.02?Math.cos(s):r/i,h=i<.02?Math.sin(s):o/i;return[(e[0]*h-e[1]*f)/n,(e[0]*f+e[1]*h)/Math.max(l,.2)/n]}function lo(e,t){const a=t.appearance,s=Ye(e),n=Number.isFinite(s)&&!e.id.startsWith("city3d-")&&!Fe(e),r=e.programme,o=!!a.textured&&a.roof!=="crafted",l=ht(t.look?.frame.palette),i=n&&a.diagnostic==="none";let f;if(l.houseInset&&i&&!r?.landmark){const[h,c,,d,u]=mt(e);d>h&&u>c&&(f=[(h+d)/2,(c+u)/2,Math.min(.065,2*l.houseInset/Math.max(d-h,u-c))])}return{building:e,culture:e.culture?.culture??"",tone:Math.round(ao(e.id)/4294967295*15)/15,role:`${r?.role??""}${r?.landmark?" monument":""}`,house:n,crafted:n&&qe(a),buildingValue:i?l.buildingValue:void 0,fittings:i?l.roofFittings:void 0,inset:f,item:t.look&&!o&&a.diagnostic==="none"?t.look.item(e.id):void 0,catalogue:{materials:t.materials},colors:new Map,snow:a.style!=="silhouette"&&a.diagnostic==="none"?so(t.snowAltitudes.get(e.id)??e.ground_z_m,a.roofSnow):0}}function co(e,t,a,s,n){const r=n.appearance,o=e.building,l=e.culture,i=io(a),f=i?a.slice(0,i.index):a,h=e.item,c=h&&t.surface!=="yard"?Ko(t.materials):void 0;if(e.fittings&&c&&t.surface==="roof"&&dt(f)){const w=f.startsWith("city3d:detail:skylight")?e.fittings.skylight:e.fittings.chimney;return{color:W(Et(n.look.frame,h,{...c,normal:t.normal}).color).map(k=>Math.min(1,k*w)),cls:0}}let d;const b=(l==="myconid"||l==="myconid-colony")&&t.surface==="roof"&&i?.[1].length===6&&a!==t.materials.cladding||e.crafted&&!!i&&(f?.includes("@")||a!==t.materials.cladding&&a!==t.materials.coating);if(c&&t.surface==="roof"&&f?.startsWith("city3d:cover:")&&!b){if(t.normal!==e.lastNormal||t.materials!==e.lastSlots){const w=Et(n.look.frame,h,{...c,normal:t.normal});e.lastRoof={color:W(w.color),gain:w.gain,family:w.family},e.lastNormal=t.normal,e.lastSlots=t.materials}d=e.lastRoof}e.colorSlots!==t.materials&&(e.colors.clear(),e.colorSlots=t.materials);const g=!!c&&a===t.materials.coating,m=t.surface+"|"+a;let v=d?.color??e.colors.get(m);if(!v&&g&&(v=W(Go(n.look.frame,h,c)),e.colors.set(m,v)),!v){const w=Bo(t.materials,o.function,Te(o),r,f,e.catalogue);if(v=W(t.surface==="roof"?w.roof:w.wall),r.diagnostic==="none"||t.surface==="yard"){if(i?.[1].length===6)v=W(`#${i[1]}`);else if(i)v=v.map((E,P)=>Math.min(1,E*parseInt(i[1][P],16)/8));else if(l&&!o.id.startsWith("city3d-")){const E=H=>/(?:^|[:/_-])(timber|wood|brick|stone|earth|plaster|bamboo|wattle|hide|coral|tile|slate|thatch|reed|palm|shingle|bark|turf|felt|snow|metal|lead)(?:$|[:/_-])/.exec(H)?.[1]??"",P=E(t.materials.coating||t.materials.infill),Z=E(t.materials.cladding),X=Do(h?.paint,l,P,Z,e.tone,e.role+(/tower|minaret|stone/.test(f)?" monument":""));v=t.surface==="roof"?X.roof:X.wall}}const k=r.diagnostic==="none"&&o.id.startsWith("city3d-wall:")?r.stoneWall:void 0;k&&f==="city3d:wall:stone"?v=W(t.surface!=="roof"?k.fill:o.id.includes(":tower:")?k.tower:o.id.includes(":gate:")?k.gate:k.fill):k&&t.surface==="roof"&&f==="city3d:cover:tile"?v=W(o.id.includes(":tower:")?k.tower:k.gate):t.surface==="roof"&&r.diagnostic==="none"&&r.colors?.building&&!(e.crafted&&(f?.startsWith("city3d:detail:")||b))&&(v=W(r.colors.building));const S=/^city3d:tree:(crown|trunk)$/.exec(f??"");S&&(v=W(i?.[1].length===6?`#${i[1]}`:S[1]==="crown"?"#5f8247":"#4b5a36")),S?.[1]==="crown"&&r.style!=="silhouette"&&r.diagnostic==="none"&&(v=Jo(v)),f==="city3d:water"&&(v=W("#"+(i?.[1]??"8aaeb8")));const C=!e.house&&n.structureColor?.(o.id,a);C&&(v=W(C));const L=e.buildingValue;L!==void 0&&(v=v.map(E=>E*L)),e.colors.set(m,v)}if(e.crafted&&l==="mongol-ordu"&&!r.colors?.building){const w=f==="city3d:cover:felt"?Wt.roof:f==="city3d:wall:hide"?Wt.wall:void 0;w&&(v=v.map((k,S)=>(k+w[S])*.5))}if(s==="door")v=Ba;else if(s==="window")v=e.glass??=W(Fo(o.id));else if(s&&r.style==="cartographic"&&r.diagnostic==="none"){const w=e.front??=Jt(o.id,l);return{color:s==="entry"?e.entry??=W("#"+w.door):e.light??=W("#"+(ho(w,e.role)?w.shutter:w.jamb)),cls:1}}const p=!!r.textured&&r.roof!=="crafted",x=e.house&&(r.roof==="minimal"||r.roof==="flat"&&t.surface==="roof"),R=!p&&!x&&t.surface!=="yard"&&r.style==="cartographic"&&r.diagnostic==="none"?d?d.family:Ha(g&&h.paint?.wall?`city3d:wall:${h.paint.wall}`:f,t.normal,l):0;return{color:v,townRoof:d,cls:R}}const fo=(e,t,a,s)=>e.planRoofs&&t.house&&a==="roof"&&s<=28?35+s:s,ho=(e,t)=>!!e.shutter&&Oa.test(t)&&!t.includes("monument"),Ut=new WeakMap;let Ya=0;const ja=e=>{let t=Ut.get(e);return t===void 0&&Ut.set(e,t=Ya++),t},at=new Map,Va=e=>{let t=at.get(e);return t===void 0&&at.set(e,t=at.size),t},uo=new Float64Array(3),Xa=new Uint32Array(uo.buffer),st=(e,t)=>e===t||e!==e&&t!==t;class Rs{list=[];owners=[];free=[];reused;level=0;last=-1;lastBuilding;lastOwner;get length(){return this.list.length}at(t){t!==this.level&&(this.level=t,this.last=-1,this.lastBuilding=this.lastOwner=void 0)}ownerOf(t,a){const s=this.owners[a]??=new Map;let n=s.get(t);return n||s.set(t,n={holds:0,slots:new Map}),n}hold(t,a){for(const s of t)this.ownerOf(s,a).holds++}release(t,a){const s=this.owners[a];if(s){this.last=-1,this.lastBuilding=this.lastOwner=void 0;for(const n of t){const r=s.get(n);if(!(!r||--r.holds>0)){for(const o of r.slots.values())this.list[o]=void 0,this.free.push(o);s.delete(n)}}}}takeReused(){const t=this.reused;return this.reused=void 0,t}slot(t,a,s,n,r,o,l=t){const i=a.normal,f=this.list[this.last];if(f&&this.lastBuilding===l&&f.normal===i&&f.materials===a.materials&&f.raw===s&&f.surface===a.surface&&f.share===r&&f.aperture===n&&f.project===o&&f.building===t)return this.last;const h=this.lastBuilding===l&&this.lastOwner?this.lastOwner:this.ownerOf(l,this.level),c=V(t);for(let b=0;b<3;b++)uo[b]=i[b]+0;let d=Math.imul(ja(a.materials),2654435761)^Math.imul(Va(s),2246822507)^r*64+(n?n.length*8:0)+(o?4:0)+(c?2:0)+a.surface.length;for(let b=0;b<6;b++)d=Math.imul(d^Xa[b]^d>>>15,739982445);let u;for(let b=(d^d>>>13)&1073741823;;b=b+1&1073741823){if(u=h.slots.get(b),u===void 0){u=this.free.pop(),u===void 0?u=this.list.length:(this.reused??=[]).push(u),h.slots.set(b,u),this.list[u]={building:t,surface:a.surface,materials:a.materials,normal:i,raw:s,aperture:n,share:r,project:o};break}const g=this.list[u],m=g.normal;if(g.materials===a.materials&&g.raw===s&&g.surface===a.surface&&g.share===r&&g.aperture===n&&g.project===o&&st(m[0],i[0])&&st(m[1],i[1])&&st(m[2],i[2])&&V(g.building)===c)break}return this.lastBuilding=l,this.lastOwner=h,this.last=u,u}}function Ts(e,t,a,s,n,r=!1){let o;const l=!!ht(s.look?.frame.palette).organicInk;for(let i=t;i<a;i++){const f=e.list[i];if(!f)continue;o?.building!==f.building&&(o=lo(f.building,s));const h=(i+(r?i&-1024:0))*4;if(r){const m=h+_a*4;n[m]=o.inset?.[0]??0,n[m+1]=o.inset?.[1]??0,n[m+2]=o.inset?.[2]??0}if(o.house&&!o.crafted&&!o.fittings&&dt(f.raw)){n[h+3]=-1;continue}const c=co(o,f,f.raw,f.aperture,s);let d=-(f.normal[0]+f.normal[1])*.4,u=o.snow*f.share/8;if(s.sun&&u){d=Wo(f.normal,s.sun)-1;const m=/^city3d:cover:([a-z]+)/.exec(f.raw)?.[1];u=o.snow*Kt(f.normal,d,Xt(f.building.function,f.building.historicalCondition),m)}const b=f.project&&u<.4,g=b&&u?Zt(c.color,u,d,c.townRoof&&s.look.frame.night?Qt:eo(s.look?.frame.palette??s.appearance.palette)):c.color;n[h]=g[0],n[h+1]=g[1],n[h+2]=g[2],n[h+3]=(u>0&&!b?ro(u):0)+16*no(fo(s,o,f.surface,c.cls),c.townRoof?.gain)+(!l&&/^city3d:tree:/.test(f.raw)?Ka:0)}}const Ka=16384,nt=new Float64Array(2),qt=new WeakMap;function xe(e,t,a,s,n,r,o=Aa,l){const i=a.appearance,f=new Map,h=i.roof==="crafted",c=!!i.textured&&!h,d=c?void 0:a.slots,{houseInset:u,roofFittings:b}=ht(a.look?.frame.palette),g=qe(i)?new Map(a.materials.map(x=>[x.id,x.pattern])):void 0,m=[],v=[];for(const x of e){const R=l?l(x):x,w=g&&R.culture?.culture==="wizard-city"&&!V(R)?jt(R):R,k=w.culture?.culture??"",S=ao(w.id),C=(S>>>30)*ve,L=w.programme,E=Ye(w),P=Number.isFinite(E)&&!w.id.startsWith("city3d-")&&!Fe(w),Z=d&&Fe(w)?w.variant_id:"";let X=1,H=0,je=0;if(!d&&u&&P&&!L?.landmark){const[y,Q,,A,D]=mt(w);A>y&&D>Q&&(H=(y+A)/2,je=(Q+D)/2,X-=Math.min(.065,2*u/Math.max(A-y,D-Q)))}const gt=zo([0,0],w.footprint[0]?.outer??[]),fe=P?g:void 0,pt=fe?Ta(w):void 0,Ve=w.historicalCondition,_e=!Ve||Ve==="occupied"||Ve==="underoccupied",vt=P&&!c&&_e?Na(w.function,Te(w),(S>>>8&255)/256,!!L?.landmark):0,yt=No(k),Xe=P&&!c&&_e&&k!=="post-apocalyptic-ruins"?Te(w):0,wt=Xe>13&&!za.test(`${L?.role??""} ${w.function}`),bt=wt?13+(S&1)+(Xe>25?1:0):Xe>0&&(S>>>20&15)<14?11+(S&1):0,ye=wt&&yt;m.length=v.length=0;const go=`${L?.role??""}${L?.landmark?" monument":""}`;let po;const xt=w.id.startsWith("city3d-wall:"),vo=(d||a.roofInk&&i.diagnostic==="none")&&(P||xt&&(d||i.stoneWall)),kt=d?void 0:lo(w,a),yo=(y,Q=0,A=0,D=0)=>{const se=y.material??(y.surface==="roof"?y.materials.cladding:y.materials.coating),we=_e?se:se.replace(/^city3d:wall:lit(?=@|$)/,"city3d:wall:opening"),be=io(we),U=be?we.slice(0,be.index):we;let ne;if(fe&&(U==="city3d:wall:opening"||U==="city3d:wall:lit")&&Math.abs(y.normal[2])<.5*Math.hypot(y.normal[0],y.normal[1],y.normal[2])){const M=(y.ground?.[0]??E)+.3;ne=y.entrance||y.points.some(_=>_[2]<=M)?"door":"window"}let ee;if(d&&P&&!fe&&_e&&i.roof!=="minimal"&&(U==="city3d:wall:opening"||U==="city3d:wall:lit")&&Math.abs(y.normal[2])<.02){let M=1/0,_=-1/0,I=1/0;for(const J of y.points){const j=J[1]*y.normal[0]-J[0]*y.normal[1];j<M&&(M=j),j>_&&(_=j),J[2]<I&&(I=J[2])}const G=Math.hypot(y.normal[0],y.normal[1])||1,$=(M+_)/2,Y=(_-M)/G;if(Y>.45&&Y<3){const J=!!y.entrance||I<=(y.ground?.[0]??E)+.3,j=!J&&ho(po??=Jt(w.id,k),go),et=y.points.map(ge=>ge[1]*y.normal[0]-ge[0]*y.normal[1]>$),Tt=j?oo*Y/G:0;ee={points:j?y.points.map((ge,_t)=>[ge[0]-(et[_t]?1:-1)*Tt*y.normal[1],ge[1]+(et[_t]?1:-1)*Tt*y.normal[0],ge[2]]):y.points,end:et,low:I,style:Co(w.id,J,j)}}}if(ye&&(U==="city3d:wall:opening"||U==="city3d:wall:lit")&&y.points.every(M=>M[2]>E+2.6))return;const bo=P&&(i.roof==="minimal"||i.roof==="flat"&&y.surface==="roof"),Ae=c&&!bo&&!A&&y.surface!=="yard"?Ea(U??(y.surface==="roof"?y.materials.cladding:y.materials.coating)):-1,Ee=ye&&!ne&&y.surface!=="roof"&&Re(U??"")?.[1]==="wall"?0:ne?he("wall",k,ne):fe&&(d||A<.4)&&y.surface!=="yard"?qa(y,U??"",k,fe,L?.role??""):0,xo=Ee&&!ne?Ee+C:Ee,re=Ee&&pt?pt(y,U??"",!!ne):void 0,ie=y.lateral,ko=d&&!s&&U==="city3d:yard:hedge"?17:Z==="yard:wall"?Se.stone:Z==="yard:fence"&&!U.includes("ironwork")?U.endsWith(":wattle")?Se.wattle:Se.wood:-1,Ze=ie?y.normal[2]>.5?Fa:Da:U==="city3d:wall:lit"?Ht:ko;let F,Ie=!1,St,Le,ze,me,Ne=0,Ce=0,Rt=0;if(d)me=d.slot(w,y,ee?Xo:we,ee?ee.style%2?"entry":"light":ne,D,!!re,x),Ne=Q>>3,!re&&y.surface==="roof"&&Math.hypot(y.normal[0],y.normal[1])<.02&&(Ce=gt),Le=Math.max(0,Ze),ze="slot";else{const M=co(kt,y,we,ne,a);F=M.color,St=M.townRoof?.gain,Ie=i.diagnostic==="none"&&(!!i.colors?.building&&y.surface==="roof"||be?.[1].length===6||!!k&&!w.id.startsWith("city3d-"));const _=F;A&&(F=Zt(F,A,-(y.normal[0]+y.normal[1])*.4,M.townRoof&&a.look.frame.night?Qt:eo(a.look?.frame.palette??a.appearance.palette)));const I=A>0&&!c&&!re,G=I?ro(A):0;me=(I?_[0]:F[0])+2*G,Ne=I?_[1]:F[1],Ce=I?_[2]:F[2],Rt=re?Math.round(F[0]*255)<<16|Math.round(F[1]*255)<<8|Math.round(F[2]*255):0,Le=Ze>=0?Ze:fo(a,kt,y.surface,M.cls),ze=c?`${F.join(",")}|${Ae}|${Ie}|${!!A}`:A?"vertex-colour|true":"vertex-colour|false"}const Qe=(1+(no(Le,St)+xo*1024)/32)/(ie?1:Math.hypot(y.normal[0],y.normal[1],y.normal[2])||1);let K=f.get(ze);if(!K){const M=to.layers[Ae]?.mean_rgb,_=M&&Ie&&F?F.map((I,G)=>I/Math.max(.04,M[G]/255)):be?.[1].length===3?[...be[1]].map(I=>parseInt(I,16)/8):[1,1,1];K={batch:{color:c&&F?F:[1,1,1],tint:_,recolored:Ie,vcolor:!c,palette:[],stride:Be,data:new Float32Array(4096)},length:0,seen:a.collectPalette===!1||d?void 0:new Set},f.set(ze,K)}const le=K.batch,z=y.points;if(F&&K.seen&&(A||!K.seen.has(F))){const M=F;A||K.seen.add(M),le.palette.some(_=>_[0]===M[0]&&_[1]===M[1]&&_[2]===M[2])||le.palette.push(M)}if(K.length+z.length*Be>le.data.length){const M=new Float32Array(Math.max(le.data.length*2,K.length+z.length*Be));M.set(le.data.subarray(0,K.length)),le.data=M}const O=le.data;let N=K.length;if((vt||bt)&&!re&&!ie&&Math.abs(y.normal[2])<.3){const M=y.normal,_=Math.hypot(M[0],M[1])||1,I=(z[0][0]*M[0]+z[0][1]*M[1])/_;if(Le===Ht){const G=Ca((z[0][0]+z[1][0]+z[2][0])/3-t[0],(z[0][1]+z[1][1]+z[2][1])/3-t[1],M),$=(Math.min(z[0][2],z[1][2],z[2][2])+Math.max(z[0][2],z[1][2],z[2][2]))/2-E,Y=v.at(-1);Y&&Y.plane===I&&Math.abs(Y.along-G)<1&&Math.abs(Y.height-$)<.2?Y.along=(Y.along+G)/2:v.push({normal:M,plane:I,along:G,height:$})}else if(y.surface==="wall"||Re(U??"")?.[1]==="wall"){let G=1/0,$=-1/0;for(let J=0;J<z.length;J++){const j=((z[J][1]-t[1])*M[0]-(z[J][0]-t[0])*M[1])/_;j<G&&(G=j),j>$&&($=j)}const Y=yt||La.has(Re(U??"")?.[2]??"")?bt:vt;Y&&m.push({batch:le,at:N,normal:M,plane:I,low:G,high:$,level:Y})}}for(let M=0;M<z.length;M++){const _=ee?ee.points[M]:z[M];o(w,E,_[0],_[1],_[2],y.ground?.[M],nt),O[N++]=(X===1?_[0]:H+(_[0]-H)*X)-t[0],O[N++]=nt[0],O[N++]=(X===1?_[1]:je+(_[1]-je)*X)-t[1],O[N++]=(ie?ie[M].x:y.normal[0])*Qe,O[N++]=(ie?0:y.normal[2])*Qe,O[N++]=(ie?ie[M].y:y.normal[1])*Qe;const I=Q&7&~(1<<M);if(c){const[G,$]=$a(_,y.normal,Ae,gt);O[N++]=G,O[N++]=$,O[N++]=Ae+I/8}else if(re){const G=re(_),$=d?me+I/8:Rt;O[N++]=G[0],O[N++]=G[1],O[N++]=re.underEave?-($+1):$}else ee?(O[N++]=me+(ee.end[M]?.5:0),O[N++]=_[2]>ee.low+.01?2:1,O[N++]=Ga+ee.style):(O[N++]=I&1?-me:me,O[N++]=I&2?-Ne:Ne,O[N++]=I&4?-Ce:Ce);O[N++]=nt[1]}K.length=N},Ke=i.style!=="silhouette"&&i.diagnostic==="none"?so(a.snowAltitudes.get(w.id)??w.ground_z_m,i.roofSnow):0,wo=Ke||d?Xt(w.function,w.historicalCondition):0,Mt=(y,Q=0)=>{const A=y.material??y.materials.cladding,se=(Ke||d)&&y.surface==="roof"&&!/^city3d:(wall|tree|road|water)/.test(A)&&!w.id.startsWith("city3d-")&&!((d||b)&&dt(A))?Math.round(Kt(y.normal,-(y.normal[0]+y.normal[1])*.4,wo,/^city3d:cover:([a-z]+)/.exec(A)?.[1])*8):0;yo(y,Q,Ke*se/8,se)},Je=!!fe||!!g&&!V(w)&&!!Vt(w);if(vo){const y=[];At(w,D=>y.push(D),s,n,r,a.yardStrips,Je,!!(d||b)&&P);const Q=()=>sa(y,xt,!!d&&P,!!d&&P);let A;if(d&&!n){let D=qt.get(w);D||qt.set(w,D=new Map);const se=`${s}|${Je}`;A=D.get(se),A||D.set(se,A=Q())}else A=Q();for(let D=0;D<y.length;D++)Mt(y[D],A[D])}else At(w,Mt,s,n,r,a.yardStrips,Je);m.length&&Pa(m,ye?[]:v,s||ye?(S>>>16)%32:void 0,!!fe&&!ye,!!d)}const p=[];for(const{batch:x,length:R}of f.values())R&&(x.data=x.data.slice(0,R),p.push(x));return p}const ke=256,te=4,$t=ke/te,Ja=12,Za=6,Qa=64,rt=[0,0];function es(e,t,a,s,n){const r=Ye(e);if(Number.isFinite(r)){n[0]=(r+Math.min(0,t[2]-r))*s,n[1]=r*s+Math.max(0,t[5]-r);return}n[0]=1/0,n[1]=-1/0;for(let o=0;o<4;o++){const l=a.heightAt(t[o&1?3:0],t[o&2?4:1]);n[0]=Math.min(n[0],l-1),n[1]=Math.max(n[1],l+(t[5]-t[2]))}}class _s{constructor(t,a,s){this.scene=t,this.relief=a,this.exaggeration=s}blocks=[];altitudes=new ts;byKey=new Map;next=0;step(t){const a=this.scene.buildings,s=this.relief,n=this.exaggeration;for(;this.next<a.length;){const r=a[this.next++],o=mt(r),l=(o[0]+o[3])/2,i=(o[1]+o[4])/2,f=Fe(r),h=[Math.floor(l/ke)*ke,Math.floor(i/ke)*ke],c=f?"yard":/^city3d-(wall|bridge|quay|harbour|stairs|canal|canopy|boardwalk):/.exec(r.id)?.[1]??"building",d=`${h}/${c}`;let u=this.byKey.get(d);u||(this.byKey.set(d,u={key:d,origin:h,buildings:[],yard:f,boardwalk:c==="boardwalk",width:0,ground:0,minX:1/0,minY:1/0,maxX:-1/0,maxY:-1/0,low:1/0,high:-1/0,levels:c==="boardwalk"?1:3,cells:new Int32Array(te*te+1),cellOf:[]}),this.blocks.push(u)),u.buildings.push(r),u.cellOf.push(Math.min(te-1,Math.floor((l-h[0])/$t))+te*Math.min(te-1,Math.floor((i-h[1])/$t))),this.altitudes.add(r);const b=ft(r),g=b?Za:Math.min(o[3]-o[0],o[4]-o[1])/Math.sqrt(os(r)),m=f?1:b?.25:Math.max(.25,g*Math.min(Ja,Math.max(o[3]-o[0],o[4]-o[1])));if(u.width+=(f?1:Math.max(1,g))*m,u.ground+=m,u.minX=Math.min(u.minX,o[0]),u.minY=Math.min(u.minY,o[1]),u.maxX=Math.max(u.maxX,o[3]),u.maxY=Math.max(u.maxY,o[4]),es(r,o,s,n,rt),u.low=Math.min(u.low,rt[0]),u.high=Math.max(u.high,rt[1]),this.next%Qa===0&&performance.now()>t)return!1}if(this.next===a.length){if(performance.now()>t)return!1;for(const r of this.blocks){r.width/=r.ground;const o=r.cellOf,l=r.cells,i=new Array(o.length);for(const h of o)l[h+1]++;for(let h=0;h<te*te;h++)l[h+1]+=l[h];const f=l.slice(0,te*te);for(let h=0;h<o.length;h++)i[f[o[h]]++]=r.buildings[h];for(let h=0;h<i.length;h++)r.buildings[h]=i[h];r.cellOf=void 0}this.next++}return!0}}function As(e,t,a){const s=t>0?1/t:1;return(n,r,o,l,i,f,h)=>{if(f===void 0&&Number.isFinite(r)){h[0]=i>=r?i-r:(i-r)*t,h[1]=r*t;return}a?.(o,l);const c=e.groundAt?e.groundAt(o,l):e.heightAt(o,l);h[0]=i-(f??c*s),h[1]=c}}class ts{towns=new Map;owners=new Map;add(t){const a=t.parcel_id?.split("/")[0],s=a?.startsWith("layout-")?a:t.id;let n=this.towns.get(s);n||this.towns.set(s,n={sum:0,count:0}),Number.isFinite(t.ground_z_m)&&(n.sum+=t.ground_z_m,n.count++),this.owners.set(t.id,s)}get(t){const a=this.owners.get(t),s=a===void 0?void 0:this.towns.get(a);return s?s.count?qo(s.sum/s.count):0:void 0}}function Es(e,t,a,s,n){return{appearance:{...t,textured:!1,ambience:void 0,lightsOn:void 0},materials:e.materials??[],collectPalette:!1,planRoofs:!!s,roofInk:!!n||!!t.edges,yardStrips:!0,snowAltitudes:a,look:s,slots:n}}const Is=e=>e.roof==="minimal"?"boxes":qe(e)?"crafted":"massing";function Ls(e,t,a,s,n,r){a.slots?.at(t);const o=e.buildings.slice(n,r).filter(m=>t===0||!m.id.startsWith("city3d-stairs"));if(e.yard)return it(xe(o,e.origin,a,t>0,void 0,t,s).map(m=>m.data));const l=qe(a.appearance),i=m=>V(m)?m:Yo(m,l);if(t!==pe)return it(xe(o,e.origin,a,t>0,void 0,void 0,s,t>0?i:void 0).map(m=>m.data));const f=a.appearance.roof==="minimal",h=m=>f?m.id.startsWith("city3d-wall:")||m.id.startsWith("city3d-")&&Yt(m):Yt(m),c=o.filter(h),d=c.length?o.filter(m=>!h(m)):o,u=c.filter(ft),b=u.length?c.filter(m=>!ft(m)):c,g=[...xe(d,e.origin,a,!0,void 0,void 0,s,m=>as(m,f)),...u.length?xe(u,e.origin,a,!0,void 0,void 0,s):[],...b.length?xe(b,e.origin,a,!1,void 0,void 0,s,f?void 0:i):[]];return it(g.map(m=>m.data))}function it(e){if(e.length===1)return e[0];let t=0;for(const n of e)t+=n.length;const a=new Float32Array(t);let s=0;for(const n of e)a.set(n,s),s+=n.length;return a}const pe=2,We=e=>e.levels,os=e=>V(e)?1:Math.max(1,e.volumes.reduce((t,a)=>t+(a.displayTree?1:0),0)),ft=e=>e.id.startsWith("city3d-canopy:"),Yt=e=>!V(e)&&e.volumes.some(t=>t.envelope==="open");function as(e,t=!1){if(!Number.isFinite(Ye(e))||t&&e.id.startsWith("city3d-"))return e;const a=t||!e.roof_footprint.length?e.footprint:e.roof_footprint;if(V(e))return a===e.roof_footprint?e:{...e,roof_footprint:a};if(!e.volumes.length)return e;const s=t?Uo(e):void 0;if(s)return s;const n=[...e.volumes.map(o=>o.foundation),...e.structural_foundations??[]].reduce((o,l)=>l?Math.min(o,l.z_min_m):o,e.ground_z_m);return{...e,...{base_z_m:n},roof_footprint:a,projection:"native-building-visual-1",height_m:Te(e),materials:e.volumes[0].materials,volumes:void 0,structural_features:void 0,structural_foundations:void 0}}const Ue=[10,6,3],ss=[4,1.5,0],De=(e,t)=>Math.max(Ue[e]/t,Math.min(Ue[e],ss[e])),mo=.15,ns=2;function zs(e,t){return t[0]=mo/e,t[1]=ns*t[0],t}const Ns=9;function rs(e,t,a=0,s=1/0,n=1){const r=We(e);if(t*n<mo*(a===r?1.15:1))return r;const o=s<(a===0?.85:1)?1:0;return Math.max(o,$o(t,a))}function is(e,t,a=!1,s=1,n=!1){const r=We(e);if(e.yard)return rs(e,t,0,1/0,s);if(e.boardwalk)return n||s>=Me||t*s>=3?0:r;for(let o=a==="overview"?1:a?pe:0;o<Ue.length;o++)if(t>=De(o,s))return o;return n||s>=Me?pe:r}const Ge=.2;function Cs(e,t,a,s=!1,n=1,r=!1){const o=is(e,t,s,n,r);if(a<0||a===o||e.yard)return o;if(e.boardwalk){const u=3*(a===0?1-Ge:1+Ge);return r||n>=Me||t*n>=u?0:We(e)}const l=We(e),i=s==="overview"?1:s?pe:0,f=1-Ge,h=1+Ge;if(a===l)return o!==l&&!r&&n<Me&&t<De(pe,n)*h?l:o;if(a<i||a>=Ue.length)return o;const c=a===i||t<De(a-1,n)*h,d=t>=De(a,n)*f||a===pe&&(r||n>=Me);return c&&d?a:o}const Ps=(e,t)=>e==="minimal"||(t?e==="flat"||e==="crafted"?"overview":!0:!1),ls=`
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
  vec3 tone=vec3(1.+.037*patchTone+.045*fleck+(fibre?.105:.029)*streak);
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
    rgb=mix(rgb,olive,nearWeight*.78*moss);
  }
  return rgb*mix(vec3(1.),tone,nearWeight);
}
`,cs=`
float baseOcclusion(vec3 normal,vec3 p){
  if(abs(normalize(normal).y)>.5||p.y<-1000.)return 1.;
  return mix(.72,1.,smoothstep(0.,2.4,p.y));
}
uniform int uNight;
${Zo}
${jo}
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
`,fs=`
float grainHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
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
  float keepRow=grainKeep(cw.y,fp),keepColumn=grainKeep(cw.x,fp);
  float g=-k.x*grainJoint(f.y,cw.z)*keepRow-k.y*grainJoint(f.x,cw.w)*keepColumn;
  g+=k.z*(grainHash(floor(u)+cls*17.)*2.-1.)*min(keepRow,keepColumn);
  g+=k.w*grainNoise(q/run+cls)*grainKeep(min(run.x,run.y),fp);
  // Two octaves around six pixels, cross-faded: the tone of groups of units, as fine as the pixel at every distance.
  float level=log2(max(fp,.002)*6.),lo=floor(level);vec2 s=q/w.yz;
  g+=w.x*(1.-min(keepRow,keepColumn))*(1.-smoothstep(.5,1.,fp))*mix(grainNoise(s*exp2(-lo)+cls*3.7),grainNoise(s*exp2(-lo-1.)+cls*9.1),level-lo);
  // From the street, the joints of masonry and boards are plain to see, and the posts, rails and braces of a frame are dark.
  if((c>20&&c<24)||c==29)g*=1.+.9*(1.-smoothstep(.03,.15,fp));
  if(masonry&&close>0.){
    // Recessed mortar with an irregular arris. A cut at the top of a stone
    // exposes a sunward bevel, the underside remains in ambient shade.
    bool rough=c==23||c==27;
    float chip=max(0.,grainNoise(q*19.)-.24)*grainKeep(.065,fp);
    float radius=(c==22?.005:rough?.012:.007)+chip*(rough?.024:.008);
    vec2 edge=min(f,1.-f)*cw.xy;
    float dist=min(edge.x,edge.y),aa=max(.002,.38*fp);
    float joint=1.-smoothstep(radius-aa,radius+aa,dist);
    float lip=1.-smoothstep(0.,(rough?.017:.008)+aa,abs(dist-radius));
    vec3 sun=roofSunDirection();
    float side=edge.x<edge.y?dot(sun.xz,vec2(-d.y,d.x))*sign(f.x-.5):sun.y*sign(f.y-.5);
    float strength=close*min(keepColumn,keepRow);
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
`,hs=`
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
`,Os=`
  extra=vec3(0.);
  if(houseLayer<.5){extra=floor(base*.5);base-=2.*extra;}`,ds=`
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
`,us=`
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
`,Gs=`#version 300 es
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
uniform float uRise,uStand;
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
flat out float houseLayer; flat out vec3 extra;
out vec3 houseUv;
out vec3 roofEdge;
flat out int roofSeams;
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
  n=normalize(normal);
  float code=floor((length(normal)-1.)*32.+.5);
  houseLayer=floor(code/1024.);code-=houseLayer*1024.;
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
    float style=a.z-64.,leaf=style>31.5?${oo.toFixed(3)}:0.;
    extra=vec3(0.,0.,lookCode>.5?a.z:0.);
    houseUv=vec3(fract(a.x)>.25?1.+leaf:-leaf,a.y-1.,100.);
    flatCoverDirection=0.;
    if(code<31.5)code=0.;
  }
  float painted=floor(code/64.);
  materialClass=code-64.*painted;townGain=painted/15.;
  bool roof=materialClass>=35.;
  roofSeams=roof&&!swatch?(int(a.y)&7):-1;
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
  gl_Position=uProjection*vec4(world,1.);
  // Orthographic plan pixels ignore height; the depth buffer still chooses the uppermost roof.
  if(uTop) gl_Position.z=clamp(-(seat+place.y)*.00001,-.95,.95);
  // Lying flat among standing trees (treesLayer.ts LEAST_STAND), a gate's roof, its vault and the wall walk would share one depth: it is read as if they stood a little.
  else if(uStand<.05){
    vec4 lifted=uProjection*vec4(world.xy,world.z+place.y*(.05-uStand),1.);
    gl_Position.z=lifted.z/lifted.w*gl_Position.w;
  }
}`,Bs=`#version 300 es
precision highp float;
precision highp int;
in vec3 n; in vec3 base; in vec3 facadePosition; in vec3 grainPosition; flat in float materialClass; flat in float townGain; in float vDistance;
flat in float flatCoverDirection;
flat in float houseLayer; flat in vec3 extra;
in vec3 houseUv;
flat in float planGrainFade;
in vec3 roofEdge; flat in int roofSeams;
uniform float uRoofInkDpr; uniform vec4 uRoofInk; uniform vec3 uRoofInkWidth;
uniform vec3 uHouseShadow;
// Haze distance (m) and share; haze colour.
uniform vec2 uAir;
uniform vec3 uHaze;
out vec4 color;
${cs}
${fs}
${hs}
${ds}
${Vo}
${Sa}
${us}
${ls}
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
  float buds=grainNoise((a+b)*7.3)*grainKeep(.105,fp);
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
  if(planGrainFade< -1.5&&fp<.14)rgb=hedgeFoliage(base,grainPosition,N,fp);
  else if(houseLayer>.5)rgb=houseSurface(base,houseLayer,N,grainPosition,houseUv);
  else if(townGain>0.&&cls>.5&&cls<18.5)rgb=coverGrainMarks(base,cls,N,grainPosition,townGain,flatCoverDirection);
  else rgb=materialGrain(base,cls,N,grainPosition,fp);
  if(fp<.14&&cls>.5&&cls<30.5&&!front&&planGrainFade> -1.5)
    rgb=streetSurface(rgb,base,int(cls+.5),N,grainPosition,fp,houseLayer>.5,townGain,flatCoverDirection);
  rgb=mix(rgb,base,planGrainFade<0.?smoothstep(.035,.14,fp):planGrainFade);
  if(front){vec4 opening=openingFront(base,houseUv.xy,extra.z-64.);rgb=mix(opening.rgb,mix(uJoineryInk.rgb,uJoineryPaper,min(1.,1.15*dot(opening.rgb,vec3(.3,.59,.11)))),uJoineryInk.a);lit=lit&&opening.a>.5;}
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
    rgb=buildingNight(rgb*light*baseOcclusion(n,facadePosition),facadePosition,lit,wallGlow(extra,N,grainPosition,facadePosition.y,fp))+cityWindows(extra,cls,N,grainPosition,facadePosition.y,fp);
  }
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
}`;class Ds{constructor(t){this.gl=t}blocks=[];coming=[];bytes=0;source;templates=new Map;set(t){t!==this.source&&(this.release(this.coming),this.coming=[],t||(this.release(this.blocks),this.blocks=[]),this.source=t,this.pending=!!t?.blocks.length)}matches(t){return this.source===t}pending=!1;step(t,a){const s=this.source;if(!s||!this.pending)return;const n=this.gl,r=It(!0,s.light),o=It(!1,s.light);n.bindVertexArray(null);const l=(c,d=n.ARRAY_BUFFER)=>{const u=n.createBuffer();return n.bindBuffer(d,u),a?.(),n.bufferData(d,c,n.STATIC_DRAW),this.bytes+=c.byteLength,u};for(const c of[r,o])this.templates.has(c)||this.templates.set(c,{vertices:l(c.vertices),indices:l(c.indices,n.ELEMENT_ARRAY_BUFFER)});const i=this.templates.get(r),f=this.templates.get(o),h=(c,d,u)=>{const b=n.createVertexArray();n.bindVertexArray(b),n.bindBuffer(n.ARRAY_BUFFER,c.vertices),n.bindBuffer(n.ELEMENT_ARRAY_BUFFER,c.indices);for(let m=0;m<4;m++)n.enableVertexAttribArray(m),n.vertexAttribPointer(m,4,n.FLOAT,!1,Qo*4,m*16);const g=l(u);for(let m=0;m<3;m++){const v=5+m;n.enableVertexAttribArray(v),n.vertexAttribPointer(v,4,n.FLOAT,!1,Lt*4,m*16),n.vertexAttribDivisor(v,1)}return{buffer:g,vao:b,indices:d.indices.length,count:u.length/Lt}};do{const c=s.blocks[this.coming.length];this.coming.push({block:c,trunks:h(i,r,c.trunks),lobes:c.lobes.length?h(f,o,c.lobes):void 0})}while(this.coming.length<s.blocks.length&&performance.now()<t);this.coming.length===s.blocks.length&&(this.release(this.blocks),this.blocks=this.coming,this.coming=[],this.pending=!1),n.bindVertexArray(null),n.bindBuffer(n.ARRAY_BUFFER,null),n.bindBuffer(n.ELEMENT_ARRAY_BUFFER,null)}draw(t){const a=this.gl;a.bindVertexArray(t.trunks.vao),a.drawElementsInstanced(a.TRIANGLES,t.trunks.indices,a.UNSIGNED_SHORT,0,t.trunks.count);let s=t.trunks.indices*t.trunks.count/3;const n=t.lobes;return n&&(a.bindVertexArray(n.vao),a.drawElementsInstanced(a.TRIANGLES,n.indices,a.UNSIGNED_SHORT,0,n.count),s+=n.indices*n.count/3),s}release(t){const a=this.gl;for(const{block:s,trunks:n,lobes:r}of t)a.deleteVertexArray(n.vao),a.deleteBuffer(n.buffer),this.bytes-=s.trunks.byteLength,r&&(a.deleteVertexArray(r.vao),a.deleteBuffer(r.buffer),this.bytes-=s.lobes.byteLength)}drop(t=!1){if(t||this.set(void 0),this.blocks=[],this.coming=[],this.source=void 0,this.pending=!1,!t)for(const{vertices:a,indices:s}of this.templates.values())this.gl.deleteBuffer(a),this.gl.deleteBuffer(s);this.templates.clear(),this.bytes=0}}export{$t as A,cs as B,xs as C,Os as F,Ds as G,Ms as H,_a as L,us as R,Bs as W,Ns as Y,xe as a,mt as b,as as c,fs as d,ds as e,Sa as f,Ss as g,es as h,Ye as i,Be as j,ke as k,Ls as l,te as m,ks as n,Gs as o,Is as p,Rs as q,_s as r,Ts as s,Ps as t,We as u,Es as v,As as w,rs as x,zs as y,Cs as z};
