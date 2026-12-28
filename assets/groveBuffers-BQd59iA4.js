import{c4 as To,c5 as _o,c6 as Ao,c7 as Eo,c8 as Io,c9 as Lo,ca as lt,cb as Co,bd as J,cc as jt,i as Ae,cd as Vt,bb as $e,F as dt,ce as zo,cf as No,cg as Kt,ag as It,ch as Jt,ci as Zt,cj as Po,ck as Qt,cl as eo,cm as to,bm as oo,cn as ao,co as Oo,cp as Bo,cq as Lt,cr as Go,cs as Do,ct as Wo,cu as Ho,cv as Fo,cw as Uo,cx as qo,cy as $o,cz as Yo,bh as Xo,cA as jo,cB as Vo,cC as Ko,cD as Jo,cE as Ct,cF as Zo,cG as zt}from"./main-BaoUDYvv.js";import{c as ut,ag as no,ah as Qo,ai as ea}from"./cityEmbedInput-CJoYY5Al.js";import{a4 as so}from"./mapLabels-DWgmSS4J.js";import{V as Te}from"./viewDepth-V9ugwMiz.js";import{g as ta}from"./volumes-D8tf2YL7.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const oa=.1,mt=e=>/^city3d:detail:(?:chimney|flue|flashing|skylight|plant)(?:$|[-@])/.test(e);function aa({normal:e,points:t}){if(e[2]<.999*Math.hypot(...e))return!1;const[a,n,s]=t;return Math.abs((n[0]-a[0])*(s[1]-a[1])-(s[0]-a[0])*(n[1]-a[1]))/2>=oa}const na=/^city3d:tree:|^city3d:cover:(?:cuticle|pores|fungal)|^city3d:detail:lamella/,sa=.5;function ra(e,t=!1,a=!1,n=!1){const s=new Uint8Array(e.length),r=n?new Uint8Array(e.length):void 0,o=new Map;for(let l=0;l<e.length;l++){const{surface:i,normal:c,points:f,material:h,materials:u,hiddenEdge:d,roofInk:y}=e[l],g=h??u.cladding;if(i!=="roof"||c[2]<=.001||(n?/^city3d:(road|water)/:/^city3d:(tree|road|water)/).test(g)||/^city3d:detail:stone-wall-/.test(g)||!t&&g.startsWith("city3d:wall")&&!aa(e[l]))continue;r&&na.test(g)&&(r[l]=1);const m=f.map(v=>v.map(x=>Math.round(x*1e3)).join(",")),p=Math.hypot(...c);s[l]=y??7;for(let v=0;v<3;v++){const x=(v+1)%3,S=1<<v;if(x===d){s[l]&=~S;continue}const w=m[x],k=m[(v+2)%3],R=w<k?`${w}|${k}`:`${k}|${w}`,A=o.get(R);if(!A){o.set(R,{face:l,bit:S});continue}const C=e[A.face].normal,I=(c[0]*C[0]+c[1]*C[1]+c[2]*C[2])/(p*Math.hypot(...C));t||c===C||I>=.99999||r?.[l]&&r[A.face]&&I>=sa?(s[A.face]&=~(A.bit|A.bit<<3),s[l]&=~(S|S<<3)):a&&(s[A.face]|=(s[A.face]&A.bit)<<3,s[l]|=(s[l]&S)<<3)}}return s}const Nn=5,Nt=new WeakMap;function ia(e,t){let a=Nt.get(e);if(!a){const n=[1/0,1/0,1/0,-1/0,-1/0,-1/0],s=(r,o,l)=>{n[0]=Math.min(n[0],r),n[1]=Math.min(n[1],o),n[2]=Math.min(n[2],l),n[3]=Math.max(n[3],r),n[4]=Math.max(n[4],o),n[5]=Math.max(n[5],l)};if(e.culture?.culture==="myconid-colony")for(const r of e.volumes){const o=To(r,"myconid-colony");if(o!==r.roof_mesh)for(const l of o.faces)for(const i of l.vertices){const c=o.vertices[i];s(c.x,c.y,c.z)}}for(const[r,o]of _o(e)??[])if(r===o.volume)for(const l of o.mesh.vertices)s(l.x,l.y,l.z);for(const r of Ao(e)?.mesh.vertices??[])s(r.x,r.y,r.z);for(const r of Eo(e)?.mesh.vertices??[])s(r.x,r.y,r.z);for(const r of Io(e)?.mesh.vertices??[])s(r.x,r.y,r.z);for(const r of e.volumes)Lo(e,r,o=>{for(const l of o.points)s(...l)});Nt.set(e,n),a=n}for(let n=0;n<3;n++)t[n]=Math.min(t[n],a[n]),t[n+3]=Math.max(t[n+3],a[n+3])}const la={stone:"rubble",ashlar:"ashlar",coral:"coral",earth:"earth",plaster:"lime",brick:"brick",timber:"boards",wood:"boards",wattle:"wattle",bamboo:"bamboo",hide:"hide",felt:"felt",trunk:"treeBark",steel:"steel",glass:"glass",concrete:"concrete",snow:"snow",door:"door",window:"window"},ro=new Map;function z(e,t){for(const a of e.split(" "))ro.set(a,t)}z("indian-temple dravidian-temple south-asian-metropolis",{rubble:"coursedStone",brick:"handBrick"});z("rajput-fort",{rubble:"sandstone",brick:"handBrick"});z("mongol-ordu nomad-camp",{hide:"felt"});z("tibetan-monastery himalayan-terraces",{rubble:"slate",lime:"whitewash"});z("elven",{boards:"treeBark"});z("native-iroquoian",{boards:"barkSheets"});z("myconid-colony biopunk-organic-city",{boards:"stem",wattle:"stem",lime:"stem"});z("merfolk-tidal swahili-stone-town",{rubble:"coral",lime:"whitewash"});z("wizard-city necropolis dwarven",{rubble:"ashlar"});z("inca giant-hold",{rubble:"cyclopean"});z("duergar-hold",{rubble:"slate",steel:"iron"});z("drow-enclave",{rubble:"obsidian"});z("medina persian al-andalus hadhrami-tower roman-core byzantine-greek",{lime:"whitewash",brick:"handBrick"});z("sahel ksar-oasis hausa-kano native-pueblo egyptian-planned",{earth:"clay"});z("european-organic bastide halfling garden-city",{lime:"timberInfill"});z("newar ottoman chinese korean japanese-jokamachi vietnamese-citadel javanese-courts",{boards:"oiledWood",brick:"handBrick"});z("norse-ringfort barbarian-norse slavic-gord russian-kremlin",{boards:"logs"});z("goblin-warren orcish lizardfolk-swamp",{boards:"salvagedWood"});z("industrial-victorian hanseatic flemish-cloth-town italian-comune",{brick:"handBrick"});z("dystopian-brutalism modernist-functionalist",{concrete:"boardConcrete",door:"metalDoor",window:"metalWindow"});z("dieselpunk post-apocalyptic-ruins",{boards:"salvagedWood",steel:"iron",door:"metalDoor",window:"metalWindow"});z("cyberpunk futuristic-space-colony corporate-arcology atompunk-retrofuturist solarpunk global-high-rise gulf-contemporary chinese-megacity korean-high-rise japanese-contemporary",{steel:"enamel",door:"metalDoor",window:"metalWindow"});function io(e,t){const a=la[t]??"lime";return ro.get(e)?.[a]??a}function ca(e){let t=e+1>>>0;const a=()=>(t=Math.imul(t,1664525)+1013904223>>>0)/4294967296,n=Float32Array.from({length:256*256},()=>a()*2-1),s=(o,l,i=0)=>n[((l+37*i&255)<<8)+(o+61*i&255)];return{rand:a,cell:s,noise:(o,l,i,c,f=0)=>{const h=o*i,u=l*c,d=Math.floor(h),y=Math.floor(u);let g=h-d,m=u-y;g*=g*(3-2*g),m*=m*(3-2*m);const p=d&i-1,v=d+1&i-1,x=y&c-1,S=y+1&c-1,w=s(p,x,f)*(1-g)+s(v,x,f)*g,k=s(p,S,f)*(1-g)+s(v,S,f)*g;return w+(k-w)*m}}}const ct=e=>e-Math.floor(e),B=e=>Math.max(0,Math.min(1,e)),ee=e=>Math.min(ct(e),1-ct(e));function fa(e,t){const a=e==="brick"||e==="handBrick",n=e==="coursedStone",s=n||e==="rubble"||e==="slate"||e==="coral",r=a?36:e==="slate"?18:s?12:8,o=a?13:s?6:4,l=e==="handBrick";return(i,c,f)=>{const h=c+(s?.011:.0016)*t.noise(i,c,8,8,1),u=Math.floor(h*r),d=(u%r+r)%r,y=s?.048*t.noise(i,c,8,16,4):0,g=o*(l&&d%4===3?2:1),m=d%2*.5+(s?t.cell(1,d,9)*.26:0),p=(i+y)*g+m,v=Math.floor(p),x=t.cell((v%g+g)%g,d,3),S=Math.min(ee(p)/g,ee(h*r)/r),w=B(1-S/(a?.0023:.0038)),k=B(1-S/(s?.011:.005));if(a&&(f.r+=x*5,f.b-=x*6),n||e==="sandstone"){const A=t.noise(i,c,4,32,7);return f.r+=x*3,f.b-=x*2,209+x*6+A*5+f.cloud*5+f.speckle*3-w*13-k*3}if(e==="coral"){const A=B((t.noise(i,c,64,64,2)-.38)*3);return f.r+=3*A,f.b-=2*A,211+f.cloud*6+x*3-w*9-k*3-A*12+f.speckle*5}const R=e==="ashlar"?B((t.noise(i,c,16,16,4)+x*.18)*1.8)*3.6*Math.sin(2*Math.PI*(96*i+(x>0?48:-48)*c+x)):0;return 212+x*(a?10:7)+f.cloud*7+f.speckle*4+R-w*(e==="snow"?6:18)-k*(s?9:4)}}function ha(e){return(t,a,n)=>{const s=3*t+.032*e.noise(t,a,16,8,5),r=5*a+.023*n.cloud,o=Math.floor(s),l=Math.floor(r);let i=10,c=10,f=0;for(let u=l-1;u<=l+1;u++)for(let d=o-1;d<=o+1;d++){const y=(d+6)%3,g=(u+10)%5,m=d+.5+.33*e.cell(y,g,1)-s,p=u+.5+.29*e.cell(y,g,2)-r,v=m*m+p*p;v<i?(c=i,i=v,f=e.cell(y,g,0)):v<c&&(c=v)}const h=c-i;return 211+f*8+n.cloud*8+n.speckle*5-B(1-h/.065)*20-B(1-h/.16)*5}}function da(e,t){const a=e==="logs",n=e==="treeBark"||e==="barkSheets",s=a?11:e==="door"?19:n?4:15;return(r,o,l)=>{const i=a?o:r,c=a?r:o,f=t.noise(i,c,8,2,1),h=t.noise(i,c,16,4,7),u=i+f*(n?.028:.007)+h*(n?.009:.002),d=t.noise(u,c,64,4,9)*.67+t.noise(u,c,128,8,2)*.33;if(n){const S=B((d-.07)*2.3);let w=0;if(e==="barkSheets"){const k=i*4+h*.14,R=(Math.floor(k)+4)%4,A=2*c+t.cell(R,1,2)*.46+.026*f;w=Math.max(B(1-ee(k)*48),B(1-ee(A)*65))}return l.r+=3*f,l.g+=1,l.b-=3*f,210+l.cloud*10+f*9+d*6-S*26-w*12+l.speckle*5}const y=i*s,g=Math.floor(y)%s,m=B(1-ee(y)*(a?11:19)),p=t.cell(g,3,1);l.r+=p*3+2,l.b-=p*5+3;const v=a?8*Math.cos((ct(y)-.4)*2*Math.PI):0,x=e==="salvagedWood"?18:e==="oiledWood"?8:12;return 210+v+d*x+p*7+l.cloud*6+l.speckle*3-m*(e==="door"?36:22)}}function ua(e,t){const a=e==="whitewash"||e==="lime"||e==="timberInfill";return(n,s,r)=>{const o=t.noise(n,s+.012*r.cloud,16,32,3),l=t.noise(n,s,8,4,5),i=Math.max(0,l*.65+r.cloud*.65-.16);if(r.r+=(a?2:5)*o,r.b-=(a?2:4)*o,e==="timberInfill"){const f=ee(n*2+o*.004);if(f<.031)return r.r+=8,r.b-=9,136+t.noise(n,s,128,4,2)*13+B(f/.007)*7}const c=a?0:Math.max(0,r.speckle-.35)*(e==="clay"?6:14);return(e==="whitewash"?217:211)+r.cloud*7+o*(a?4:7)+i*12+r.speckle*4-c}}function ma(e,t){const a=e==="felt";return(n,s,r)=>{const o=t.noise(n,s,4,2,3),l=t.noise(n+.022*o,s,16,4,1),i=t.noise(n+.031*r.cloud,s,64,32,2),c=ee(2*n+.06*o),f=B(1-c/.016),h=Math.exp(-c*c*390),u=a?i*7+r.speckle*6:i*3+r.speckle*3;return r.r+=2+o*2,r.b-=3+o*2,212+r.cloud*9+l*6+u-f*11-h*4}}function ga(e,t){return(a,n,s)=>{const r=a+.031*t.noise(a,n,4,2,4)+.008*s.cloud,o=t.noise(r,n,32,4,3)+.4*t.noise(r,n,64,8,1);if(e==="obsidian"){const c=B((Math.abs(o)-.56)*3);return s.b+=6*c,s.r+=3*c,208+s.cloud*10+c*12+s.speckle*4}const l=B((-s.cloud-.21)*1.9);s.r+=l*6,s.g-=l*4,s.b+=l*3;const i=t.noise(r+o*.003,n,128,8,7);return 213+s.cloud*8+o*9+i*(3+l*4)+s.speckle*3-l*9}}function pa(e,t){return(a,n,s)=>{const r=n+.002*t.noise(a,n,8,16,1),o=e==="bamboo"?48:62,l=r*o,i=Math.floor(n*o)+Math.floor(a*16),c=e==="wattle"?B(1-ee(a*16+.012*s.cloud)*26)*(i&1?8:-8):0;return 213+s.cloud*6+s.speckle*4+4*Math.sin(l*2*Math.PI)-15*B(1-ee(l)*10)+c}}function va(e,t){const a=e==="glass"||e==="window"||e==="metalWindow",n=e==="concrete"||e==="boardConcrete",s=e==="window"?12:e==="metalWindow"?4:e==="glass"?3:e==="metalDoor"?4:2,r=e==="window"?10:e==="metalWindow"?5:2;return(o,l,i)=>{const c=o*s,f=l*r,h=Math.floor(c),u=Math.floor(f),d=t.cell(h,u,1),y=Math.min(ee(c)/s,ee(f)/r);if(a){const x=t.noise(o+.015*d,l,2,4,3),S=B(1-y/(e==="window"?.0048:.007));return i.r-=8+x*5,i.b+=8,i.g+=2,210+x*20+d*8-S*49+i.speckle}const g=B(1-y/(n?.003:.004)),m=t.noise(o,l,64,4,5),p=e==="boardConcrete"?4*m-5*B(1-ee(o*18)*14):0,v=e==="iron"?B((.42-y*25)*(i.cloud+.8)):0;return i.r+=v*20,i.g-=v*5,i.b-=v*15,e==="enamel"&&(i.g+=2,i.b+=4),211+i.cloud*(n?7:3)+d*4+p-g*16+i.speckle*(n?5:2)}}function ya(e,t){switch(e){case"brick":case"handBrick":case"coursedStone":case"sandstone":case"rubble":case"ashlar":case"slate":case"snow":case"coral":return fa(e,t);case"cyclopean":return ha(t);case"boards":case"logs":case"oiledWood":case"salvagedWood":case"door":case"treeBark":case"barkSheets":return da(e,t);case"felt":case"hide":return ma(e,t);case"wattle":case"bamboo":return pa(e,t);case"stem":case"obsidian":return ga(e,t);case"concrete":case"boardConcrete":case"glass":case"steel":case"iron":case"enamel":case"window":case"metalWindow":case"metalDoor":return va(e,t);default:return ua(e,t)}}function wa(e,t,a,n,s=0){const r=io(a,n);let o=s|0;for(let u=0;u<r.length;u++)o=Math.imul(31,o)+r.charCodeAt(u);const l=ca(o),i=ya(r,l),c=e.createImageData(t,t),f=c.data,h={cloud:0,speckle:0,r:0,g:0,b:0};for(let u=0,d=0;u<t;u++){const y=(u+.5)/t;for(let g=0;g<t;g++,d+=4){const m=(g+.5)/t;h.cloud=.55*l.noise(m,y,4,4)+.29*l.noise(m,y,8,8,1)+.16*l.noise(m,y,16,16,2),h.speckle=(l.rand()-.5)*1.3+l.noise(m,y,64,64,5)*.35,h.r=h.g=h.b=0;const p=i(m,y,h);f[d]=p+h.r,f[d+1]=p+h.g,f[d+2]=p+h.b,f[d+3]=255}}e.putImageData(c,0,0)}const de=256,gt=2*Math.PI,W=e=>`rgb(${Math.round(e)} ${Math.round(e)} ${Math.round(e)})`,Y=(e,t,a,n)=>`rgb(${Math.round(e+t)} ${Math.round(e+a)} ${Math.round(e+n)})`,Fe=(e,t)=>(e%t+t)%t,ba=new Set([...Co,"leaf-scale","obsidian","riveted","service-panel","cassette","glazing","solar","canopy","snow","bitumen","fungal","cuticle","pores","membrane"]),xa=new Set(["indian-temple","dravidian-temple","rajput-fort","south-asian-metropolis"]),Pt={"MAT-TILE-CLAY":"tile","MAT-PLASTER-LIME":"plaster","MAT-SLATE":"slate","MAT-STONE-ASHLAR":"stone","MAT-STONE-DRY":"stone","MAT-STONE-MORTAR":"stone","MAT-BASALT":"stone","MAT-LIMESTONE":"stone","MAT-THATCH":"thatch","MAT-REED":"reed","MAT-PALM":"palm","MAT-BARK":"bark","MAT-BAMBOO":"bamboo","MAT-WOOD-SHINGLES":"shingle","MAT-FELT":"felt","MAT-HIDE":"hide","MAT-TURF":"turf","MAT-MUD-PLASTER":"earth"};function Ot(e,t){const a=Math.abs(e[2])/(Math.hypot(e[0],e[1],e[2])||1);return a>.995?"terrace":a<.72&&/^(?:worship\.(?:temple|shrine)(?:\.|$)|(?:vimana|gopuram)$)/.test(t)?"tower":"pitch"}function ka(e,t,a="pitch",n){if(t==="cuticle"||t==="pores")return t;const s=Pt[t]??t;if(xa.has(e)){if(s==="tile")return a==="terrace"?"terrace-clay":e==="south-asian-metropolis"?"pressed-clay":"country-clay";if(s==="MAT-BURNT-BRICK")return a==="terrace"?"terrace-clay":"brick-courses";if(s==="stone"||s==="slab")return a==="tower"?"dressed-courses":a==="terrace"?e==="rajput-fort"?"sandstone-flags":"stone-flags":"roof-slabs";if((s==="plaster"||s==="lime")&&a==="terrace")return"lime-terrace"}const r=Pt[t]??n??t,o=/^(?:zinc|metal|lead|bitumen|glass|fungal|snow|ruin)$/.test(r)?r:lt(r,a==="terrace",e)??r;if(["lime","felt","metal","steel","zinc","glass","bitumen","plaster"].includes(o)){if(e==="futuristic-space-colony"||e==="corporate-arcology")return o==="glass"?"glazing":"cassette";if(e==="cyberpunk")return"service-panel";if(e==="solarpunk"&&o!=="plaster")return"solar";if(e==="duergar-hold"||e==="dieselpunk"||e==="dwarven"||e==="gnomish")return"riveted";if(e==="biopunk-organic-city")return"membrane";if(e==="myconid-colony")return"fungal"}if((e==="elven"||e==="merfolk-tidal")&&["tile","slate","shingle","palm"].includes(o))return"leaf-scale";if(e==="drow-enclave"&&["slab","slate","stone","paving"].includes(o))return"obsidian";if(o==="tile")return lt("tile",!1,e)??"tile";switch(o){case"plaster":return"lime";case"lead":case"zinc":case"steel":return"metal";case"glass":return"glazing";case"ruin":case"stone":return"slab";case"wood":return"shingle";case"fabric":return"felt";default:return ba.has(o)?o:""}}function Ye(e){let t=e|0;return()=>(t=Math.imul(t,1664525)+1013904223|0,(t>>>0)/4294967296)}function se(e,t,a,n,s,r){const o=de/t,l=de/a;for(let i=a;i>=-1;i--){const c=Fe(i,a);for(let f=-1;f<=t;f++){const h=Fe(f,t);e.save(),e.translate((f+(n?(c&1)*.5:0))*o,i*l),r(o,l,Ye(s^Math.imul(h+1,1757159915)^Math.imul(c+1,739982445)),h,c),e.restore()}}}function _(e,t,a,n,s,r,o){e.strokeStyle=W(t),e.lineWidth=a,e.beginPath(),e.moveTo(n,s),e.lineTo(r,o),e.stroke()}function Ma(e,t,a){const n=t==="brick-courses",s=n||t==="terrace-clay",r=t==="sandstone-flags",o=n?12:s?10:t==="paving"?6:4,l=n?31:s?12:t==="dressed-courses"?11:t==="roof-slabs"?7:5,i=t==="roof-slabs"?1.2:.55,c=(f,h)=>Ye(a^Math.imul(Fe(f,o)+1,1757159915)^Math.imul(Fe(h,l)+1,739982445))()-.5;se(e,o,l,!0,a,(f,h,u,d,y)=>{const g=c(d,y)*f*.3,m=f+c(d+1,y)*f*.3,p=c(0,y)*h*.22,v=h+c(0,y+1)*h*.22,x=207+(u()-.5)*(s?17:9);if(e.fillStyle=s?Y(x,13,-3,-13):r?Y(x,8,1,-11):Y(x,1,0,-2),e.fillRect(g,p,m-g+.2,v-p+.2),_(e,x-32,i,g+.2,p,g+.2,v),_(e,x-34,i,g,v-.4,m,v-.4),!s)for(let S=0;S<8;S++){const w=g+(m-g)*u(),k=p+(v-p)*u();_(e,x+(u()-.5)*20,.45,w,k,Math.min(m,w+1+u()*3),k+.3)}})}function Sa(e,t,a){se(e,t?12:16,t?8:9,!1,a,(n,s,r,o)=>{const l=204+(r()-.5)*(t?13:22),i=y=>Y(l+y,15,-2,-14);e.translate(0,s*.32*Ye(a^Math.imul(o+1,2246822507))());const c=e.createLinearGradient(0,0,n,0);for(const[y,g]of t?[[0,-19],[.13,5],[.24,2],[.32,-7],[.38,3],[.62,3],[.69,-7],[.77,3],[.9,4],[1,-16]]:[[0,3],[.28,-7],[.54,-2],[.8,6],[1,1]])c.addColorStop(y,i(g));if(e.fillStyle=c,e.fillRect(0,0,n+.2,s+.3),_(e,l-25,.8,n*.05,s-1.4,n*.57,s-.8),t)return;const f=n*(.56+r()*.045),h=n*.98,u=.055*n,d=e.createLinearGradient(f-u,0,h,0);d.addColorStop(0,i(-24)),d.addColorStop(.36,i(14)),d.addColorStop(.62,i(8)),d.addColorStop(1,i(-15)),e.beginPath(),e.moveTo(f,0),e.lineTo(h-u,0),e.lineTo(h,s-1),e.quadraticCurveTo((f+h)/2,s+1.3,f-u,s-.7),e.closePath(),e.fillStyle=d,e.fill(),_(e,l-32,1,f-u,s-.65,h,s-1.05)})}function Ra(e,t){se(e,4,4,!1,t,(a,n,s)=>{for(let r=0;r<5;r++){const o=s()*a,l=s()*n;e.beginPath(),e.moveTo(o,l),e.quadraticCurveTo(o+a*.14,l-n*.1,o+a*.29,l-n*.07),e.strokeStyle=W(205+s()*8),e.lineWidth=.7+s()*1.1,e.stroke()}})}function Ta(e,t,a){const n=t==="shingle",s=t==="leaf-scale",r=t==="slab"||t==="obsidian";se(e,r?6:s?9:13,s?8:12,!0,a,(i,c,f)=>{const h=192+f()*35,u=c+f()*(r?2.4:1.5),d=s?c*.36:t==="tile"?c*.14:f()*1.5,y=.7+f()*.7,g=.45+f()*.45,m=i-.45;e.fillStyle=W(115),e.fillRect(0,0,i,c),e.beginPath(),e.moveTo(g,-.5),e.lineTo(m,-.5),e.lineTo(m,u-d),e.quadraticCurveTo(i*.84,u,i*.5,u+d*.2),e.lineTo(g+i*.09,u-d*.35),e.lineTo(g,u-d-f()*1.6),e.closePath();const p=e.createLinearGradient(0,0,0,u);if(p.addColorStop(0,W(h-18)),p.addColorStop(.35,W(h)),p.addColorStop(.91,W(h+4)),p.addColorStop(1,W(h-18)),e.strokeStyle=W(124),e.lineWidth=y*2,e.stroke(),e.fillStyle=p,e.fill(),e.clip(),t==="tile"&&f()<.34&&(e.fillStyle=f()<.6?"rgba(172,87,42,.21)":"rgba(242,180,110,.19)",e.fillRect(0,0,i,u)),s){e.fillStyle=f()<.27?"rgba(220,188,108,.26)":"rgba(82,159,141,.17)",e.fillRect(0,0,i,u),_(e,h+14,.8,i*.5,1,i*.5,u);for(let v=1;v<=4;v++){const x=v*c/5;_(e,h-15,.7,0,x-4,i*.5,x+3),_(e,h-15,.7,i,x-4,i*.5,x+3)}}else if(n){for(let v=0;v<12;v++){const x=f()*i,S=f()*c;_(e,h+(f()-.54)*54,.3+f()*.8,x,S-c*.65,x+f()*1.5,S+c*.75)}if(f()<.5){const v=i*(.2+.6*f());_(e,h-52,.75,v,u,v+.5,u-c*(.15+f()*.5))}}else if(r||t==="slate"){for(let v=0;v<4;v++){const x=i*f(),S=c*f();_(e,h+(f()-.48)*48,.4+f()*.7,x-i*.2,S+c*.1,x+i*.28,S-c*.08)}t==="obsidian"&&(e.fillStyle=Y(h-20,15,-15,27),e.beginPath(),e.moveTo(i,c*.28),e.lineTo(i,c),e.lineTo(i*.64,c),e.fill(),e.strokeStyle="rgba(225,151,231,.72)",e.lineWidth=.9,e.beginPath(),e.moveTo(i,c*.28),e.lineTo(i*.64,c),e.stroke())}s||_(e,h+15,.8,i*.13,u-1.6,i*(.53+f()*.31),u-1.5)})}function _a(e,t,a){const n=t==="glazed",s=t==="bamboo";se(e,s?25:n?11:10,s?1:8,!1,a,(r,o,l)=>{const i=191+l()*(n?15:32),c=e.createLinearGradient(0,0,r,0);for(const[f,h]of[[0,-39],[.09,-18],[.28,4],[.53,10],[.61,-39],[.69,8],[.76,n?38:27],[.85,7],[1,-39]]){const u=i+h;c.addColorStop(f,n?Y(u,-20+h*.18,7,5+h*.18):s?W(u):Y(u,12,-2,-13))}if(e.fillStyle=c,e.fillRect(0,0,r+.1,o+.1),s){const f=l()*32;for(let h=f;h<o;h+=o/8)_(e,i-33,1.8,.4,h,r-.4,h+.4),_(e,i+18,.7,.6,h+.8,r-.8,h+1.2)}else e.strokeStyle=W(i-52),e.lineWidth=1.45,e.beginPath(),e.moveTo(0,o-1.6),e.quadraticCurveTo(.32*r,o+.8,.61*r,o-1.3),e.quadraticCurveTo(.78*r,o-4.7,r,o-1.6),e.stroke(),_(e,i+20,.6,r*.68,o-2.8,r*.8,o-3.65)})}function Aa(e,t,a){const n=t==="palm",s=t==="reed";se(e,n?10:13,n?6:4,!0,a,(r,o,l)=>{const i=r*(.4+l()*.2),c=(l()-.5)*r*.29,f=o*(.95+l()*.17);for(let h=0;h<(n?34:71);h++){const u=l()-.5,d=i+u*r*1.33,y=f-(n?Math.abs(u)*o*.45:0)+l()*o*.12,g=n?i:d+c+(l()-.5)*3,m=n?Math.abs(u)*-o*.6:-o*l()*.22,p=160+l()*81;_(e,p,n?2.1:s?.65:.9,g,m,d+c,y),_(e,p-32,n?.75:.5,d+c,y-1.3,d+c,y+.25)}n&&_(e,225,1,i,0,i+c,f)})}function Ea(e,t){e.fillStyle=W(147),e.fillRect(0,0,de,de);for(let a=0;a<2;a++)se(e,5,6,!0,t^Math.imul(a,2135587861),(n,s,r)=>{e.translate(n*r(),s*r()),e.rotate(r()*gt);for(let o=0;o<4;o++){e.rotate(.9+r());const l=s*(.55+r()*.44);_(e,151+a*15,1.25,0,0,0,l);for(let i=0;i<5;i++)for(const c of[-1,1]){const f=(i+.7)*l/5,h=(5+r()*5)*(1-.09*i),u=160+a*22+r()*48,d=h*c*.58,y=f+h*.44;e.beginPath(),e.moveTo(0,f),e.quadraticCurveTo(d,f-1.6,h*c,f+h*.65),e.quadraticCurveTo(d,y+3,0,f),e.fillStyle=a?Y(u,4,14,-24):Y(u,-13,7,-6),e.fill(),_(e,u+15,.45,0,f,d,y)}}})}function Ia(e,t){se(e,3,2,!0,t,(a,n,s)=>{const r=199+s()*15;e.fillStyle=Y(r,4,0,-7),e.fillRect(0,0,a,n+.5);for(let o=0;o<65;o++){const l=s()*a,i=s()*n,c=Math.min(n,i+6+s()*50),f=(s()-.5)*3.8;e.beginPath(),e.moveTo(l,i),e.bezierCurveTo(l+f,i+4,l-f,c-5,l+f*.45,c),e.strokeStyle=W(r+(s()-.58)*37),e.lineWidth=.4+s()*1.15,e.stroke()}e.beginPath(),e.moveTo(0,n-1.2);for(let o=1;o<=9;o++)e.lineTo(o*a/9,n-s()*1.8);e.strokeStyle=W(r-25),e.lineWidth=1,e.stroke(),_(e,r-18,.9,.5,n*.15,.8,n)})}function La(e,t,a){se(e,8,8,!1,a,(n,s,r)=>{for(let o=0;o<(t?3:38);o++){const l=n*r(),i=s*r(),c=r()*gt,f=t?n*(.22+r()*.42):.8+r()*2.1,h=Math.cos(c)*f,u=Math.sin(c)*f,d=208+(r()-.55)*(t?22:32);e.beginPath(),e.moveTo(l,i),e.quadraticCurveTo(l+h*.57-u*.09,i+u*.54+h*.09,l+h,i+u),e.strokeStyle=Y(d,2,0,-3),e.lineWidth=t?.7:.45,e.stroke()}})}function Ca(e,t,a){const n=t==="glazing"||t==="solar",s=t==="riveted"||t==="cassette"||t==="service-panel";se(e,n||s?3:6,n?4:s?3:2,!n,a,(r,o,l)=>{const i=199+l()*19,c=e.createLinearGradient(0,0,r,n?o*.63:0),f=h=>t==="solar"?Y(h,-32,-7,21):n?Y(h,-18,5,11):W(h);if(c.addColorStop(0,f(i-(n?27:12))),c.addColorStop(.44,n?Y(i+6,-2,12,22):W(i+5)),c.addColorStop(.46,f(i+(n?2:5))),c.addColorStop(1,f(i-4)),e.fillStyle=c,e.fillRect(0,0,r+.2,o+.2),_(e,i-(n?81:47),n?3.3:2.4,1.5,0,1.5,o),_(e,i+26,1,3,0,3,o),_(e,i-46,n?2.7:1.2,0,o-1,r,o-1),s){for(const h of[6,r-5])for(const u of[5,o-6])e.fillStyle=W(i-63),e.beginPath(),e.arc(h,u,1.35,0,gt),e.fill(),e.fillStyle=W(i+25),e.fillRect(h-.7,u-.9,1.1,.9);if(t==="service-panel"&&l()<.42){e.fillStyle=W(i-21),e.fillRect(r*.3,o*.28,r*.43,o*.38);for(let h=0;h<6;h++)_(e,i-66,1.5,r*.34,o*.32+h*o*.052,r*.69,o*.32+h*o*.052);e.fillStyle="#685e66",e.fillRect(r*.29,o*.68,r*.36,4),e.fillStyle=l()<.7?"#83f3ec":"#ffc98b",e.fillRect(r*.31,o*.68+.7,r*.26,2.4)}else if(t==="cassette"){const h=o*.78;_(e,i-21,1.25,6,h,r*.3,h),_(e,i-21,1.25,r*.3,h,r*.36,h+5),_(e,i-21,1.25,r*.36,h+5,r-7,h+5),e.fillStyle=l()<.78?"#81c9db":"#dcaa6b",e.fillRect(r*.4,h+3.5,r*.23,2.5)}}else if(t==="solar"){for(let h=1;h<8;h++)_(e,i-34,.85,h*r/8,1,h*r/8,o-2);for(let h=1;h<6;h++)_(e,i+15,.65,3,h*o/6,r,h*o/6)}})}function tt(e,t,a){const n=e+1,s=new Float32Array(n*(t+1));for(let r=0;r<t;r++){for(let o=0;o<e;o++)s[r*n+o]=a()-.5;s[r*n+e]=s[r*n]}return s.copyWithin(t*n,0,n),(r,o)=>{const l=r*e,i=o*t,c=Math.floor(l),f=Math.floor(i),h=f*n+c,u=l-c,d=i-f,y=u*u*(3-2*u),g=d*d*(3-2*d),m=s[h]+(s[h+1]-s[h])*y,p=s[h+n]+(s[h+n+1]-s[h+n])*y;return m+(p-m)*g}}function za(e,t,a,n=0){let s=n|0;for(let v=0;v<a.length;v++)s=Math.imul(s,31)+a.charCodeAt(v)|0;switch(e.save(),e.scale(t/de,t/de),e.fillStyle=W(209),e.fillRect(0,0,de,de),a){case"tile":case"slate":case"slab":case"shingle":case"obsidian":case"leaf-scale":Ta(e,a,s);break;case"paving":case"brick-courses":case"terrace-clay":case"stone-flags":case"sandstone-flags":case"roof-slabs":case"dressed-courses":Ma(e,a,s);break;case"country-clay":case"pressed-clay":Sa(e,a==="pressed-clay",s);break;case"lime-terrace":Ra(e,s);break;case"bark":Ia(e,s);break;case"felt":case"hide":La(e,a==="hide",s);break;case"pantile":case"glazed":case"bamboo":_a(e,a,s);break;case"palm":case"thatch":case"reed":Aa(e,a,s);break;case"canopy":Ea(e,s);break;case"metal":case"riveted":case"cassette":case"service-panel":case"glazing":case"solar":case"bitumen":Ca(e,a,s);break}e.restore();const r=Ye(s^199907593),o=a==="turf",l=a==="fungal"||a==="membrane",i=a==="felt"||a==="hide",c=a==="earth"||a==="bitumen",f=a==="shingle"||a==="bark",h=tt(5,a==="snow"?9:5,r),u=tt(o?39:a==="fungal"?10:18,o?30:a==="fungal"?9:16,r),d=tt(f?112:84,f?9:79,r),y=e.getImageData(0,0,t,t),g=y.data;let m=0;for(let v=0;v<t;v++){const x=(v+.5)/t;for(let S=0;S<t;S++){const w=(S+.5)/t,k=(v*t+S)*4,R=u(w,x),A=d(w,x);let C=0,I=0,O=0,$=0;if(l)if(a==="fungal"){const U=Math.max(0,Math.min(1,(R+A*.075-.24)*8));C=22*U+R*6,I=4+10*U,O=-2+8*U,$=-4+3*U}else{const U=Math.abs(R+.12*A);C=U<.034?18:U<.069?-13:R*34,U<.034?(I=-32,O=28,$=8):(I=6,O=-4,$=10)}else if(a==="cuticle")C=3.8*Math.sin(2*Math.PI*(x*28+h(w,x)*1.8+R*.38))+4*R,I=3*R,$=-3*R;else if(a==="pores"){const U=Math.cos(2*Math.PI*w*53+R)*Math.cos(2*Math.PI*x*48+.6*A);C=-11*Math.max(0,(U-.4)/.6)}else o?(I=46*R-6,O=10,$=-18-18*R):a==="earth"&&Math.abs(R+.07*A)<.015&&h(w,x)>.1&&(C=-23);const oe=C+(o?38:i?12:19)*h(w,x)+(o?60:i?5:11)*R+(o||f?31:c?22:i?6:10)*A+(r()-.5)*(c?24:o?19:i?5:9);g[k]+=oe+I,g[k+1]+=oe+O,g[k+2]+=oe+$,m+=.2126*g[k]+.7152*g[k+1]+.0722*g[k+2]}}const p=209-m/(t*t);for(let v=0;v<g.length;v+=4)g[v]+=p,g[v+1]+=p,g[v+2]+=p;e.putImageData(y,0,0)}const ye=256,be=128,Bt=1+Math.log2(ye),re=[],Gt=new Map;function me(e,t,a,n,s){const r=e==="roof"?ka(t,a,n,s):io(t,a);if(!r)return 0;const o=e+"/"+r,l=Gt.get(o);return l!==void 0?l:re.length===be?0:(re.push({kind:e,culture:t,material:a,style:r}),Gt.set(o,re.length),re.length)}const Pn=()=>re.length,Na={rubble:[0,0,.95],coursedStone:[0,0,.16],sandstone:[0,1,.14],barkSheets:[1,0,.89],bark:[1,0,.82],lime:[0,1,.86],"lime-terrace":[0,1,.28],whitewash:[0,1,.9],timberInfill:[0,1,.3],felt:[1,1,.84]};let ge;function Pa(){return ge||(ge=new Image,ge.src=new URL(""+new URL("houseMaterials-Bg59hmf7.webp",import.meta.url).href,import.meta.url).href),ge}const ft=new Set;function Oa(e){if(!(!ft.delete(e)||ft.size)){for(const t of re)t.mips=void 0;ge=void 0}}function Ba(e,t){const a=re[e-1];if(!a||typeof document>"u")return[];if(t&&ft.add(t),a.mips)return a.mips;const n=Na[a.style],s=n&&typeof Image<"u"?Pa():void 0;if(s&&!s.complete)return[];const r=[];for(let o=ye;o>=1;o/=2){const l=document.createElement("canvas");l.width=l.height=o;const i=l.getContext("2d");if(!i)return[];if(r.length)i.drawImage(r[r.length-1],0,0,o,o);else if(a.kind==="roof"?za(i,o,a.style):wa(i,o,a.culture,a.material),s&&n&&s.naturalWidth){const c=s.naturalWidth/2;i.globalAlpha=n[2],i.drawImage(s,n[0]*c,n[1]*c,c,c,0,0,o,o),i.globalAlpha=1}r.push(l)}return a.mips=r,r}class On{constructor(t){this.gl=t}texture;ready=0;charge;step(t){if(this.ready>=re.length)return!0;const a=Ba(this.ready+1,this);if(!a.length)return!ge||ge.complete;const n=this.gl;if(this.texture)n.bindTexture(n.TEXTURE_2D_ARRAY,this.texture);else{if(this.texture=n.createTexture()??void 0,!this.texture)return!0;n.bindTexture(n.TEXTURE_2D_ARRAY,this.texture),t?.(),n.texStorage3D(n.TEXTURE_2D_ARRAY,Bt,n.RGBA8,ye,ye,be),this.charge=ta(n).ledger.charge({owner:"houses:surfaces",priority:"required",format:"RGBA8",width:ye,height:ye,layers:be,levels:Bt}),n.texParameteri(n.TEXTURE_2D_ARRAY,n.TEXTURE_MIN_FILTER,n.LINEAR_MIPMAP_LINEAR),n.texParameteri(n.TEXTURE_2D_ARRAY,n.TEXTURE_MAG_FILTER,n.LINEAR),n.texParameteri(n.TEXTURE_2D_ARRAY,n.TEXTURE_WRAP_S,n.REPEAT),n.texParameteri(n.TEXTURE_2D_ARRAY,n.TEXTURE_WRAP_T,n.REPEAT);const s=n.getExtension("EXT_texture_filter_anisotropic");s&&n.texParameterf(n.TEXTURE_2D_ARRAY,s.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,n.getParameter(s.MAX_TEXTURE_MAX_ANISOTROPY_EXT)))}t?.();for(const[s,r]of a.entries())n.texSubImage3D(n.TEXTURE_2D_ARRAY,s,0,0,this.ready,r.width,r.height,1,n.RGBA,n.UNSIGNED_BYTE,r);return n.bindTexture(n.TEXTURE_2D_ARRAY,null),this.ready++,this.ready>=re.length}lost(){this.charge?.release(),this.charge=void 0,this.texture=void 0,this.ready=0}dispose(){Oa(this),this.texture&&this.gl.deleteTexture(this.texture),this.lost()}}const Bn=`
vec3 houseFaceColor(float value){
  uint c=uint(value<0.?-value-1.:value);
  return vec3(float(c>>16u),float((c>>8u)&255u),float(c&255u))/255.;
}`,Ga=`
uniform highp sampler2DArray uHouseSurface;
uniform float uHouseSurfaceReady;
vec3 houseSurface(vec3 base, float layer, vec3 N, vec3 p, vec3 surfaceMetres){
  float variation=floor(max(0.,layer-1.)/${be}.);
  layer-=variation*${be}.;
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
    const float t=1./256.;
    const vec3 luma=vec3(.2126,.7152,.0722);
    vec3 plusU=textureGrad(uHouseSurface,vec3(uv+vec2(t,0.),layer-1.),dx,dy).rgb;
    vec3 plusV=textureGrad(uHouseSurface,vec3(uv+vec2(0.,t),layer-1.),dx,dy).rgb;
    // About two centimetres between the darkest recess and brightest raised unit.
    vec2 dh=vec2(dot(plusU-ink,luma),dot(plusV-ink,luma))*(.022/t);
    vec3 gradient=(dot(dh,dx)*rx+dot(dh,dy)*ry)/determinant;
    gradient/=max(1.,length(gradient)/.5);
    vec3 bumped=normalize(N-gradient);
    float relief=buildingLight(bumped)/buildingLight(N);
    pigment*=mix(1.,relief,1.-smoothstep(.008,.035,footprint));
  }
  return base*mix(vec3(1.),pigment,fade);
}`,ot=3,Dt=Math.PI*2;function Wt(e,t,a,n=0,s){const r=e[0]?.outer??[];let o=0,l=0;for(const p of r)o+=p.x,l+=p.y;o/=r.length||1,l/=r.length||1;let i=0,c=0,f=1,h=0,u=1/0,d=0;const y=[];for(const[p,v]of r.entries()){const x=r[(p+1)%r.length],S=x.x-v.x,w=x.y-v.y,k=Math.hypot(S,w),R=Math.hypot(v.x-o,v.y-l);u=Math.min(u,R),d=Math.max(d,R),!(k<.001)&&(y.push({x:v.x,y:v.y,dx:S/k,dy:w/k,length:k,start:i}),i+=k,k>c&&(c=k,f=S/k,h=w/k))}const g=r.reduce((p,v)=>Math.max(p,Math.abs((v.x-o)*h-(v.y-l)*f)),.01),m=Math.max(ot,Math.round(i/ot)*ot);return{cx:o,cy:l,ax:f,ay:h,halfWidth:g,edges:y,eave:t,rise:a,overhang:n,form:s,radius:d,round:r.length>=7&&u>.75*d,loop:m,stretch:i?m/i:1}}function Da(e,t,a){if(e.round){const o=Math.atan2(a.y-e.cy,a.x-e.cx);return l=>{const i=Math.atan2(l[1]-e.cy,l[0]-e.cx);return[(i/Dt+Math.round((o-i)/Dt))*e.loop,e.eave-l[2]]}}let n,s=1/0;const r=Math.hypot(t[0],t[1])||1;for(const o of e.edges){if(Math.abs(o.dx*t[1]-o.dy*t[0])<.91*r)continue;const l=a.x-o.x,i=a.y-o.y,c=Math.min(o.length,Math.max(0,l*o.dx+i*o.dy)),f=(l-c*o.dx)**2+(i-c*o.dy)**2;f<s&&(n=o,s=f)}if(n){const o=n;return l=>[(o.start+(l[0]-o.x)*o.dx+(l[1]-o.y)*o.dy)*e.stretch,e.eave-l[2]]}return o=>[(-(o[0]-e.cx)*t[1]+(o[1]-e.cy)*t[0])/r,e.eave-o[2]]}function Wa(e){const t=new Map,a=Wt(e.footprint,e.ground_z_m,0);if(!J(e))for(const n of e.volumes){const s=Wt(n.footprint,n.z_m+n.wall_height_m,n.roof_height_m,n.overhang_m,n.displayRoofForm);t.set(n.materials,s);for(const r of n.levels)r.materials&&t.set(r.materials,s)}return(n,s,r)=>{const o=t.get(n.materials)??a,[l,i,c]=n.normal,f=Math.hypot(l,i);if(r&&f>.01){const g=v=>(-(v[0]-o.cx)*i+(v[1]-o.cy)*l)/f,m=Math.min(...n.points.map(g)),p=Math.max(...n.points.map(v=>v[2]));return v=>[g(v)-m,p-v[2]]}const h=s.startsWith("city3d:tree:crown")||s.startsWith("city3d:cover:fungal"),u=s.startsWith("city3d:cover:")||s===n.materials.cladding;if(!h&&(!u&&Math.abs(c)<.85||Math.abs(c)<.09&&o.form!=="barrel")){const[g,m,p]=n.points,v=Da(o,n.normal,{x:(g[0]+m[0]+p[0])/3,y:(g[1]+m[1]+p[1])/3}),x=o.form==="gable"&&Math.abs(l*o.ax+i*o.ay)>.7;return v.underEave=n.surface==="wall"&&!x&&o.overhang>.09&&!n.material,v}if(u&&o.form==="barrel"&&o.rise>.01)return g=>{const m=g[0]-o.cx,p=g[1]-o.cy,v=Math.atan2((-m*o.ay+p*o.ax)/o.halfWidth,Math.max(0,g[2]-o.eave)/o.rise);return[m*o.ax+p*o.ay,v*(o.halfWidth+o.rise)*.5]};if(h||o.round||o.form==="dome"||o.form==="tent"||o.form==="cone"||f<.02){const g=o.radius>.01?Math.min(1.45,Math.hypot(o.radius,o.rise)/o.radius):1;return m=>{const p=m[0]-o.cx,v=m[1]-o.cy;return[(p*o.ax+v*o.ay)*g,(-p*o.ay+v*o.ax)*g]}}const d=l/f,y=i/f;return g=>{const m=g[0]-o.cx,p=g[1]-o.cy;return[-m*y+p*d,(m*d+p*y)*c-(g[2]-o.eave)*f]}}}const We=10,Ha=1024;function pt(e,t=!1){t&&e.culture?.culture==="wizard-city"&&!J(e)&&(e=jt(e));const a=[1/0,1/0,e.ground_z_m,-1/0,-1/0,e.ground_z_m+Ae(e)],n=J(e)?[]:e.structural_features;for(const s of[e.footprint,e.roof_footprint,...n.map(r=>r.surface)])for(const r of s)for(const o of r.outer)a[0]=Math.min(a[0],o.x),a[1]=Math.min(a[1],o.y),a[3]=Math.max(a[3],o.x),a[4]=Math.max(a[4],o.y);if(!J(e))for(const s of[...e.volumes.map(r=>r.foundation),...e.structural_foundations??[]])s&&(a[2]=Math.min(a[2],s.z_min_m));for(const s of n)a[2]=Math.min(a[2],s.z_m),a[5]=Math.max(a[5],s.z_m+s.height_m);for(const s of n)for(const r of s.vertices3d){const o=[r.x,r.y,r.z];for(let l=0;l<3;l++)a[l]=Math.min(a[l],o[l]),a[l+3]=Math.max(a[l+3],o[l])}if(t&&!J(e)&&e.volumes.length){const s=Vt(e);if(s)for(const r of s.lines)for(const o of r.points){const l=r.half+.48;a[0]=Math.min(a[0],o.x-l),a[1]=Math.min(a[1],o.y-l),a[2]=Math.min(a[2],o.g-.2),a[3]=Math.max(a[3],o.x+l),a[4]=Math.max(a[4],o.y+l),a[5]=Math.max(a[5],o.g+r.height+Math.max(.85,r.height*.22))}else ia(e,a)}return a}const Xe=e=>/^city3d-(wall|bridge|quay|harbour|stairs)/.test(e.id)||!Number.isFinite(e.ground_z_m)?1/0:e.ground_z_m,Fa=(e,t,a,n,s,r,o)=>{o[0]=s,o[1]=r??Math.min(s,t)},lo=(e,t)=>e+(t===void 0?0:64*Math.max(1,Math.min(15,Math.round(t*15))));function q(e){return e.startsWith("rgb")?e.match(/[\d.]+/g).slice(0,3).map(Number).map(t=>t/255):[1,3,5].map(t=>parseInt(e.slice(t,t+2),16)/255)}function Ua(e){const t=/^city3d:(cover|wall|road):(.+)$/.exec(e??"");return t?t[1]==="cover"?Oo(t[2]):t[1]==="wall"?Bo(t[2]):oo.road[t[2]]??-1:-1}const qa={tile:1,pantile:2,glazed:3,slate:4,slab:5,paving:6,thatch:7,reed:8,palm:9,turf:10,shingle:11,bark:12,bamboo:13,earth:14,lime:15,metal:16,felt:17,hide:18},co={plaster:19,timber:20,wood:21,brick:22,stone:23,earth:24,wattle:25,bamboo:26,coral:27,hide:18,ashlar:29,concrete:30,glass:31,steel:16},Ht=16,fo=e=>Math.max(1,Math.min(15,Math.round(e*15))),$a=new Set(["concrete","glass","steel"]),Ya=/church|cathedral|temple|mosque|minaret|shrine|pagoda|worship|religious|monument|stadium|arena|silo|tank|chimney|wall|gate|beacon|lighthouse|defensive|castle/;function Xa(e,t,a,n){const s=n?0:e==="mixed"?.9:e==="domestic"?.85:e==="workshop"?.45:0;return a<s?Math.round(10*Math.min(1,.55+.04*t)*(.6+.4*a/s)):0}const ja=(e,t,a)=>(t*a[0]-e*a[1])/(Math.hypot(a[0],a[1])||1);function Va(e,t,a,n,s){for(const r of e){let o;for(const d of t)d.along>r.low-.5&&d.along<r.high+.5&&Math.abs(d.plane-r.plane)<.35&&d.normal[0]*r.normal[0]+d.normal[1]*r.normal[1]>.95&&(!o||d.height<o.height-.1||d.height<o.height+.1&&d.along<o.along)&&(o=d);const l=a===void 0||n?r.level>10&&s?r.low:void 0:a;if(!o&&l===void 0)continue;const i=o?o.along:l,c=o?o.height:1.4,f=r.batch.data,h=Math.floor((i%32+32)%32*2)%64,u=Math.max(0,Math.min(63,Math.round(c*2)));for(let d=0;d<3;d++){const y=r.at+d*We,g=(m,p)=>{const v=f[y+m];f[y+m]=v<0||Object.is(v,-0)?v-p:v+p};if(s){g(7,Ht+r.level+32*h),g(8,u);continue}g(6,2*(Ht+r.level)),g(7,2*h),g(8,2*u)}}}const Ft=32,Ka=/dwelling|house|lodging|inn|shop|craft|workshop/,Ja=64,Za=q("#826549"),Ut={roof:q("#e7ddca"),wall:q("#e4d8bf")},Qa=33,en=34,Be=new Map,Ge=new Map;function _e(e){let t=Be.get(e);return t===void 0&&(Be.size>4096&&Be.clear(),Be.set(e,t=/^city3d:(cover|wall):([a-z]+)$/.exec(e))),t}function ho(e){const t=e??"";let a=Ge.get(t);return a===void 0&&(Ge.size>4096&&Ge.clear(),Ge.set(t,a=/@([0-9a-f]{6}|[0-9a-f]{3})$/.exec(t))),a}function tn(e,t,a){const n=_e(e??"");if(!n)return 0;if(n[1]==="wall")return co[n[2]]??0;const s=lt(n[2],Math.abs(t[2])>.995*(Math.hypot(t[0],t[1],t[2])||1),a);return s?qa[s]:0}const on={tile:"tile",thatch:"thatch",wood:"shingle",stone:"slab",earth:"earth",fabric:"felt",snow:"snow",plain:"lime"},an={tile:"brick",thatch:"wattle",wood:"wood",stone:"stone",earth:"earth",fabric:"hide",snow:"snow",plain:"plaster"};function nn(e,t,a,n,s){const r=t.indexOf("@");if(r>=0&&t.startsWith("city3d:")&&(t=t.slice(0,r)),t==="city3d:tree:trunk")return me("wall",a,"trunk");if(t==="city3d:tree:crown")return me("roof",a,"canopy");const o=_e(t);if(o?.[1]==="wall")return o[2]in co?me("wall",a,o[2]):0;if(o?.[1]==="cover")return me("roof",a,o[2],Ot(e.normal,s));if(t&&t!==e.materials.coating&&t!==e.materials.cladding)return 0;const l=n.get(t),i=e.surface==="roof";return t&&!l?0:i?me("roof",a,t,Ot(e.normal,s),on[l??"plain"]):me("wall",a,an[l??"plain"])}function sn(e,t,a,n){if(a<0)return[0,0];const s=Uo(a),r=t[0],o=t[1],l=Math.abs(t[2]),i=Math.hypot(r,o);if(l<.3&&i>1e-6)return[(e[0]*-o+e[1]*r)/i/s,-e[2]/s];const c=i<.02?Math.cos(n):r/i,f=i<.02?Math.sin(n):o/i;return[(e[0]*f-e[1]*c)/s,(e[0]*c+e[1]*f)/Math.max(l,.2)/s]}function uo(e,t){const a=t.appearance,n=Xe(e),s=Number.isFinite(n)&&!e.id.startsWith("city3d-")&&!dt(e),r=e.programme,o=!!a.textured&&a.roof!=="crafted",l=ut(t.look?.frame.palette),i=s&&a.diagnostic==="none";let c;if(l.houseInset&&i&&!r?.landmark){const[f,h,,u,d]=pt(e);u>f&&d>h&&(c=[(f+u)/2,(h+d)/2,Math.min(.065,2*l.houseInset/Math.max(u-f,d-h))])}return{building:e,culture:e.culture?.culture??"",tone:Math.round(no(e.id)/4294967295*15)/15,role:`${r?.role??""}${r?.landmark?" monument":""}`,house:s,crafted:s&&$e(a),buildingValue:i?l.buildingValue:void 0,fittings:i?l.roofFittings:void 0,inset:c,item:t.look&&!o&&a.diagnostic==="none"?t.look.item(e.id):void 0,catalogue:{materials:t.materials},colors:new Map,snow:a.style!=="silhouette"&&a.diagnostic==="none"?so(t.snowAltitudes.get(e.id)??e.ground_z_m,a.roofSnow):0}}function mo(e,t,a,n,s){const r=s.appearance,o=e.building,l=e.culture,i=ho(a),c=i?a.slice(0,i.index):a,f=e.item,h=f&&t.surface!=="yard"?ea(t.materials):void 0;if(e.fittings&&h&&t.surface==="roof"&&mt(c)){const w=c.startsWith("city3d:detail:skylight")?e.fittings.skylight:e.fittings.chimney;return{color:q(Lt(s.look.frame,f,{...h,normal:t.normal}).color).map(k=>Math.min(1,k*w)),cls:0}}let u;const y=(l==="myconid"||l==="myconid-colony")&&t.surface==="roof"&&i?.[1].length===6&&a!==t.materials.cladding||e.crafted&&!!i&&(c?.includes("@")||a!==t.materials.cladding&&a!==t.materials.coating);if(h&&t.surface==="roof"&&c?.startsWith("city3d:cover:")&&!y){if(t.normal!==e.lastNormal||t.materials!==e.lastSlots){const w=Lt(s.look.frame,f,{...h,normal:t.normal});e.lastRoof={color:q(w.color),gain:w.gain,family:w.family},e.lastNormal=t.normal,e.lastSlots=t.materials}u=e.lastRoof}e.colorSlots!==t.materials&&(e.colors.clear(),e.colorSlots=t.materials);const g=!!h&&a===t.materials.coating,m=t.surface+"|"+a;let p=u?.color??e.colors.get(m);if(!p&&g&&(p=q(Go(s.look.frame,f,h)),e.colors.set(m,p)),!p){const w=Do(t.materials,o.function,Ae(o),r,c,e.catalogue);if(p=q(t.surface==="roof"?w.roof:w.wall),r.diagnostic==="none"||t.surface==="yard"){if(i?.[1].length===6)p=q(`#${i[1]}`);else if(i)p=p.map((I,O)=>Math.min(1,I*parseInt(i[1][O],16)/8));else if(l&&!o.id.startsWith("city3d-")){const I=U=>/(?:^|[:/_-])(timber|wood|brick|stone|earth|plaster|bamboo|wattle|hide|coral|tile|slate|thatch|reed|palm|shingle|bark|turf|felt|snow|metal|lead)(?:$|[:/_-])/.exec(U)?.[1]??"",O=I(t.materials.coating||t.materials.infill),$=I(t.materials.cladding),oe=Wo(f?.paint,l,O,$,e.tone,e.role+(/tower|minaret|stone/.test(c)?" monument":""));p=t.surface==="roof"?oe.roof:oe.wall}}const k=r.diagnostic==="none"&&o.id.startsWith("city3d-wall:")?r.stoneWall:void 0;k&&c==="city3d:wall:stone"?p=q(t.surface!=="roof"?k.fill:o.id.includes(":tower:")?k.tower:o.id.includes(":gate:")?k.gate:k.fill):k&&t.surface==="roof"&&c==="city3d:cover:tile"?p=q(o.id.includes(":tower:")?k.tower:k.gate):t.surface==="roof"&&r.diagnostic==="none"&&r.colors?.building&&!(e.crafted&&(c?.startsWith("city3d:detail:")||y))&&(p=q(r.colors.building));const R=/^city3d:tree:(crown|trunk)$/.exec(c??"");R&&(p=q(i?.[1].length===6?`#${i[1]}`:R[1]==="crown"?"#5f8247":"#4b5a36")),R?.[1]==="crown"&&r.style!=="silhouette"&&r.diagnostic==="none"&&(p=Ho(p)),c==="city3d:water"&&(p=q("#"+(i?.[1]??"8aaeb8")));const A=!e.house&&s.structureColor?.(o.id,a);A&&(p=q(A));const C=e.buildingValue;C!==void 0&&(p=p.map(I=>I*C)),e.colors.set(m,p)}if(e.crafted&&l==="mongol-ordu"&&!r.colors?.building){const w=c==="city3d:cover:felt"?Ut.roof:c==="city3d:wall:hide"?Ut.wall:void 0;w&&(p=p.map((k,R)=>(k+w[R])*.5))}if(n==="door")p=Za;else if(n==="window")p=e.glass??=q(Fo(o.id));else if(n&&r.style==="cartographic"&&r.diagnostic==="none"){const w=e.front??=Zt(o.id,l);return{color:n==="entry"?e.entry??=q("#"+w.door):e.light??=q("#"+(po(w,e.role)?w.shutter:w.jamb)),cls:1}}const v=!!r.textured&&r.roof!=="crafted",x=e.house&&(r.roof==="minimal"||r.roof==="flat"&&t.surface==="roof"),S=!v&&!x&&t.surface!=="yard"&&r.style==="cartographic"&&r.diagnostic==="none"?u?u.family:tn(g&&f.paint?.wall?`city3d:wall:${f.paint.wall}`:c,t.normal,l):0;return{color:p,townRoof:u,cls:S}}const go=(e,t,a,n)=>e.planRoofs&&t.house&&a==="roof"&&n<=28?35+n:n,po=(e,t)=>!!e.shutter&&Ka.test(t)&&!t.includes("monument"),qt=new WeakMap;let rn=0;const ln=e=>{let t=qt.get(e);return t===void 0&&qt.set(e,t=rn++),t},at=new Map,cn=e=>{let t=at.get(e);return t===void 0&&at.set(e,t=at.size),t},vo=new Float64Array(3),fn=new Uint32Array(vo.buffer),nt=(e,t)=>e===t||e!==e&&t!==t;class Gn{list=[];owners=[];free=[];reused;level=0;last=-1;lastBuilding;lastOwner;get length(){return this.list.length}at(t){t!==this.level&&(this.level=t,this.last=-1,this.lastBuilding=this.lastOwner=void 0)}ownerOf(t,a){const n=this.owners[a]??=new Map;let s=n.get(t);return s||n.set(t,s={holds:0,slots:new Map}),s}hold(t,a){for(const n of t)this.ownerOf(n,a).holds++}release(t,a){const n=this.owners[a];if(n){this.last=-1,this.lastBuilding=this.lastOwner=void 0;for(const s of t){const r=n.get(s);if(!(!r||--r.holds>0)){for(const o of r.slots.values())this.list[o]=void 0,this.free.push(o);n.delete(s)}}}}takeReused(){const t=this.reused;return this.reused=void 0,t}slot(t,a,n,s,r,o,l=t){const i=a.normal,c=this.list[this.last];if(c&&this.lastBuilding===l&&c.normal===i&&c.materials===a.materials&&c.raw===n&&c.surface===a.surface&&c.share===r&&c.aperture===s&&c.project===o&&c.building===t)return this.last;const f=this.lastBuilding===l&&this.lastOwner?this.lastOwner:this.ownerOf(l,this.level),h=J(t);for(let y=0;y<3;y++)vo[y]=i[y]+0;let u=Math.imul(ln(a.materials),2654435761)^Math.imul(cn(n),2246822507)^r*64+(s?s.length*8:0)+(o?4:0)+(h?2:0)+a.surface.length;for(let y=0;y<6;y++)u=Math.imul(u^fn[y]^u>>>15,739982445);let d;for(let y=(u^u>>>13)&1073741823;;y=y+1&1073741823){if(d=f.slots.get(y),d===void 0){d=this.free.pop(),d===void 0?d=this.list.length:(this.reused??=[]).push(d),f.slots.set(y,d),this.list[d]={building:t,surface:a.surface,materials:a.materials,normal:i,raw:n,aperture:s,share:r,project:o};break}const g=this.list[d],m=g.normal;if(g.materials===a.materials&&g.raw===n&&g.surface===a.surface&&g.share===r&&g.aperture===s&&g.project===o&&nt(m[0],i[0])&&nt(m[1],i[1])&&nt(m[2],i[2])&&J(g.building)===h)break}return this.lastBuilding=l,this.lastOwner=f,this.last=d,d}}function Dn(e,t,a,n,s,r=!1){let o;const l=!!ut(n.look?.frame.palette).organicInk;for(let i=t;i<a;i++){const c=e.list[i];if(!c)continue;o?.building!==c.building&&(o=uo(c.building,n));const f=(i+(r?i&-1024:0))*4;if(r){const m=f+Ha*4;s[m]=o.inset?.[0]??0,s[m+1]=o.inset?.[1]??0,s[m+2]=o.inset?.[2]??0}if(o.house&&!o.crafted&&!o.fittings&&mt(c.raw)){s[f+3]=-1;continue}const h=mo(o,c,c.raw,c.aperture,n);let u=-(c.normal[0]+c.normal[1])*.4,d=o.snow*c.share/8;if(n.sun&&d){u=qo(c.normal,n.sun)-1;const m=/^city3d:cover:([a-z]+)/.exec(c.raw)?.[1];d=o.snow*Jt(c.normal,u,Kt(c.building.function,c.building.historicalCondition),m)}const y=c.project&&d<.4,g=y&&d?Qt(h.color,d,u,h.townRoof&&n.look.frame.night?eo:to(n.look?.frame.palette??n.appearance.palette)):h.color;s[f]=g[0],s[f+1]=g[1],s[f+2]=g[2],s[f+3]=(d>0&&!y?fo(d):0)+16*lo(go(n,o,c.surface,h.cls),h.townRoof?.gain)+(!l&&/^city3d:tree:/.test(c.raw)?hn:0)}}const hn=16384,st=new Float64Array(2),$t=new WeakMap;function Se(e,t,a,n,s,r,o=Fa,l){const i=a.appearance,c=new Map,f=i.roof==="crafted",h=!!i.textured&&!f,u=h?void 0:a.slots,{houseInset:d,roofFittings:y}=ut(a.look?.frame.palette),g=$e(i)?new Map(a.materials.map(x=>[x.id,x.pattern])):void 0,m=[],p=[];for(const x of e){const S=l?l(x):x,w=g&&S.culture?.culture==="wizard-city"&&!J(S)?jt(S):S,k=w.culture?.culture??"",R=no(w.id),A=(R>>>30)*be,C=w.programme,I=Xe(w),O=Number.isFinite(I)&&!w.id.startsWith("city3d-")&&!dt(w);let $=1,oe=0,U=0;if(!u&&d&&O&&!C?.landmark){const[b,te,,E,H]=pt(w);E>b&&H>te&&(oe=(b+E)/2,U=(te+H)/2,$-=Math.min(.065,2*d/Math.max(E-b,H-te)))}const vt=zo([0,0],w.footprint[0]?.outer??[]),ue=O?g:void 0,yt=ue?Wa(w):void 0,je=w.historicalCondition,Ee=!je||je==="occupied"||je==="underoccupied",wt=O&&!h&&Ee?Xa(w.function,Ae(w),(R>>>8&255)/256,!!C?.landmark):0,bt=No(k),Ve=O&&!h&&Ee&&k!=="post-apocalyptic-ruins"?Ae(w):0,xt=Ve>13&&!Ya.test(`${C?.role??""} ${w.function}`),kt=xt?13+(R&1)+(Ve>25?1:0):Ve>0&&(R>>>20&15)<14?11+(R&1):0,xe=xt&&bt;m.length=p.length=0;const wo=`${C?.role??""}${C?.landmark?" monument":""}`;let bo;const Mt=w.id.startsWith("city3d-wall:"),xo=(u||a.roofInk&&i.diagnostic==="none")&&(O||Mt&&(u||i.stoneWall)),St=u?void 0:uo(w,a),ko=(b,te=0,E=0,H=0)=>{const ie=b.material??(b.surface==="roof"?b.materials.cladding:b.materials.coating),ke=Ee?ie:ie.replace(/^city3d:wall:lit(?=@|$)/,"city3d:wall:opening"),Me=ho(ke),X=Me?ke.slice(0,Me.index):ke;let le;if(ue&&(X==="city3d:wall:opening"||X==="city3d:wall:lit")&&Math.abs(b.normal[2])<.5*Math.hypot(b.normal[0],b.normal[1],b.normal[2])){const M=(b.ground?.[0]??I)+.3;le=b.entrance||b.points.some(T=>T[2]<=M)?"door":"window"}let ae;if(u&&O&&!ue&&Ee&&i.roof!=="minimal"&&(X==="city3d:wall:opening"||X==="city3d:wall:lit")&&Math.abs(b.normal[2])<.02){let M=1/0,T=-1/0,L=1/0;for(const Q of b.points){const K=Q[1]*b.normal[0]-Q[0]*b.normal[1];K<M&&(M=K),K>T&&(T=K),Q[2]<L&&(L=Q[2])}const D=Math.hypot(b.normal[0],b.normal[1])||1,j=(M+T)/2,V=(T-M)/D;if(V>.45&&V<3){const Q=!!b.entrance||L<=(b.ground?.[0]??I)+.3,K=!Q&&po(bo??=Zt(w.id,k),wo),et=b.points.map(ve=>ve[1]*b.normal[0]-ve[0]*b.normal[1]>j),At=K?ao*V/D:0;ae={points:K?b.points.map((ve,Et)=>[ve[0]-(et[Et]?1:-1)*At*b.normal[1],ve[1]+(et[Et]?1:-1)*At*b.normal[0],ve[2]]):b.points,end:et,low:L,style:Po(w.id,Q,K)}}}if(xe&&(X==="city3d:wall:opening"||X==="city3d:wall:lit")&&b.points.every(M=>M[2]>I+2.6))return;const So=O&&(i.roof==="minimal"||i.roof==="flat"&&b.surface==="roof"),Ie=h&&!So&&!E&&b.surface!=="yard"?Ua(X??(b.surface==="roof"?b.materials.cladding:b.materials.coating)):-1,Le=xe&&!le&&b.surface!=="roof"&&_e(X??"")?.[1]==="wall"?0:le?me("wall",k,le):ue&&(u||E<.4)&&b.surface!=="yard"?nn(b,X??"",k,ue,C?.role??""):0,Ro=Le&&!le?Le+A:Le,ce=Le&&yt?yt(b,X??"",!!le):void 0,fe=b.lateral,Ze=fe?b.normal[2]>.5?en:Qa:X==="city3d:wall:lit"?Ft:-1;let F,Ce=!1,Tt,ze,Ne,pe,Pe=0,Oe=0,_t=0;if(u)pe=u.slot(w,b,ae?Qo:ke,ae?ae.style%2?"entry":"light":le,H,!!ce,x),Pe=te>>3,!ce&&b.surface==="roof"&&Math.hypot(b.normal[0],b.normal[1])<.02&&(Oe=vt),ze=Math.max(0,Ze),Ne="slot";else{const M=mo(St,b,ke,le,a);F=M.color,Tt=M.townRoof?.gain,Ce=i.diagnostic==="none"&&(!!i.colors?.building&&b.surface==="roof"||Me?.[1].length===6||!!k&&!w.id.startsWith("city3d-"));const T=F;E&&(F=Qt(F,E,-(b.normal[0]+b.normal[1])*.4,M.townRoof&&a.look.frame.night?eo:to(a.look?.frame.palette??a.appearance.palette)));const L=E>0&&!h&&!ce,D=L?fo(E):0;pe=(L?T[0]:F[0])+2*D,Pe=L?T[1]:F[1],Oe=L?T[2]:F[2],_t=ce?Math.round(F[0]*255)<<16|Math.round(F[1]*255)<<8|Math.round(F[2]*255):0,ze=Ze>=0?Ze:go(a,St,b.surface,M.cls),Ne=h?`${F.join(",")}|${Ie}|${Ce}|${!!E}`:E?"vertex-colour|true":"vertex-colour|false"}const Qe=(1+(lo(ze,Tt)+Ro*1024)/32)/(fe?1:Math.hypot(b.normal[0],b.normal[1],b.normal[2])||1);let Z=c.get(Ne);if(!Z){const M=oo.layers[Ie]?.mean_rgb,T=M&&Ce&&F?F.map((L,D)=>L/Math.max(.04,M[D]/255)):Me?.[1].length===3?[...Me[1]].map(L=>parseInt(L,16)/8):[1,1,1];Z={batch:{color:h&&F?F:[1,1,1],tint:T,recolored:Ce,vcolor:!h,palette:[],stride:We,data:new Float32Array(4096)},length:0,seen:a.collectPalette===!1||u?void 0:new Set},c.set(Ne,Z)}const he=Z.batch,N=b.points;if(F&&Z.seen&&(E||!Z.seen.has(F))){const M=F;E||Z.seen.add(M),he.palette.some(T=>T[0]===M[0]&&T[1]===M[1]&&T[2]===M[2])||he.palette.push(M)}if(Z.length+N.length*We>he.data.length){const M=new Float32Array(Math.max(he.data.length*2,Z.length+N.length*We));M.set(he.data.subarray(0,Z.length)),he.data=M}const G=he.data;let P=Z.length;if((wt||kt)&&!ce&&!fe&&Math.abs(b.normal[2])<.3){const M=b.normal,T=Math.hypot(M[0],M[1])||1,L=(N[0][0]*M[0]+N[0][1]*M[1])/T;if(ze===Ft){const D=ja((N[0][0]+N[1][0]+N[2][0])/3-t[0],(N[0][1]+N[1][1]+N[2][1])/3-t[1],M),j=(Math.min(N[0][2],N[1][2],N[2][2])+Math.max(N[0][2],N[1][2],N[2][2]))/2-I,V=p.at(-1);V&&V.plane===L&&Math.abs(V.along-D)<1&&Math.abs(V.height-j)<.2?V.along=(V.along+D)/2:p.push({normal:M,plane:L,along:D,height:j})}else if(b.surface==="wall"||_e(X??"")?.[1]==="wall"){let D=1/0,j=-1/0;for(let Q=0;Q<N.length;Q++){const K=((N[Q][1]-t[1])*M[0]-(N[Q][0]-t[0])*M[1])/T;K<D&&(D=K),K>j&&(j=K)}const V=bt||$a.has(_e(X??"")?.[2]??"")?kt:wt;V&&m.push({batch:he,at:P,normal:M,plane:L,low:D,high:j,level:V})}}for(let M=0;M<N.length;M++){const T=ae?ae.points[M]:N[M];o(w,I,T[0],T[1],T[2],b.ground?.[M],st),G[P++]=($===1?T[0]:oe+(T[0]-oe)*$)-t[0],G[P++]=st[0],G[P++]=($===1?T[1]:U+(T[1]-U)*$)-t[1],G[P++]=(fe?fe[M].x:b.normal[0])*Qe,G[P++]=(fe?0:b.normal[2])*Qe,G[P++]=(fe?fe[M].y:b.normal[1])*Qe;const L=te&7&~(1<<M);if(h){const[D,j]=sn(T,b.normal,Ie,vt);G[P++]=D,G[P++]=j,G[P++]=Ie+L/8}else if(ce){const D=ce(T),j=u?pe+L/8:_t;G[P++]=D[0],G[P++]=D[1],G[P++]=ce.underEave?-(j+1):j}else ae?(G[P++]=pe+(ae.end[M]?.5:0),G[P++]=T[2]>ae.low+.01?2:1,G[P++]=Ja+ae.style):(G[P++]=L&1?-pe:pe,G[P++]=L&2?-Pe:Pe,G[P++]=L&4?-Oe:Oe);G[P++]=st[1]}Z.length=P},Ke=i.style!=="silhouette"&&i.diagnostic==="none"?so(a.snowAltitudes.get(w.id)??w.ground_z_m,i.roofSnow):0,Mo=Ke||u?Kt(w.function,w.historicalCondition):0,Rt=(b,te=0)=>{const E=b.material??b.materials.cladding,ie=(Ke||u)&&b.surface==="roof"&&!/^city3d:(wall|tree|road|water)/.test(E)&&!w.id.startsWith("city3d-")&&!((u||y)&&mt(E))?Math.round(Jt(b.normal,-(b.normal[0]+b.normal[1])*.4,Mo,/^city3d:cover:([a-z]+)/.exec(E)?.[1])*8):0;ko(b,te,Ke*ie/8,ie)},Je=!!ue||!!g&&!J(w)&&!!Vt(w);if(xo){const b=[];It(w,H=>b.push(H),n,s,r,a.yardStrips,Je,!!(u||y)&&O);const te=()=>ra(b,Mt,!!u&&O,!!u&&O);let E;if(u&&!s){let H=$t.get(w);H||$t.set(w,H=new Map);const ie=`${n}|${Je}`;E=H.get(ie),E||H.set(ie,E=te())}else E=te();for(let H=0;H<b.length;H++)Rt(b[H],E[H])}else It(w,Rt,n,s,r,a.yardStrips,Je);m.length&&Va(m,xe?[]:p,n||xe?(R>>>16)%32:void 0,!!ue&&!xe,!!u)}const v=[];for(const{batch:x,length:S}of c.values())S&&(x.data=x.data.slice(0,S),v.push(x));return v}const Re=256,ne=4,Yt=Re/ne,dn=12,un=6,mn=64,rt=[0,0];function gn(e,t,a,n,s){const r=Xe(e);if(Number.isFinite(r)){s[0]=(r+Math.min(0,t[2]-r))*n,s[1]=r*n+Math.max(0,t[5]-r);return}s[0]=1/0,s[1]=-1/0;for(let o=0;o<4;o++){const l=a.heightAt(t[o&1?3:0],t[o&2?4:1]);s[0]=Math.min(s[0],l-1),s[1]=Math.max(s[1],l+(t[5]-t[2]))}}class Wn{constructor(t,a,n){this.scene=t,this.relief=a,this.exaggeration=n}blocks=[];altitudes=new pn;byKey=new Map;next=0;step(t){const a=this.scene.buildings,n=this.relief,s=this.exaggeration;for(;this.next<a.length;){const r=a[this.next++],o=pt(r),l=(o[0]+o[3])/2,i=(o[1]+o[4])/2,c=dt(r),f=[Math.floor(l/Re)*Re,Math.floor(i/Re)*Re],h=c?"yard":/^city3d-(wall|bridge|quay|harbour|stairs|canal|canopy|boardwalk):/.exec(r.id)?.[1]??"building",u=`${f}/${h}`;let d=this.byKey.get(u);d||(this.byKey.set(u,d={key:u,origin:f,buildings:[],yard:c,boardwalk:h==="boardwalk",width:0,ground:0,minX:1/0,minY:1/0,maxX:-1/0,maxY:-1/0,low:1/0,high:-1/0,levels:h==="boardwalk"?1:3,cells:new Int32Array(ne*ne+1),cellOf:[]}),this.blocks.push(d)),d.buildings.push(r),d.cellOf.push(Math.min(ne-1,Math.floor((l-f[0])/Yt))+ne*Math.min(ne-1,Math.floor((i-f[1])/Yt))),this.altitudes.add(r);const y=ht(r),g=y?un:Math.min(o[3]-o[0],o[4]-o[1])/Math.sqrt(vn(r)),m=c?1:y?.25:Math.max(.25,g*Math.min(dn,Math.max(o[3]-o[0],o[4]-o[1])));if(d.width+=(c?1:Math.max(1,g))*m,d.ground+=m,d.minX=Math.min(d.minX,o[0]),d.minY=Math.min(d.minY,o[1]),d.maxX=Math.max(d.maxX,o[3]),d.maxY=Math.max(d.maxY,o[4]),gn(r,o,n,s,rt),d.low=Math.min(d.low,rt[0]),d.high=Math.max(d.high,rt[1]),this.next%mn===0&&performance.now()>t)return!1}if(this.next===a.length){if(performance.now()>t)return!1;for(const r of this.blocks){r.width/=r.ground;const o=r.cellOf,l=r.cells,i=new Array(o.length);for(const f of o)l[f+1]++;for(let f=0;f<ne*ne;f++)l[f+1]+=l[f];const c=l.slice(0,ne*ne);for(let f=0;f<o.length;f++)i[c[o[f]]++]=r.buildings[f];for(let f=0;f<i.length;f++)r.buildings[f]=i[f];r.cellOf=void 0}this.next++}return!0}}function Hn(e,t,a){const n=t>0?1/t:1;return(s,r,o,l,i,c,f)=>{if(c===void 0&&Number.isFinite(r)){f[0]=i>=r?i-r:(i-r)*t,f[1]=r*t;return}a?.(o,l);const h=e.groundAt?e.groundAt(o,l):e.heightAt(o,l);f[0]=i-(c??h*n),f[1]=h}}class pn{towns=new Map;owners=new Map;add(t){const a=t.parcel_id?.split("/")[0],n=a?.startsWith("layout-")?a:t.id;let s=this.towns.get(n);s||this.towns.set(n,s={sum:0,count:0}),Number.isFinite(t.ground_z_m)&&(s.sum+=t.ground_z_m,s.count++),this.owners.set(t.id,n)}get(t){const a=this.owners.get(t),n=a===void 0?void 0:this.towns.get(a);return n?n.count?Yo(n.sum/n.count):0:void 0}}function Fn(e,t,a,n,s){return{appearance:{...t,textured:!1,ambience:void 0,lightsOn:void 0},materials:e.materials??[],collectPalette:!1,planRoofs:!!n,roofInk:!!s||!!t.edges,yardStrips:!0,snowAltitudes:a,look:n,slots:s}}const Un=e=>e.roof==="minimal"?"boxes":$e(e)?"crafted":"massing";function qn(e,t,a,n,s,r){a.slots?.at(t);const o=e.buildings.slice(s,r).filter(m=>t===0||!m.id.startsWith("city3d-stairs"));if(e.yard)return it(Se(o,e.origin,a,t>0,void 0,t,n).map(m=>m.data));const l=$e(a.appearance),i=m=>J(m)?m:jo(m,l);if(t!==we)return it(Se(o,e.origin,a,t>0,void 0,void 0,n,t>0?i:void 0).map(m=>m.data));const c=a.appearance.roof==="minimal",f=m=>c?m.id.startsWith("city3d-wall:")||m.id.startsWith("city3d-")&&Xt(m):Xt(m),h=o.filter(f),u=h.length?o.filter(m=>!f(m)):o,d=h.filter(ht),y=d.length?h.filter(m=>!ht(m)):h,g=[...Se(u,e.origin,a,!0,void 0,void 0,n,m=>yn(m,c)),...d.length?Se(d,e.origin,a,!0,void 0,void 0,n):[],...y.length?Se(y,e.origin,a,!1,void 0,void 0,n,c?void 0:i):[]];return it(g.map(m=>m.data))}function it(e){if(e.length===1)return e[0];let t=0;for(const s of e)t+=s.length;const a=new Float32Array(t);let n=0;for(const s of e)a.set(s,n),n+=s.length;return a}const we=2,Ue=e=>e.levels,vn=e=>J(e)?1:Math.max(1,e.volumes.reduce((t,a)=>t+(a.displayTree?1:0),0)),ht=e=>e.id.startsWith("city3d-canopy:"),Xt=e=>!J(e)&&e.volumes.some(t=>t.envelope==="open");function yn(e,t=!1){if(!Number.isFinite(Xe(e))||t&&e.id.startsWith("city3d-"))return e;const a=t||!e.roof_footprint.length?e.footprint:e.roof_footprint;if(J(e))return a===e.roof_footprint?e:{...e,roof_footprint:a};if(!e.volumes.length)return e;const n=t?$o(e):void 0;if(n)return n;const s=[...e.volumes.map(o=>o.foundation),...e.structural_foundations??[]].reduce((o,l)=>l?Math.min(o,l.z_min_m):o,e.ground_z_m);return{...e,...{base_z_m:s},roof_footprint:a,projection:"native-building-visual-1",height_m:Ae(e),materials:e.volumes[0].materials,volumes:void 0,structural_features:void 0,structural_foundations:void 0}}const qe=[10,6,3],wn=[4,1.5,0],He=(e,t)=>Math.max(qe[e]/t,Math.min(qe[e],wn[e])),yo=.15,bn=2;function $n(e,t){return t[0]=yo/e,t[1]=bn*t[0],t}const Yn=9;function xn(e,t,a=0,n=1/0,s=1){const r=Ue(e);if(t*s<yo*(a===r?1.15:1))return r;const o=n<(a===0?.85:1)?1:0;return Math.max(o,Xo(t,a))}function kn(e,t,a=!1,n=1,s=!1){const r=Ue(e);if(e.yard)return xn(e,t,0,1/0,n);if(e.boardwalk)return s||n>=Te||t*n>=3?0:r;for(let o=a==="overview"?1:a?we:0;o<qe.length;o++)if(t>=He(o,n))return o;return s||n>=Te?we:r}const De=.2;function Xn(e,t,a,n=!1,s=1,r=!1){const o=kn(e,t,n,s,r);if(a<0||a===o||e.yard)return o;if(e.boardwalk){const d=3*(a===0?1-De:1+De);return r||s>=Te||t*s>=d?0:Ue(e)}const l=Ue(e),i=n==="overview"?1:n?we:0,c=1-De,f=1+De;if(a===l)return o!==l&&!r&&s<Te&&t<He(we,s)*f?l:o;if(a<i||a>=qe.length)return o;const h=a===i||t<He(a-1,s)*f,u=t>=He(a,s)*c||a===we&&(r||s>=Te);return h&&u?a:o}const jn=(e,t)=>e==="minimal"||(t?e==="flat"||e==="crafted"?"overview":!0:!1),Mn=`
float baseOcclusion(vec3 normal,vec3 p){
  if(abs(normalize(normal).y)>.5||p.y<-1000.)return 1.;
  return mix(.72,1.,smoothstep(0.,2.4,p.y));
}
uniform int uNight;
${Vo}
${Ko}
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
`,Sn=`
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
  if(c==20&&fp<.5){
    float brace=grainHash(floor(u)+3.3),slant=brace<.35?abs(f.x-f.y):brace>.75?abs(1.-f.x-f.y):1.;
    vec3 far=abs(vec3(f.x<.5?f.x:1.-f.x,f.y<.5?f.y:1.-f.y,slant))*vec3(cw.xy,.85*cw.x);
    vec3 beam=1.-smoothstep(vec3(.07)-.5*fp,vec3(.07)+.5*fp,far);
    color=mix(color,color*vec3(.47,.4,.34),.85*max(beam.x,max(beam.y,beam.z))*(1.-smoothstep(.12,.45,fp)));
  }
  return color*(1.+g);
}
`,Rn=`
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
`,Vn=`
  extra=vec3(0.);
  if(houseLayer<.5){extra=floor(base*.5);base-=2.*extra;}`,Tn=`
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
`,_n=`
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
`,Kn=`#version 300 es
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
  if(code<.5)code=lookCode;
  // extra: the snow (1 to 15) of the table, or the night light of a wall (16 to 31) with the place of its lit opening.
  float glow=mod(a.y,32.);
  extra=!swatch&&glow>15.5?vec3(glow,floor(a.y/32.),a.z):vec3(ink.a-16.*lookCode,0.,0.);
  if(swatch&&extra.x>.5)houseLayer=0.;
  // A plain opening: its style and its place on the rectangle (buildingsMesh.ts, opening), in the looks that draw it.
  bool opening=!swatch&&glow<15.5&&a.z>63.5;
  if(opening){
    float style=a.z-64.,leaf=style>31.5?${ao.toFixed(3)}:0.;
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
  planGrainFade=0.;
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
    // A strip of lot boundary: its normal is the side of the line the vertex lies on. It stays about a pixel wide however
    // far, and sinks into the ground before its block is left out: no width or presence ever jumps.
    float pixels=uYard.x/max((uProjection*vec4(uBlock.xy+place.xz,seat*uRise+place.y*uStand+uBlock.z,1.)).w,1.);
    float stand=smoothstep(uYard.y,uYard.z,pixels);
    place.xz+=n.xz*(stand*clamp(.42/pixels-.1,0.,1.2));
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
}`,Jn=`#version 300 es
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
${Mn}
${Sn}
${Rn}
${Tn}
${Jo}
${Ga}
${_n}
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
  if(houseLayer>.5)rgb=houseSurface(base,houseLayer,N,grainPosition,houseUv);
  else if(townGain>0.&&cls>.5&&cls<18.5)rgb=coverGrainMarks(base,cls,N,grainPosition,townGain,flatCoverDirection);
  else rgb=materialGrain(base,cls,N,grainPosition,fp);
  rgb=mix(rgb,base,planGrainFade);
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
}`;class Zn{constructor(t){this.gl=t}blocks=[];coming=[];bytes=0;source;templates=new Map;set(t){t!==this.source&&(this.release(this.coming),this.coming=[],t||(this.release(this.blocks),this.blocks=[]),this.source=t,this.pending=!!t?.blocks.length)}matches(t){return this.source===t}pending=!1;step(t,a){const n=this.source;if(!n||!this.pending)return;const s=this.gl,r=Ct(!0,n.light),o=Ct(!1,n.light);s.bindVertexArray(null);const l=(h,u=s.ARRAY_BUFFER)=>{const d=s.createBuffer();return s.bindBuffer(u,d),a?.(),s.bufferData(u,h,s.STATIC_DRAW),this.bytes+=h.byteLength,d};for(const h of[r,o])this.templates.has(h)||this.templates.set(h,{vertices:l(h.vertices),indices:l(h.indices,s.ELEMENT_ARRAY_BUFFER)});const i=this.templates.get(r),c=this.templates.get(o),f=(h,u,d)=>{const y=s.createVertexArray();s.bindVertexArray(y),s.bindBuffer(s.ARRAY_BUFFER,h.vertices),s.bindBuffer(s.ELEMENT_ARRAY_BUFFER,h.indices);for(let m=0;m<4;m++)s.enableVertexAttribArray(m),s.vertexAttribPointer(m,4,s.FLOAT,!1,Zo*4,m*16);const g=l(d);for(let m=0;m<3;m++){const p=5+m;s.enableVertexAttribArray(p),s.vertexAttribPointer(p,4,s.FLOAT,!1,zt*4,m*16),s.vertexAttribDivisor(p,1)}return{buffer:g,vao:y,indices:u.indices.length,count:d.length/zt}};do{const h=n.blocks[this.coming.length];this.coming.push({block:h,trunks:f(i,r,h.trunks),lobes:h.lobes.length?f(c,o,h.lobes):void 0})}while(this.coming.length<n.blocks.length&&performance.now()<t);this.coming.length===n.blocks.length&&(this.release(this.blocks),this.blocks=this.coming,this.coming=[],this.pending=!1),s.bindVertexArray(null),s.bindBuffer(s.ARRAY_BUFFER,null),s.bindBuffer(s.ELEMENT_ARRAY_BUFFER,null)}draw(t){const a=this.gl;a.bindVertexArray(t.trunks.vao),a.drawElementsInstanced(a.TRIANGLES,t.trunks.indices,a.UNSIGNED_SHORT,0,t.trunks.count);let n=t.trunks.indices*t.trunks.count/3;const s=t.lobes;return s&&(a.bindVertexArray(s.vao),a.drawElementsInstanced(a.TRIANGLES,s.indices,a.UNSIGNED_SHORT,0,s.count),n+=s.indices*s.count/3),n}release(t){const a=this.gl;for(const{block:n,trunks:s,lobes:r}of t)a.deleteVertexArray(s.vao),a.deleteBuffer(s.buffer),this.bytes-=n.trunks.byteLength,r&&(a.deleteVertexArray(r.vao),a.deleteBuffer(r.buffer),this.bytes-=n.lobes.byteLength)}drop(t=!1){if(t||this.set(void 0),this.blocks=[],this.coming=[],this.source=void 0,this.pending=!1,!t)for(const{vertices:a,indices:n}of this.templates.values())this.gl.deleteBuffer(a),this.gl.deleteBuffer(n);this.templates.clear(),this.bytes=0}}export{Re as A,Mn as B,Nn as C,Vn as F,Zn as G,On as H,Ha as L,_n as R,Jn as W,Yn as Y,Se as a,pt as b,yn as c,Sn as d,Tn as e,Ga as f,Bn as g,gn as h,Xe as i,We as j,qn as k,ne as l,Pn as m,Kn as n,Un as o,Gn as p,Wn as q,jn as r,Dn as s,Ue as t,Fn as u,xn as v,Hn as w,Xn as x,$n as y,Yt as z};
