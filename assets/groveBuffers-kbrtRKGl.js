import{aP as ao,aQ as no,aR as so,aS as ro,aT as io,aU as lo,aV as Ze,aW as co,aa as Z,aX as Ct,aY as De,aZ as zt,a8 as tt,a_ as Pt,J as ot,a$ as fo,b0 as Nt,n as vt,b1 as Ot,b2 as ho,b3 as Bt,b4 as Gt,b5 as Dt,ak as Wt,b6 as uo,b7 as pt,b8 as mo,b9 as go,ba as vo,bb as po,bc as bo,bd as yo,be as wo,ae as ko,bf as Mo,bg as xo,bh as So,bi as bt,bj as Ro,bk as yt}from"./studio-61AV6tP0.js";import{af as Ht,ag as we}from"./mapLabels-HoCOEZM1.js";import{$ as at}from"./cityEmbedOptions-Dsm_RaWC.js";import{g as To}from"./drawnLabels-BsNxtlOd.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const _o=.1,nt=e=>/^city3d:detail:(?:chimney|flue|flashing|skylight|plant)(?:$|[-@])/.test(e);function Ao({normal:e,points:t}){if(e[2]<.999*Math.hypot(...e))return!1;const[a,s,n]=t;return Math.abs((s[0]-a[0])*(n[1]-a[1])-(n[0]-a[0])*(s[1]-a[1]))/2>=_o}const Eo=/^city3d:tree:|^city3d:cover:(?:cuticle|pores|fungal)|^city3d:detail:lamella/,Io=.5;function Lo(e,t=!1,a=!1,s=!1){const n=new Uint8Array(e.length),r=s?new Uint8Array(e.length):void 0,o=new Map;for(let l=0;l<e.length;l++){const{surface:i,normal:c,points:h,material:f,materials:d,hiddenEdge:u,roofInk:b}=e[l],g=f??d.cladding;if(i!=="roof"||c[2]<=.001||(s?/^city3d:(road|water)/:/^city3d:(tree|road|water)/).test(g)||/^city3d:detail:stone-wall-/.test(g)||!t&&g.startsWith("city3d:wall")&&!Ao(e[l]))continue;r&&Eo.test(g)&&(r[l]=1);const p=h.map(v=>v.map(y=>Math.round(y*1e3)).join(",")),m=Math.hypot(...c);n[l]=b??7;for(let v=0;v<3;v++){const y=(v+1)%3,x=1<<v;if(y===u){n[l]&=~x;continue}const w=p[y],M=p[(v+2)%3],R=w<M?`${w}|${M}`:`${M}|${w}`,_=o.get(R);if(!_){o.set(R,{face:l,bit:x});continue}const P=e[_.face].normal,L=(c[0]*P[0]+c[1]*P[1]+c[2]*P[2])/(m*Math.hypot(...P));t||c===P||L>=.99999||r?.[l]&&r[_.face]&&L>=Io?(n[_.face]&=~(_.bit|_.bit<<3),n[l]&=~(x|x<<3)):a&&(n[_.face]|=(n[_.face]&_.bit)<<3,n[l]|=(n[l]&x)<<3)}}return n}const Va=5,wt=new WeakMap;function Co(e,t){let a=wt.get(e);if(!a){const s=[1/0,1/0,1/0,-1/0,-1/0,-1/0],n=(r,o,l)=>{s[0]=Math.min(s[0],r),s[1]=Math.min(s[1],o),s[2]=Math.min(s[2],l),s[3]=Math.max(s[3],r),s[4]=Math.max(s[4],o),s[5]=Math.max(s[5],l)};if(e.culture?.culture==="myconid-colony")for(const r of e.volumes){const o=ao(r,"myconid-colony");if(o!==r.roof_mesh)for(const l of o.faces)for(const i of l.vertices){const c=o.vertices[i];n(c.x,c.y,c.z)}}for(const[r,o]of no(e)??[])if(r===o.volume)for(const l of o.mesh.vertices)n(l.x,l.y,l.z);for(const r of so(e)?.mesh.vertices??[])n(r.x,r.y,r.z);for(const r of ro(e)?.mesh.vertices??[])n(r.x,r.y,r.z);for(const r of io(e)?.mesh.vertices??[])n(r.x,r.y,r.z);for(const r of e.volumes)lo(e,r,o=>{for(const l of o.points)n(...l)});wt.set(e,s),a=s}for(let s=0;s<3;s++)t[s]=Math.min(t[s],a[s]),t[s+3]=Math.max(t[s+3],a[s+3])}const zo={stone:"rubble",ashlar:"ashlar",coral:"coral",earth:"earth",plaster:"lime",brick:"brick",timber:"boards",wood:"boards",wattle:"wattle",bamboo:"bamboo",hide:"hide",felt:"felt",trunk:"treeBark",steel:"steel",glass:"glass",concrete:"concrete",snow:"snow",door:"door",window:"window"},Ft=new Map;function I(e,t){for(const a of e.split(" "))Ft.set(a,t)}I("indian-temple dravidian-temple south-asian-metropolis",{rubble:"coursedStone",brick:"handBrick"});I("rajput-fort",{rubble:"sandstone",brick:"handBrick"});I("mongol-ordu nomad-camp",{hide:"felt"});I("tibetan-monastery himalayan-terraces",{rubble:"slate",lime:"whitewash"});I("elven",{boards:"treeBark"});I("native-iroquoian",{boards:"barkSheets"});I("myconid-colony biopunk-organic-city",{boards:"stem",wattle:"stem",lime:"stem"});I("merfolk-tidal swahili-stone-town",{rubble:"coral",lime:"whitewash"});I("wizard-city necropolis dwarven",{rubble:"ashlar"});I("inca giant-hold",{rubble:"cyclopean"});I("duergar-hold",{rubble:"slate",steel:"iron"});I("drow-enclave",{rubble:"obsidian"});I("medina persian al-andalus hadhrami-tower roman-core byzantine-greek",{lime:"whitewash",brick:"handBrick"});I("sahel ksar-oasis hausa-kano native-pueblo egyptian-planned",{earth:"clay"});I("european-organic bastide halfling garden-city",{lime:"timberInfill"});I("newar ottoman chinese korean japanese-jokamachi vietnamese-citadel javanese-courts",{boards:"oiledWood",brick:"handBrick"});I("norse-ringfort barbarian-norse slavic-gord russian-kremlin",{boards:"logs"});I("goblin-warren orcish lizardfolk-swamp",{boards:"salvagedWood"});I("industrial-victorian hanseatic flemish-cloth-town italian-comune",{brick:"handBrick"});I("dystopian-brutalism modernist-functionalist",{concrete:"boardConcrete",door:"metalDoor",window:"metalWindow"});I("dieselpunk post-apocalyptic-ruins",{boards:"salvagedWood",steel:"iron",door:"metalDoor",window:"metalWindow"});I("cyberpunk futuristic-space-colony corporate-arcology atompunk-retrofuturist solarpunk global-high-rise gulf-contemporary chinese-megacity korean-high-rise japanese-contemporary",{steel:"enamel",door:"metalDoor",window:"metalWindow"});function Ut(e,t){const a=zo[t]??"lime";return Ft.get(e)?.[a]??a}function Po(e){let t=e+1>>>0;const a=()=>(t=Math.imul(t,1664525)+1013904223>>>0)/4294967296,s=Float32Array.from({length:256*256},()=>a()*2-1),n=(o,l,i=0)=>s[((l+37*i&255)<<8)+(o+61*i&255)];return{rand:a,cell:n,noise:(o,l,i,c,h=0)=>{const f=o*i,d=l*c,u=Math.floor(f),b=Math.floor(d);let g=f-u,p=d-b;g*=g*(3-2*g),p*=p*(3-2*p);const m=u&i-1,v=u+1&i-1,y=b&c-1,x=b+1&c-1,w=n(m,y,h)*(1-g)+n(v,y,h)*g,M=n(m,x,h)*(1-g)+n(v,x,h)*g;return w+(M-w)*p}}}const Qe=e=>e-Math.floor(e),z=e=>Math.max(0,Math.min(1,e)),j=e=>Math.min(Qe(e),1-Qe(e));function No(e,t){const a=e==="brick"||e==="handBrick",s=e==="coursedStone",n=s||e==="rubble"||e==="slate"||e==="coral",r=a?36:e==="slate"?18:n?12:8,o=a?13:n?6:4,l=e==="handBrick";return(i,c,h)=>{const f=c+(n?.011:.0016)*t.noise(i,c,8,8,1),d=Math.floor(f*r),u=(d%r+r)%r,b=n?.048*t.noise(i,c,8,16,4):0,g=o*(l&&u%4===3?2:1),p=u%2*.5+(n?t.cell(1,u,9)*.26:0),m=(i+b)*g+p,v=Math.floor(m),y=t.cell((v%g+g)%g,u,3),x=Math.min(j(m)/g,j(f*r)/r),w=z(1-x/(a?.0023:.0038)),M=z(1-x/(n?.011:.005));if(a&&(h.r+=y*5,h.b-=y*6),s||e==="sandstone"){const _=t.noise(i,c,4,32,7);return h.r+=y*3,h.b-=y*2,209+y*6+_*5+h.cloud*5+h.speckle*3-w*13-M*3}if(e==="coral"){const _=z((t.noise(i,c,64,64,2)-.38)*3);return h.r+=3*_,h.b-=2*_,211+h.cloud*6+y*3-w*9-M*3-_*12+h.speckle*5}const R=e==="ashlar"?z((t.noise(i,c,16,16,4)+y*.18)*1.8)*3.6*Math.sin(2*Math.PI*(96*i+(y>0?48:-48)*c+y)):0;return 212+y*(a?10:7)+h.cloud*7+h.speckle*4+R-w*(e==="snow"?6:18)-M*(n?9:4)}}function Oo(e){return(t,a,s)=>{const n=3*t+.032*e.noise(t,a,16,8,5),r=5*a+.023*s.cloud,o=Math.floor(n),l=Math.floor(r);let i=10,c=10,h=0;for(let d=l-1;d<=l+1;d++)for(let u=o-1;u<=o+1;u++){const b=(u+6)%3,g=(d+10)%5,p=u+.5+.33*e.cell(b,g,1)-n,m=d+.5+.29*e.cell(b,g,2)-r,v=p*p+m*m;v<i?(c=i,i=v,h=e.cell(b,g,0)):v<c&&(c=v)}const f=c-i;return 211+h*8+s.cloud*8+s.speckle*5-z(1-f/.065)*20-z(1-f/.16)*5}}function Bo(e,t){const a=e==="logs",s=e==="treeBark"||e==="barkSheets",n=a?11:e==="door"?19:s?4:15;return(r,o,l)=>{const i=a?o:r,c=a?r:o,h=t.noise(i,c,8,2,1),f=t.noise(i,c,16,4,7),d=i+h*(s?.028:.007)+f*(s?.009:.002),u=t.noise(d,c,64,4,9)*.67+t.noise(d,c,128,8,2)*.33;if(s){const x=z((u-.07)*2.3);let w=0;if(e==="barkSheets"){const M=i*4+f*.14,R=(Math.floor(M)+4)%4,_=2*c+t.cell(R,1,2)*.46+.026*h;w=Math.max(z(1-j(M)*48),z(1-j(_)*65))}return l.r+=3*h,l.g+=1,l.b-=3*h,210+l.cloud*10+h*9+u*6-x*26-w*12+l.speckle*5}const b=i*n,g=Math.floor(b)%n,p=z(1-j(b)*(a?11:19)),m=t.cell(g,3,1);l.r+=m*3+2,l.b-=m*5+3;const v=a?8*Math.cos((Qe(b)-.4)*2*Math.PI):0,y=e==="salvagedWood"?18:e==="oiledWood"?8:12;return 210+v+u*y+m*7+l.cloud*6+l.speckle*3-p*(e==="door"?36:22)}}function Go(e,t){const a=e==="whitewash"||e==="lime"||e==="timberInfill";return(s,n,r)=>{const o=t.noise(s,n+.012*r.cloud,16,32,3),l=t.noise(s,n,8,4,5),i=Math.max(0,l*.65+r.cloud*.65-.16);if(r.r+=(a?2:5)*o,r.b-=(a?2:4)*o,e==="timberInfill"){const h=j(s*2+o*.004);if(h<.031)return r.r+=8,r.b-=9,136+t.noise(s,n,128,4,2)*13+z(h/.007)*7}const c=a?0:Math.max(0,r.speckle-.35)*(e==="clay"?6:14);return(e==="whitewash"?217:211)+r.cloud*7+o*(a?4:7)+i*12+r.speckle*4-c}}function Do(e,t){const a=e==="felt";return(s,n,r)=>{const o=t.noise(s,n,4,2,3),l=t.noise(s+.022*o,n,16,4,1),i=t.noise(s+.031*r.cloud,n,64,32,2),c=j(2*s+.06*o),h=z(1-c/.016),f=Math.exp(-c*c*390),d=a?i*7+r.speckle*6:i*3+r.speckle*3;return r.r+=2+o*2,r.b-=3+o*2,212+r.cloud*9+l*6+d-h*11-f*4}}function Wo(e,t){return(a,s,n)=>{const r=a+.031*t.noise(a,s,4,2,4)+.008*n.cloud,o=t.noise(r,s,32,4,3)+.4*t.noise(r,s,64,8,1);if(e==="obsidian"){const c=z((Math.abs(o)-.56)*3);return n.b+=6*c,n.r+=3*c,208+n.cloud*10+c*12+n.speckle*4}const l=z((-n.cloud-.21)*1.9);n.r+=l*6,n.g-=l*4,n.b+=l*3;const i=t.noise(r+o*.003,s,128,8,7);return 213+n.cloud*8+o*9+i*(3+l*4)+n.speckle*3-l*9}}function Ho(e,t){return(a,s,n)=>{const r=s+.002*t.noise(a,s,8,16,1),o=e==="bamboo"?48:62,l=r*o,i=Math.floor(s*o)+Math.floor(a*16),c=e==="wattle"?z(1-j(a*16+.012*n.cloud)*26)*(i&1?8:-8):0;return 213+n.cloud*6+n.speckle*4+4*Math.sin(l*2*Math.PI)-15*z(1-j(l)*10)+c}}function Fo(e,t){const a=e==="glass"||e==="window"||e==="metalWindow",s=e==="concrete"||e==="boardConcrete",n=e==="window"?12:e==="metalWindow"?4:e==="glass"?3:e==="metalDoor"?4:2,r=e==="window"?10:e==="metalWindow"?5:2;return(o,l,i)=>{const c=o*n,h=l*r,f=Math.floor(c),d=Math.floor(h),u=t.cell(f,d,1),b=Math.min(j(c)/n,j(h)/r);if(a){const y=t.noise(o+.015*u,l,2,4,3),x=z(1-b/(e==="window"?.0048:.007));return i.r-=8+y*5,i.b+=8,i.g+=2,210+y*20+u*8-x*49+i.speckle}const g=z(1-b/(s?.003:.004)),p=t.noise(o,l,64,4,5),m=e==="boardConcrete"?4*p-5*z(1-j(o*18)*14):0,v=e==="iron"?z((.42-b*25)*(i.cloud+.8)):0;return i.r+=v*20,i.g-=v*5,i.b-=v*15,e==="enamel"&&(i.g+=2,i.b+=4),211+i.cloud*(s?7:3)+u*4+m-g*16+i.speckle*(s?5:2)}}function Uo(e,t){switch(e){case"brick":case"handBrick":case"coursedStone":case"sandstone":case"rubble":case"ashlar":case"slate":case"snow":case"coral":return No(e,t);case"cyclopean":return Oo(t);case"boards":case"logs":case"oiledWood":case"salvagedWood":case"door":case"treeBark":case"barkSheets":return Bo(e,t);case"felt":case"hide":return Do(e,t);case"wattle":case"bamboo":return Ho(e,t);case"stem":case"obsidian":return Wo(e,t);case"concrete":case"boardConcrete":case"glass":case"steel":case"iron":case"enamel":case"window":case"metalWindow":case"metalDoor":return Fo(e,t);default:return Go(e,t)}}function $o(e,t,a,s,n=0){const r=Ut(a,s);let o=n|0;for(let d=0;d<r.length;d++)o=Math.imul(31,o)+r.charCodeAt(d);const l=Po(o),i=Uo(r,l),c=e.createImageData(t,t),h=c.data,f={cloud:0,speckle:0,r:0,g:0,b:0};for(let d=0,u=0;d<t;d++){const b=(d+.5)/t;for(let g=0;g<t;g++,u+=4){const p=(g+.5)/t;f.cloud=.55*l.noise(p,b,4,4)+.29*l.noise(p,b,8,8,1)+.16*l.noise(p,b,16,16,2),f.speckle=(l.rand()-.5)*1.3+l.noise(p,b,64,64,5)*.35,f.r=f.g=f.b=0;const m=i(p,b,f);h[u]=m+f.r,h[u+1]=m+f.g,h[u+2]=m+f.b,h[u+3]=255}}e.putImageData(c,0,0)}const ie=256,st=2*Math.PI,N=e=>`rgb(${Math.round(e)} ${Math.round(e)} ${Math.round(e)})`,Y=(e,t,a,s)=>`rgb(${Math.round(e+t)} ${Math.round(e+a)} ${Math.round(e+s)})`,Oe=(e,t)=>(e%t+t)%t,Yo=new Set([...co,"leaf-scale","obsidian","riveted","service-panel","cassette","glazing","solar","canopy","snow","bitumen","fungal","cuticle","pores","membrane"]),Xo=new Set(["indian-temple","dravidian-temple","rajput-fort","south-asian-metropolis"]),kt={"MAT-TILE-CLAY":"tile","MAT-PLASTER-LIME":"plaster","MAT-SLATE":"slate","MAT-STONE-ASHLAR":"stone","MAT-STONE-DRY":"stone","MAT-STONE-MORTAR":"stone","MAT-BASALT":"stone","MAT-LIMESTONE":"stone","MAT-THATCH":"thatch","MAT-REED":"reed","MAT-PALM":"palm","MAT-BARK":"bark","MAT-BAMBOO":"bamboo","MAT-WOOD-SHINGLES":"shingle","MAT-FELT":"felt","MAT-HIDE":"hide","MAT-TURF":"turf","MAT-MUD-PLASTER":"earth"};function Mt(e,t){const a=Math.abs(e[2])/(Math.hypot(e[0],e[1],e[2])||1);return a>.995?"terrace":a<.72&&/^(?:worship\.(?:temple|shrine)(?:\.|$)|(?:vimana|gopuram)$)/.test(t)?"tower":"pitch"}function jo(e,t,a="pitch",s){if(t==="cuticle"||t==="pores")return t;const n=kt[t]??t;if(Xo.has(e)){if(n==="tile")return a==="terrace"?"terrace-clay":e==="south-asian-metropolis"?"pressed-clay":"country-clay";if(n==="MAT-BURNT-BRICK")return a==="terrace"?"terrace-clay":"brick-courses";if(n==="stone"||n==="slab")return a==="tower"?"dressed-courses":a==="terrace"?e==="rajput-fort"?"sandstone-flags":"stone-flags":"roof-slabs";if((n==="plaster"||n==="lime")&&a==="terrace")return"lime-terrace"}const r=kt[t]??s??t,o=/^(?:zinc|metal|lead|bitumen|glass|fungal|snow|ruin)$/.test(r)?r:Ze(r,a==="terrace",e)??r;if(["lime","felt","metal","steel","zinc","glass","bitumen","plaster"].includes(o)){if(e==="futuristic-space-colony"||e==="corporate-arcology")return o==="glass"?"glazing":"cassette";if(e==="cyberpunk")return"service-panel";if(e==="solarpunk"&&o!=="plaster")return"solar";if(e==="duergar-hold"||e==="dieselpunk"||e==="dwarven"||e==="gnomish")return"riveted";if(e==="biopunk-organic-city")return"membrane";if(e==="myconid-colony")return"fungal"}if((e==="elven"||e==="merfolk-tidal")&&["tile","slate","shingle","palm"].includes(o))return"leaf-scale";if(e==="drow-enclave"&&["slab","slate","stone","paving"].includes(o))return"obsidian";if(o==="tile")return Ze("tile",!1,e)??"tile";switch(o){case"plaster":return"lime";case"lead":case"zinc":case"steel":return"metal";case"glass":return"glazing";case"ruin":case"stone":return"slab";case"wood":return"shingle";case"fabric":return"felt";default:return Yo.has(o)?o:""}}function We(e){let t=e|0;return()=>(t=Math.imul(t,1664525)+1013904223|0,(t>>>0)/4294967296)}function Q(e,t,a,s,n,r){const o=ie/t,l=ie/a;for(let i=a;i>=-1;i--){const c=Oe(i,a);for(let h=-1;h<=t;h++){const f=Oe(h,t);e.save(),e.translate((h+(s?(c&1)*.5:0))*o,i*l),r(o,l,We(n^Math.imul(f+1,1757159915)^Math.imul(c+1,739982445)),f,c),e.restore()}}}function T(e,t,a,s,n,r,o){e.strokeStyle=N(t),e.lineWidth=a,e.beginPath(),e.moveTo(s,n),e.lineTo(r,o),e.stroke()}function qo(e,t,a){const s=t==="brick-courses",n=s||t==="terrace-clay",r=t==="sandstone-flags",o=s?12:n?10:t==="paving"?6:4,l=s?31:n?12:t==="dressed-courses"?11:t==="roof-slabs"?7:5,i=t==="roof-slabs"?1.2:.55,c=(h,f)=>We(a^Math.imul(Oe(h,o)+1,1757159915)^Math.imul(Oe(f,l)+1,739982445))()-.5;Q(e,o,l,!0,a,(h,f,d,u,b)=>{const g=c(u,b)*h*.3,p=h+c(u+1,b)*h*.3,m=c(0,b)*f*.22,v=f+c(0,b+1)*f*.22,y=207+(d()-.5)*(n?17:9);if(e.fillStyle=n?Y(y,13,-3,-13):r?Y(y,8,1,-11):Y(y,1,0,-2),e.fillRect(g,m,p-g+.2,v-m+.2),T(e,y-32,i,g+.2,m,g+.2,v),T(e,y-34,i,g,v-.4,p,v-.4),!n)for(let x=0;x<8;x++){const w=g+(p-g)*d(),M=m+(v-m)*d();T(e,y+(d()-.5)*20,.45,w,M,Math.min(p,w+1+d()*3),M+.3)}})}function Vo(e,t,a){Q(e,t?12:16,t?8:9,!1,a,(s,n,r,o)=>{const l=204+(r()-.5)*(t?13:22),i=b=>Y(l+b,15,-2,-14);e.translate(0,n*.32*We(a^Math.imul(o+1,2246822507))());const c=e.createLinearGradient(0,0,s,0);for(const[b,g]of t?[[0,-19],[.13,5],[.24,2],[.32,-7],[.38,3],[.62,3],[.69,-7],[.77,3],[.9,4],[1,-16]]:[[0,3],[.28,-7],[.54,-2],[.8,6],[1,1]])c.addColorStop(b,i(g));if(e.fillStyle=c,e.fillRect(0,0,s+.2,n+.3),T(e,l-25,.8,s*.05,n-1.4,s*.57,n-.8),t)return;const h=s*(.56+r()*.045),f=s*.98,d=.055*s,u=e.createLinearGradient(h-d,0,f,0);u.addColorStop(0,i(-24)),u.addColorStop(.36,i(14)),u.addColorStop(.62,i(8)),u.addColorStop(1,i(-15)),e.beginPath(),e.moveTo(h,0),e.lineTo(f-d,0),e.lineTo(f,n-1),e.quadraticCurveTo((h+f)/2,n+1.3,h-d,n-.7),e.closePath(),e.fillStyle=u,e.fill(),T(e,l-32,1,h-d,n-.65,f,n-1.05)})}function Ko(e,t){Q(e,4,4,!1,t,(a,s,n)=>{for(let r=0;r<5;r++){const o=n()*a,l=n()*s;e.beginPath(),e.moveTo(o,l),e.quadraticCurveTo(o+a*.14,l-s*.1,o+a*.29,l-s*.07),e.strokeStyle=N(205+n()*8),e.lineWidth=.7+n()*1.1,e.stroke()}})}function Jo(e,t,a){const s=t==="shingle",n=t==="leaf-scale",r=t==="slab"||t==="obsidian";Q(e,r?6:n?9:13,n?8:12,!0,a,(i,c,h)=>{const f=192+h()*35,d=c+h()*(r?2.4:1.5),u=n?c*.36:t==="tile"?c*.14:h()*1.5,b=.7+h()*.7,g=.45+h()*.45,p=i-.45;e.fillStyle=N(115),e.fillRect(0,0,i,c),e.beginPath(),e.moveTo(g,-.5),e.lineTo(p,-.5),e.lineTo(p,d-u),e.quadraticCurveTo(i*.84,d,i*.5,d+u*.2),e.lineTo(g+i*.09,d-u*.35),e.lineTo(g,d-u-h()*1.6),e.closePath();const m=e.createLinearGradient(0,0,0,d);if(m.addColorStop(0,N(f-18)),m.addColorStop(.35,N(f)),m.addColorStop(.91,N(f+4)),m.addColorStop(1,N(f-18)),e.strokeStyle=N(124),e.lineWidth=b*2,e.stroke(),e.fillStyle=m,e.fill(),e.clip(),t==="tile"&&h()<.34&&(e.fillStyle=h()<.6?"rgba(172,87,42,.21)":"rgba(242,180,110,.19)",e.fillRect(0,0,i,d)),n){e.fillStyle=h()<.27?"rgba(220,188,108,.26)":"rgba(82,159,141,.17)",e.fillRect(0,0,i,d),T(e,f+14,.8,i*.5,1,i*.5,d);for(let v=1;v<=4;v++){const y=v*c/5;T(e,f-15,.7,0,y-4,i*.5,y+3),T(e,f-15,.7,i,y-4,i*.5,y+3)}}else if(s){for(let v=0;v<12;v++){const y=h()*i,x=h()*c;T(e,f+(h()-.54)*54,.3+h()*.8,y,x-c*.65,y+h()*1.5,x+c*.75)}if(h()<.5){const v=i*(.2+.6*h());T(e,f-52,.75,v,d,v+.5,d-c*(.15+h()*.5))}}else if(r||t==="slate"){for(let v=0;v<4;v++){const y=i*h(),x=c*h();T(e,f+(h()-.48)*48,.4+h()*.7,y-i*.2,x+c*.1,y+i*.28,x-c*.08)}t==="obsidian"&&(e.fillStyle=Y(f-20,15,-15,27),e.beginPath(),e.moveTo(i,c*.28),e.lineTo(i,c),e.lineTo(i*.64,c),e.fill(),e.strokeStyle="rgba(225,151,231,.72)",e.lineWidth=.9,e.beginPath(),e.moveTo(i,c*.28),e.lineTo(i*.64,c),e.stroke())}n||T(e,f+15,.8,i*.13,d-1.6,i*(.53+h()*.31),d-1.5)})}function Zo(e,t,a){const s=t==="glazed",n=t==="bamboo";Q(e,n?25:s?11:10,n?1:8,!1,a,(r,o,l)=>{const i=191+l()*(s?15:32),c=e.createLinearGradient(0,0,r,0);for(const[h,f]of[[0,-39],[.09,-18],[.28,4],[.53,10],[.61,-39],[.69,8],[.76,s?38:27],[.85,7],[1,-39]]){const d=i+f;c.addColorStop(h,s?Y(d,-20+f*.18,7,5+f*.18):n?N(d):Y(d,12,-2,-13))}if(e.fillStyle=c,e.fillRect(0,0,r+.1,o+.1),n){const h=l()*32;for(let f=h;f<o;f+=o/8)T(e,i-33,1.8,.4,f,r-.4,f+.4),T(e,i+18,.7,.6,f+.8,r-.8,f+1.2)}else e.strokeStyle=N(i-52),e.lineWidth=1.45,e.beginPath(),e.moveTo(0,o-1.6),e.quadraticCurveTo(.32*r,o+.8,.61*r,o-1.3),e.quadraticCurveTo(.78*r,o-4.7,r,o-1.6),e.stroke(),T(e,i+20,.6,r*.68,o-2.8,r*.8,o-3.65)})}function Qo(e,t,a){const s=t==="palm",n=t==="reed";Q(e,s?10:13,s?6:4,!0,a,(r,o,l)=>{const i=r*(.4+l()*.2),c=(l()-.5)*r*.29,h=o*(.95+l()*.17);for(let f=0;f<(s?34:71);f++){const d=l()-.5,u=i+d*r*1.33,b=h-(s?Math.abs(d)*o*.45:0)+l()*o*.12,g=s?i:u+c+(l()-.5)*3,p=s?Math.abs(d)*-o*.6:-o*l()*.22,m=160+l()*81;T(e,m,s?2.1:n?.65:.9,g,p,u+c,b),T(e,m-32,s?.75:.5,u+c,b-1.3,u+c,b+.25)}s&&T(e,225,1,i,0,i+c,h)})}function ea(e,t){e.fillStyle=N(147),e.fillRect(0,0,ie,ie);for(let a=0;a<2;a++)Q(e,5,6,!0,t^Math.imul(a,2135587861),(s,n,r)=>{e.translate(s*r(),n*r()),e.rotate(r()*st);for(let o=0;o<4;o++){e.rotate(.9+r());const l=n*(.55+r()*.44);T(e,151+a*15,1.25,0,0,0,l);for(let i=0;i<5;i++)for(const c of[-1,1]){const h=(i+.7)*l/5,f=(5+r()*5)*(1-.09*i),d=160+a*22+r()*48,u=f*c*.58,b=h+f*.44;e.beginPath(),e.moveTo(0,h),e.quadraticCurveTo(u,h-1.6,f*c,h+f*.65),e.quadraticCurveTo(u,b+3,0,h),e.fillStyle=a?Y(d,4,14,-24):Y(d,-13,7,-6),e.fill(),T(e,d+15,.45,0,h,u,b)}}})}function ta(e,t){Q(e,3,2,!0,t,(a,s,n)=>{const r=199+n()*15;e.fillStyle=Y(r,4,0,-7),e.fillRect(0,0,a,s+.5);for(let o=0;o<65;o++){const l=n()*a,i=n()*s,c=Math.min(s,i+6+n()*50),h=(n()-.5)*3.8;e.beginPath(),e.moveTo(l,i),e.bezierCurveTo(l+h,i+4,l-h,c-5,l+h*.45,c),e.strokeStyle=N(r+(n()-.58)*37),e.lineWidth=.4+n()*1.15,e.stroke()}e.beginPath(),e.moveTo(0,s-1.2);for(let o=1;o<=9;o++)e.lineTo(o*a/9,s-n()*1.8);e.strokeStyle=N(r-25),e.lineWidth=1,e.stroke(),T(e,r-18,.9,.5,s*.15,.8,s)})}function oa(e,t,a){Q(e,8,8,!1,a,(s,n,r)=>{for(let o=0;o<(t?3:38);o++){const l=s*r(),i=n*r(),c=r()*st,h=t?s*(.22+r()*.42):.8+r()*2.1,f=Math.cos(c)*h,d=Math.sin(c)*h,u=208+(r()-.55)*(t?22:32);e.beginPath(),e.moveTo(l,i),e.quadraticCurveTo(l+f*.57-d*.09,i+d*.54+f*.09,l+f,i+d),e.strokeStyle=Y(u,2,0,-3),e.lineWidth=t?.7:.45,e.stroke()}})}function aa(e,t,a){const s=t==="glazing"||t==="solar",n=t==="riveted"||t==="cassette"||t==="service-panel";Q(e,s||n?3:6,s?4:n?3:2,!s,a,(r,o,l)=>{const i=199+l()*19,c=e.createLinearGradient(0,0,r,s?o*.63:0),h=f=>t==="solar"?Y(f,-32,-7,21):s?Y(f,-18,5,11):N(f);if(c.addColorStop(0,h(i-(s?27:12))),c.addColorStop(.44,s?Y(i+6,-2,12,22):N(i+5)),c.addColorStop(.46,h(i+(s?2:5))),c.addColorStop(1,h(i-4)),e.fillStyle=c,e.fillRect(0,0,r+.2,o+.2),T(e,i-(s?81:47),s?3.3:2.4,1.5,0,1.5,o),T(e,i+26,1,3,0,3,o),T(e,i-46,s?2.7:1.2,0,o-1,r,o-1),n){for(const f of[6,r-5])for(const d of[5,o-6])e.fillStyle=N(i-63),e.beginPath(),e.arc(f,d,1.35,0,st),e.fill(),e.fillStyle=N(i+25),e.fillRect(f-.7,d-.9,1.1,.9);if(t==="service-panel"&&l()<.42){e.fillStyle=N(i-21),e.fillRect(r*.3,o*.28,r*.43,o*.38);for(let f=0;f<6;f++)T(e,i-66,1.5,r*.34,o*.32+f*o*.052,r*.69,o*.32+f*o*.052);e.fillStyle="#685e66",e.fillRect(r*.29,o*.68,r*.36,4),e.fillStyle=l()<.7?"#83f3ec":"#ffc98b",e.fillRect(r*.31,o*.68+.7,r*.26,2.4)}else if(t==="cassette"){const f=o*.78;T(e,i-21,1.25,6,f,r*.3,f),T(e,i-21,1.25,r*.3,f,r*.36,f+5),T(e,i-21,1.25,r*.36,f+5,r-7,f+5),e.fillStyle=l()<.78?"#81c9db":"#dcaa6b",e.fillRect(r*.4,f+3.5,r*.23,2.5)}}else if(t==="solar"){for(let f=1;f<8;f++)T(e,i-34,.85,f*r/8,1,f*r/8,o-2);for(let f=1;f<6;f++)T(e,i+15,.65,3,f*o/6,r,f*o/6)}})}function je(e,t,a){const s=e+1,n=new Float32Array(s*(t+1));for(let r=0;r<t;r++){for(let o=0;o<e;o++)n[r*s+o]=a()-.5;n[r*s+e]=n[r*s]}return n.copyWithin(t*s,0,s),(r,o)=>{const l=r*e,i=o*t,c=Math.floor(l),h=Math.floor(i),f=h*s+c,d=l-c,u=i-h,b=d*d*(3-2*d),g=u*u*(3-2*u),p=n[f]+(n[f+1]-n[f])*b,m=n[f+s]+(n[f+s+1]-n[f+s])*b;return p+(m-p)*g}}function na(e,t,a,s=0){let n=s|0;for(let v=0;v<a.length;v++)n=Math.imul(n,31)+a.charCodeAt(v)|0;switch(e.save(),e.scale(t/ie,t/ie),e.fillStyle=N(209),e.fillRect(0,0,ie,ie),a){case"tile":case"slate":case"slab":case"shingle":case"obsidian":case"leaf-scale":Jo(e,a,n);break;case"paving":case"brick-courses":case"terrace-clay":case"stone-flags":case"sandstone-flags":case"roof-slabs":case"dressed-courses":qo(e,a,n);break;case"country-clay":case"pressed-clay":Vo(e,a==="pressed-clay",n);break;case"lime-terrace":Ko(e,n);break;case"bark":ta(e,n);break;case"felt":case"hide":oa(e,a==="hide",n);break;case"pantile":case"glazed":case"bamboo":Zo(e,a,n);break;case"palm":case"thatch":case"reed":Qo(e,a,n);break;case"canopy":ea(e,n);break;case"metal":case"riveted":case"cassette":case"service-panel":case"glazing":case"solar":case"bitumen":aa(e,a,n);break}e.restore();const r=We(n^199907593),o=a==="turf",l=a==="fungal"||a==="membrane",i=a==="felt"||a==="hide",c=a==="earth"||a==="bitumen",h=a==="shingle"||a==="bark",f=je(5,a==="snow"?9:5,r),d=je(o?39:a==="fungal"?10:18,o?30:a==="fungal"?9:16,r),u=je(h?112:84,h?9:79,r),b=e.getImageData(0,0,t,t),g=b.data;let p=0;for(let v=0;v<t;v++){const y=(v+.5)/t;for(let x=0;x<t;x++){const w=(x+.5)/t,M=(v*t+x)*4,R=d(w,y),_=u(w,y);let P=0,L=0,O=0,$=0;if(l)if(a==="fungal"){const W=Math.max(0,Math.min(1,(R+_*.075-.24)*8));P=22*W+R*6,L=4+10*W,O=-2+8*W,$=-4+3*W}else{const W=Math.abs(R+.12*_);P=W<.034?18:W<.069?-13:R*34,W<.034?(L=-32,O=28,$=8):(L=6,O=-4,$=10)}else if(a==="cuticle")P=3.8*Math.sin(2*Math.PI*(y*28+f(w,y)*1.8+R*.38))+4*R,L=3*R,$=-3*R;else if(a==="pores"){const W=Math.cos(2*Math.PI*w*53+R)*Math.cos(2*Math.PI*y*48+.6*_);P=-11*Math.max(0,(W-.4)/.6)}else o?(L=46*R-6,O=10,$=-18-18*R):a==="earth"&&Math.abs(R+.07*_)<.015&&f(w,y)>.1&&(P=-23);const V=P+(o?38:i?12:19)*f(w,y)+(o?60:i?5:11)*R+(o||h?31:c?22:i?6:10)*_+(r()-.5)*(c?24:o?19:i?5:9);g[M]+=V+L,g[M+1]+=V+O,g[M+2]+=V+$,p+=.2126*g[M]+.7152*g[M+1]+.0722*g[M+2]}}const m=209-p/(t*t);for(let v=0;v<g.length;v+=4)g[v]+=m,g[v+1]+=m,g[v+2]+=m;e.putImageData(b,0,0)}const ue=256,me=128,xt=1+Math.log2(ue),ee=[],St=new Map;function ce(e,t,a,s,n){const r=e==="roof"?jo(t,a,s,n):Ut(t,a);if(!r)return 0;const o=e+"/"+r,l=St.get(o);return l!==void 0?l:ee.length===me?0:(ee.push({kind:e,culture:t,material:a,style:r}),St.set(o,ee.length),ee.length)}const Ka=()=>ee.length,sa={rubble:[0,0,.95],coursedStone:[0,0,.16],sandstone:[0,1,.14],barkSheets:[1,0,.89],bark:[1,0,.82],lime:[0,1,.86],"lime-terrace":[0,1,.28],whitewash:[0,1,.9],timberInfill:[0,1,.3],felt:[1,1,.84]};let he;function ra(){return he||(he=new Image,he.src=new URL(""+new URL("houseMaterials-Bg59hmf7.webp",import.meta.url).href,import.meta.url).href),he}const et=new Set;function ia(e){if(!(!et.delete(e)||et.size)){for(const t of ee)t.mips=void 0;he=void 0}}function la(e,t){const a=ee[e-1];if(!a||typeof document>"u")return[];if(t&&et.add(t),a.mips)return a.mips;const s=sa[a.style],n=s&&typeof Image<"u"?ra():void 0;if(n&&!n.complete)return[];const r=[];for(let o=ue;o>=1;o/=2){const l=document.createElement("canvas");l.width=l.height=o;const i=l.getContext("2d");if(!i)return[];if(r.length)i.drawImage(r[r.length-1],0,0,o,o);else if(a.kind==="roof"?na(i,o,a.style):$o(i,o,a.culture,a.material),n&&s&&n.naturalWidth){const c=n.naturalWidth/2;i.globalAlpha=s[2],i.drawImage(n,s[0]*c,s[1]*c,c,c,0,0,o,o),i.globalAlpha=1}r.push(l)}return a.mips=r,r}class Ja{constructor(t){this.gl=t}texture;ready=0;charge;step(t){if(this.ready>=ee.length)return!0;const a=la(this.ready+1,this);if(!a.length)return!he||he.complete;const s=this.gl;if(this.texture)s.bindTexture(s.TEXTURE_2D_ARRAY,this.texture);else{if(this.texture=s.createTexture()??void 0,!this.texture)return!0;s.bindTexture(s.TEXTURE_2D_ARRAY,this.texture),t?.(),s.texStorage3D(s.TEXTURE_2D_ARRAY,xt,s.RGBA8,ue,ue,me),this.charge=To(s).ledger.charge({owner:"houses:surfaces",priority:"required",format:"RGBA8",width:ue,height:ue,layers:me,levels:xt}),s.texParameteri(s.TEXTURE_2D_ARRAY,s.TEXTURE_MIN_FILTER,s.LINEAR_MIPMAP_LINEAR),s.texParameteri(s.TEXTURE_2D_ARRAY,s.TEXTURE_MAG_FILTER,s.LINEAR),s.texParameteri(s.TEXTURE_2D_ARRAY,s.TEXTURE_WRAP_S,s.REPEAT),s.texParameteri(s.TEXTURE_2D_ARRAY,s.TEXTURE_WRAP_T,s.REPEAT);const n=s.getExtension("EXT_texture_filter_anisotropic");n&&s.texParameterf(s.TEXTURE_2D_ARRAY,n.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,s.getParameter(n.MAX_TEXTURE_MAX_ANISOTROPY_EXT)))}t?.();for(const[n,r]of a.entries())s.texSubImage3D(s.TEXTURE_2D_ARRAY,n,0,0,this.ready,r.width,r.height,1,s.RGBA,s.UNSIGNED_BYTE,r);return s.bindTexture(s.TEXTURE_2D_ARRAY,null),this.ready++,this.ready>=ee.length}lost(){this.charge?.release(),this.charge=void 0,this.texture=void 0,this.ready=0}dispose(){ia(this),this.texture&&this.gl.deleteTexture(this.texture),this.lost()}}const Za=`
vec3 houseFaceColor(float value){
  uint c=uint(value<0.?-value-1.:value);
  return vec3(float(c>>16u),float((c>>8u)&255u),float(c&255u))/255.;
}`,ca=`
uniform highp sampler2DArray uHouseSurface;
uniform float uHouseSurfaceReady;
vec3 houseSurface(vec3 base, float layer, vec3 N, vec3 p, vec3 surfaceMetres){
  float variation=floor(max(0.,layer-1.)/${me}.);
  layer-=variation*${me}.;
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
}`,qe=3,Rt=Math.PI*2;function Tt(e,t,a,s=0,n){const r=e[0]?.outer??[];let o=0,l=0;for(const m of r)o+=m.x,l+=m.y;o/=r.length||1,l/=r.length||1;let i=0,c=0,h=1,f=0,d=1/0,u=0;const b=[];for(const[m,v]of r.entries()){const y=r[(m+1)%r.length],x=y.x-v.x,w=y.y-v.y,M=Math.hypot(x,w),R=Math.hypot(v.x-o,v.y-l);d=Math.min(d,R),u=Math.max(u,R),!(M<.001)&&(b.push({x:v.x,y:v.y,dx:x/M,dy:w/M,length:M,start:i}),i+=M,M>c&&(c=M,h=x/M,f=w/M))}const g=r.reduce((m,v)=>Math.max(m,Math.abs((v.x-o)*f-(v.y-l)*h)),.01),p=Math.max(qe,Math.round(i/qe)*qe);return{cx:o,cy:l,ax:h,ay:f,halfWidth:g,edges:b,eave:t,rise:a,overhang:s,form:n,radius:u,round:r.length>=7&&d>.75*u,loop:p,stretch:i?p/i:1}}function fa(e,t,a){if(e.round){const o=Math.atan2(a.y-e.cy,a.x-e.cx);return l=>{const i=Math.atan2(l[1]-e.cy,l[0]-e.cx);return[(i/Rt+Math.round((o-i)/Rt))*e.loop,e.eave-l[2]]}}let s,n=1/0;const r=Math.hypot(t[0],t[1])||1;for(const o of e.edges){if(Math.abs(o.dx*t[1]-o.dy*t[0])<.91*r)continue;const l=a.x-o.x,i=a.y-o.y,c=Math.min(o.length,Math.max(0,l*o.dx+i*o.dy)),h=(l-c*o.dx)**2+(i-c*o.dy)**2;h<n&&(s=o,n=h)}if(s){const o=s;return l=>[(o.start+(l[0]-o.x)*o.dx+(l[1]-o.y)*o.dy)*e.stretch,e.eave-l[2]]}return o=>[(-(o[0]-e.cx)*t[1]+(o[1]-e.cy)*t[0])/r,e.eave-o[2]]}function ha(e){const t=new Map,a=Tt(e.footprint,e.ground_z_m,0);if(!Z(e))for(const s of e.volumes){const n=Tt(s.footprint,s.z_m+s.wall_height_m,s.roof_height_m,s.overhang_m,s.displayRoofForm);t.set(s.materials,n);for(const r of s.levels)r.materials&&t.set(r.materials,n)}return(s,n,r)=>{const o=t.get(s.materials)??a,[l,i,c]=s.normal,h=Math.hypot(l,i);if(r&&h>.01){const g=v=>(-(v[0]-o.cx)*i+(v[1]-o.cy)*l)/h,p=Math.min(...s.points.map(g)),m=Math.max(...s.points.map(v=>v[2]));return v=>[g(v)-p,m-v[2]]}const f=n.startsWith("city3d:tree:crown")||n.startsWith("city3d:cover:fungal"),d=n.startsWith("city3d:cover:")||n===s.materials.cladding;if(!f&&(!d&&Math.abs(c)<.85||Math.abs(c)<.09&&o.form!=="barrel")){const[g,p,m]=s.points,v=fa(o,s.normal,{x:(g[0]+p[0]+m[0])/3,y:(g[1]+p[1]+m[1])/3}),y=o.form==="gable"&&Math.abs(l*o.ax+i*o.ay)>.7;return v.underEave=s.surface==="wall"&&!y&&o.overhang>.09&&!s.material,v}if(d&&o.form==="barrel"&&o.rise>.01)return g=>{const p=g[0]-o.cx,m=g[1]-o.cy,v=Math.atan2((-p*o.ay+m*o.ax)/o.halfWidth,Math.max(0,g[2]-o.eave)/o.rise);return[p*o.ax+m*o.ay,v*(o.halfWidth+o.rise)*.5]};if(f||o.round||o.form==="dome"||o.form==="tent"||o.form==="cone"||h<.02){const g=o.radius>.01?Math.min(1.45,Math.hypot(o.radius,o.rise)/o.radius):1;return p=>{const m=p[0]-o.cx,v=p[1]-o.cy;return[(m*o.ax+v*o.ay)*g,(-m*o.ay+v*o.ax)*g]}}const u=l/h,b=i/h;return g=>{const p=g[0]-o.cx,m=g[1]-o.cy;return[-p*b+m*u,(p*u+m*b)*c-(g[2]-o.eave)*h]}}}const Ne=10,da=1024;function rt(e,t=!1){t&&e.culture?.culture==="wizard-city"&&!Z(e)&&(e=Ct(e));const a=[1/0,1/0,e.ground_z_m,-1/0,-1/0,e.ground_z_m+De(e)],s=Z(e)?[]:e.structural_features;for(const n of[e.footprint,e.roof_footprint,...s.map(r=>r.surface)])for(const r of n)for(const o of r.outer)a[0]=Math.min(a[0],o.x),a[1]=Math.min(a[1],o.y),a[3]=Math.max(a[3],o.x),a[4]=Math.max(a[4],o.y);if(!Z(e))for(const n of[...e.volumes.map(r=>r.foundation),...e.structural_foundations??[]])n&&(a[2]=Math.min(a[2],n.z_min_m));for(const n of s)a[2]=Math.min(a[2],n.z_m),a[5]=Math.max(a[5],n.z_m+n.height_m);for(const n of s)for(const r of n.vertices3d){const o=[r.x,r.y,r.z];for(let l=0;l<3;l++)a[l]=Math.min(a[l],o[l]),a[l+3]=Math.max(a[l+3],o[l])}if(t&&!Z(e)&&e.volumes.length){const n=zt(e);if(n)for(const r of n.lines)for(const o of r.points){const l=r.half+.48;a[0]=Math.min(a[0],o.x-l),a[1]=Math.min(a[1],o.y-l),a[2]=Math.min(a[2],o.g-.2),a[3]=Math.max(a[3],o.x+l),a[4]=Math.max(a[4],o.y+l),a[5]=Math.max(a[5],o.g+r.height+Math.max(.85,r.height*.22))}else Co(e,a)}return a}const He=e=>/^city3d-(wall|bridge|quay|harbour|stairs)/.test(e.id)||!Number.isFinite(e.ground_z_m)?1/0:e.ground_z_m,ua=(e,t,a,s,n,r,o)=>{o[0]=n,o[1]=r??Math.min(n,t)},$t=(e,t)=>e+(t===void 0?0:64*Math.max(1,Math.min(15,Math.round(t*15))));function U(e){return e.startsWith("rgb")?e.match(/[\d.]+/g).slice(0,3).map(Number).map(t=>t/255):[1,3,5].map(t=>parseInt(e.slice(t,t+2),16)/255)}function ma(e){const t=/^city3d:(cover|wall|road):(.+)$/.exec(e??"");return t?t[1]==="cover"?po(t[2]):t[1]==="wall"?bo(t[2]):Wt.road[t[2]]??-1:-1}const ga={tile:1,pantile:2,glazed:3,slate:4,slab:5,paving:6,thatch:7,reed:8,palm:9,turf:10,shingle:11,bark:12,bamboo:13,earth:14,lime:15,metal:16,felt:17,hide:18},Yt={plaster:19,timber:20,wood:21,brick:22,stone:23,earth:24,wattle:25,bamboo:26,coral:27,hide:18,ashlar:29,concrete:30,glass:31,steel:16},_t=16,Xt=e=>Math.max(1,Math.min(15,Math.round(e*15))),va=new Set(["concrete","glass","steel"]);function pa(e,t,a,s){const n=s?0:e==="mixed"?.9:e==="domestic"?.85:e==="workshop"?.45:0;return a<n?Math.round(10*Math.min(1,.55+.04*t)*(.6+.4*a/n)):0}const ba=(e,t,a)=>(t*a[0]-e*a[1])/(Math.hypot(a[0],a[1])||1);function ya(e,t,a,s,n){for(const r of e){let o;for(const d of t)d.along>r.low-.5&&d.along<r.high+.5&&Math.abs(d.plane-r.plane)<.35&&d.normal[0]*r.normal[0]+d.normal[1]*r.normal[1]>.95&&(!o||d.height<o.height-.1||d.height<o.height+.1&&d.along<o.along)&&(o=d);if(!o&&(a===void 0||s))continue;const l=o?o.along:a,i=o?o.height:1.4,c=r.batch.data,h=Math.floor((l%32+32)%32*2)%64,f=Math.max(0,Math.min(63,Math.round(i*2)));for(let d=0;d<3;d++){const u=r.at+d*Ne,b=(g,p)=>{const m=c[u+g];c[u+g]=m<0||Object.is(m,-0)?m-p:m+p};if(n){b(7,_t+r.level+32*h),b(8,f);continue}b(6,2*(_t+r.level)),b(7,2*h),b(8,2*f)}}}const At=32,wa=U("#647779"),ka=U("#826549"),Et={roof:U("#e7ddca"),wall:U("#e4d8bf")},Ma=33,xa=34,Le=new Map,Ce=new Map;function Be(e){let t=Le.get(e);return t===void 0&&(Le.size>4096&&Le.clear(),Le.set(e,t=/^city3d:(cover|wall):([a-z]+)$/.exec(e))),t}function jt(e){const t=e??"";let a=Ce.get(t);return a===void 0&&(Ce.size>4096&&Ce.clear(),Ce.set(t,a=/@([0-9a-f]{6}|[0-9a-f]{3})$/.exec(t))),a}function Sa(e,t,a){const s=Be(e??"");if(!s)return 0;if(s[1]==="wall")return Yt[s[2]]??0;const n=Ze(s[2],Math.abs(t[2])>.995*(Math.hypot(t[0],t[1],t[2])||1),a);return n?ga[n]:0}const Ra={tile:"tile",thatch:"thatch",wood:"shingle",stone:"slab",earth:"earth",fabric:"felt",snow:"snow",plain:"lime"},Ta={tile:"brick",thatch:"wattle",wood:"wood",stone:"stone",earth:"earth",fabric:"hide",snow:"snow",plain:"plaster"};function _a(e,t,a,s,n){const r=t.indexOf("@");if(r>=0&&t.startsWith("city3d:")&&(t=t.slice(0,r)),t==="city3d:tree:trunk")return ce("wall",a,"trunk");if(t==="city3d:tree:crown")return ce("roof",a,"canopy");const o=Be(t);if(o?.[1]==="wall")return o[2]in Yt?ce("wall",a,o[2]):0;if(o?.[1]==="cover")return ce("roof",a,o[2],Mt(e.normal,n));if(t&&t!==e.materials.coating&&t!==e.materials.cladding)return 0;const l=s.get(t),i=e.surface==="roof";return t&&!l?0:i?ce("roof",a,t,Mt(e.normal,n),Ra[l??"plain"]):ce("wall",a,Ta[l??"plain"])}function Aa(e,t,a,s){if(a<0)return[0,0];const n=yo(a),r=t[0],o=t[1],l=Math.abs(t[2]),i=Math.hypot(r,o);if(l<.3&&i>1e-6)return[(e[0]*-o+e[1]*r)/i/n,-e[2]/n];const c=i<.02?Math.cos(s):r/i,h=i<.02?Math.sin(s):o/i;return[(e[0]*h-e[1]*c)/n,(e[0]*c+e[1]*h)/Math.max(l,.2)/n]}function qt(e,t){const a=t.appearance,s=He(e),n=Number.isFinite(s)&&!e.id.startsWith("city3d-")&&!ot(e),r=e.programme,o=!!a.textured&&a.roof!=="crafted",l=at(t.look?.frame.palette),i=n&&a.diagnostic==="none";let c;if(l.houseInset&&i&&!r?.landmark){const[h,f,,d,u]=rt(e);d>h&&u>f&&(c=[(h+d)/2,(f+u)/2,Math.min(.065,2*l.houseInset/Math.max(d-h,u-f))])}return{building:e,culture:e.culture?.culture??"",tone:Math.round(Pt(e.id)/4294967295*15)/15,role:`${r?.role??""}${r?.landmark?" monument":""}`,house:n,crafted:n&&tt(a),buildingValue:i?l.buildingValue:void 0,fittings:i?l.roofFittings:void 0,inset:c,item:t.look&&!o&&a.diagnostic==="none"?t.look.item(e.id):void 0,catalogue:{materials:t.materials},colors:new Map,snow:a.style!=="silhouette"&&a.diagnostic==="none"?Ht(t.snowAltitudes.get(e.id)??e.ground_z_m,a.roofSnow):0}}function Vt(e,t,a,s,n){const r=n.appearance,o=e.building,l=e.culture,i=jt(a),c=i?a.slice(0,i.index):a,h=e.item,f=h&&t.surface!=="yard"?uo(t.materials):void 0;if(e.fittings&&f&&t.surface==="roof"&&nt(c)){const w=c.startsWith("city3d:detail:skylight")?e.fittings.skylight:e.fittings.chimney;return{color:U(pt(n.look.frame,h,{...f,normal:t.normal}).color).map(M=>Math.min(1,M*w)),cls:0}}let d;const b=(l==="myconid"||l==="myconid-colony")&&t.surface==="roof"&&i?.[1].length===6&&a!==t.materials.cladding||e.crafted&&!!i&&(c?.includes("@")||a!==t.materials.cladding&&a!==t.materials.coating);if(f&&t.surface==="roof"&&c?.startsWith("city3d:cover:")&&!b){if(t.normal!==e.lastNormal||t.materials!==e.lastSlots){const w=pt(n.look.frame,h,{...f,normal:t.normal});e.lastRoof={color:U(w.color),gain:w.gain,family:w.family},e.lastNormal=t.normal,e.lastSlots=t.materials}d=e.lastRoof}e.colorSlots!==t.materials&&(e.colors.clear(),e.colorSlots=t.materials);const g=!!f&&a===t.materials.coating,p=t.surface+"|"+a;let m=d?.color??e.colors.get(p);if(!m&&g&&(m=U(mo(n.look.frame,h,f)),e.colors.set(p,m)),!m){const w=go(t.materials,o.function,De(o),r,c,e.catalogue);if(m=U(t.surface==="roof"?w.roof:w.wall),r.diagnostic==="none"||t.surface==="yard"){if(i?.[1].length===6)m=U(`#${i[1]}`);else if(i)m=m.map((L,O)=>Math.min(1,L*parseInt(i[1][O],16)/8));else if(l&&!o.id.startsWith("city3d-")){const L=W=>/(?:^|[:/_-])(timber|wood|brick|stone|earth|plaster|bamboo|wattle|hide|coral|tile|slate|thatch|reed|palm|shingle|bark|turf|felt|snow|metal|lead)(?:$|[:/_-])/.exec(W)?.[1]??"",O=L(t.materials.coating||t.materials.infill),$=L(t.materials.cladding),V=vo(l,O,$,e.tone,e.role+(/tower|minaret|stone/.test(c)?" monument":""));m=t.surface==="roof"?V.roof:V.wall}}const M=r.diagnostic==="none"&&o.id.startsWith("city3d-wall:")?r.stoneWall:void 0;M&&c==="city3d:wall:stone"?m=U(t.surface!=="roof"?M.fill:o.id.includes(":tower:")?M.tower:o.id.includes(":gate:")?M.gate:M.fill):M&&t.surface==="roof"&&c==="city3d:cover:tile"?m=U(o.id.includes(":tower:")?M.tower:M.gate):t.surface==="roof"&&r.diagnostic==="none"&&r.colors?.building&&!(e.crafted&&(c?.startsWith("city3d:detail:")||b))&&(m=U(r.colors.building));const R=/^city3d:tree:(crown|trunk)$/.exec(c??"");R&&(m=U(i?.[1].length===6?`#${i[1]}`:R[1]==="crown"?"#5f8247":"#4b5a36")),c==="city3d:water"&&(m=U("#"+(i?.[1]??"8aaeb8")));const _=!e.house&&n.structureColor?.(o.id,a);_&&(m=U(_));const P=e.buildingValue;P!==void 0&&(m=m.map(L=>L*P)),e.colors.set(p,m)}if(e.crafted&&l==="mongol-ordu"&&!r.colors?.building){const w=c==="city3d:cover:felt"?Et.roof:c==="city3d:wall:hide"?Et.wall:void 0;w&&(m=m.map((M,R)=>(M+w[R])*.5))}s&&(m=s==="door"?ka:wa);const v=!!r.textured&&r.roof!=="crafted",y=e.house&&(r.roof==="minimal"||r.roof==="flat"&&t.surface==="roof"),x=!v&&!y&&t.surface!=="yard"&&r.style==="cartographic"&&r.diagnostic==="none"?d?d.family:Sa(c,t.normal,l):0;return{color:m,townRoof:d,cls:x}}const Kt=(e,t,a,s)=>e.planRoofs&&t.house&&a==="roof"&&s<=28?35+s:s,It=new WeakMap;let Ea=0;const Ia=e=>{let t=It.get(e);return t===void 0&&It.set(e,t=Ea++),t};class Qa{list=[];byBuilding=new Map;free=[];reused;last=-1;lastOwner;get length(){return this.list.length}retainBuildings(t){const a=new Set(t);this.lastOwner=void 0;for(const[s,n]of this.byBuilding)if(!a.has(s)){for(const r of n.values())this.list[r]=void 0,this.free.push(r);this.byBuilding.delete(s)}}takeReused(){const t=this.reused;return this.reused=void 0,t}slot(t,a,s,n,r,o,l=t){const i=this.list[this.last];if(i&&this.lastOwner===l&&i.normal===a.normal&&i.materials===a.materials&&i.raw===s&&i.surface===a.surface&&i.share===r&&i.aperture===n&&i.project===o&&i.building===t)return this.last;const c=a.normal,h=`${Z(t)?1:0}|${a.surface}|${s}|${Ia(a.materials)}|${c[0]},${c[1]},${c[2]}|${r}|${n??""}|${o?1:0}`;let f=this.byBuilding.get(l);f||this.byBuilding.set(l,f=new Map);let d=f.get(h);return d===void 0&&(d=this.free.pop(),d===void 0?d=this.list.length:(this.reused??=[]).push(d),f.set(h,d),this.list[d]={building:t,surface:a.surface,materials:a.materials,normal:a.normal,raw:s,aperture:n,share:r,project:o}),this.lastOwner=l,this.last=d,d}}function en(e,t,a,s,n,r=!1){let o;const l=!!at(s.look?.frame.palette).organicInk;for(let i=t;i<a;i++){const c=e.list[i];if(!c)continue;o?.building!==c.building&&(o=qt(c.building,s));const h=(i+(r?i&-1024:0))*4;if(r){const p=h+da*4;n[p]=o.inset?.[0]??0,n[p+1]=o.inset?.[1]??0,n[p+2]=o.inset?.[2]??0}if(o.house&&!o.crafted&&!o.fittings&&nt(c.raw)){n[h+3]=-1;continue}const f=Vt(o,c,c.raw,c.aperture,s);let d=-(c.normal[0]+c.normal[1])*.4,u=o.snow*c.share/8;if(s.sun&&u){d=ho(c.normal,s.sun)-1;const p=/^city3d:cover:([a-z]+)/.exec(c.raw)?.[1];u=o.snow*Ot(c.normal,d,Nt(c.building.function,c.building.historicalCondition),p)}const b=c.project&&u<.4,g=b&&u?Bt(f.color,u,d,f.townRoof&&s.look.frame.night?Gt:Dt(s.look?.frame.palette??s.appearance.palette)):f.color;n[h]=g[0],n[h+1]=g[1],n[h+2]=g[2],n[h+3]=(u>0&&!b?Xt(u):0)+16*$t(Kt(s,o,c.surface,f.cls),f.townRoof?.gain)+(!l&&/^city3d:tree:/.test(c.raw)?La:0)}}const La=16384,Ve=new Float64Array(2);function ze(e,t,a,s,n,r,o=ua,l){const i=a.appearance,c=new Map,h=i.roof==="crafted",f=!!i.textured&&!h,d=f?void 0:a.slots,{houseInset:u,roofFittings:b}=at(a.look?.frame.palette),g=tt(i)?new Map(a.materials.map(y=>[y.id,y.pattern])):void 0,p=[],m=[];for(const y of e){const x=l?l(y):y,w=g&&x.culture?.culture==="wizard-city"&&!Z(x)?Ct(x):x,M=w.culture?.culture??"",R=Pt(w.id),_=(R>>>30)*me,P=w.programme,L=He(w),O=Number.isFinite(L)&&!w.id.startsWith("city3d-")&&!ot(w);let $=1,V=0,W=0;if(!d&&u&&O&&!P?.landmark){const[k,K,,E,te]=rt(w);E>k&&te>K&&(V=(k+E)/2,W=(K+te)/2,$-=Math.min(.065,2*u/Math.max(E-k,te-K)))}const it=fo([0,0],w.footprint[0]?.outer??[]),de=O?g:void 0,lt=de?ha(w):void 0,Fe=w.historicalCondition,ct=!Fe||Fe==="occupied"||Fe==="underoccupied",Ue=O&&!f&&ct?pa(w.function,De(w),(R>>>8&255)/256,!!P?.landmark):0;p.length=m.length=0;const ft=w.id.startsWith("city3d-wall:"),Zt=(d||a.roofInk&&i.diagnostic==="none")&&(O||ft&&(d||i.stoneWall)),ht=d?void 0:qt(w,a),Qt=(k,K=0,E=0,te=0)=>{const ge=k.material??(k.surface==="roof"?k.materials.cladding:k.materials.coating),ve=ct?ge:ge.replace(/^city3d:wall:lit(?=@|$)/,"city3d:wall:opening"),pe=jt(ve),oe=pe?ve.slice(0,pe.index):ve;let le;if(de&&(oe==="city3d:wall:opening"||oe==="city3d:wall:lit")&&Math.abs(k.normal[2])<.5*Math.hypot(k.normal[0],k.normal[1],k.normal[2])){const S=(k.ground?.[0]??L)+.3;le=k.entrance||k.points.some(A=>A[2]<=S)?"door":"window"}const to=O&&(i.roof==="minimal"||i.roof==="flat"&&k.surface==="roof"),Me=f&&!to&&!E&&k.surface!=="yard"?ma(oe??(k.surface==="roof"?k.materials.cladding:k.materials.coating)):-1,xe=le?ce("wall",M,le):de&&(d||E<.4)&&k.surface!=="yard"?_a(k,oe??"",M,de,P?.role??""):0,oo=xe&&!le?xe+_:xe,ae=xe&&lt?lt(k,oe??"",!!le):void 0,ne=k.lateral,Ye=ne?k.normal[2]>.5?xa:Ma:oe==="city3d:wall:lit"?At:-1;let B,Se=!1,mt,Re,Te,be,_e=0,Ae=0,gt=0;if(d)be=d.slot(w,k,ve,le,te,!!ae,y),_e=K>>3,!ae&&k.surface==="roof"&&Math.hypot(k.normal[0],k.normal[1])<.02&&(Ae=it),Re=Math.max(0,Ye),Te="slot";else{const S=Vt(ht,k,ve,le,a);B=S.color,mt=S.townRoof?.gain,Se=i.diagnostic==="none"&&(!!i.colors?.building&&k.surface==="roof"||pe?.[1].length===6||!!M&&!w.id.startsWith("city3d-"));const A=B;E&&(B=Bt(B,E,-(k.normal[0]+k.normal[1])*.4,S.townRoof&&a.look.frame.night?Gt:Dt(a.look?.frame.palette??a.appearance.palette)));const D=E>0&&!f&&!ae,F=D?Xt(E):0;be=(D?A[0]:B[0])+2*F,_e=D?A[1]:B[1],Ae=D?A[2]:B[2],gt=ae?Math.round(B[0]*255)<<16|Math.round(B[1]*255)<<8|Math.round(B[2]*255):0,Re=Ye>=0?Ye:Kt(a,ht,k.surface,S.cls),Te=f?`${B.join(",")}|${Me}|${Se}|${!!E}`:E?"vertex-colour|true":"vertex-colour|false"}const Xe=(1+($t(Re,mt)+oo*1024)/32)/(ne?1:Math.hypot(k.normal[0],k.normal[1],k.normal[2])||1);let X=c.get(Te);if(!X){const S=Wt.layers[Me]?.mean_rgb,A=S&&Se&&B?B.map((D,F)=>D/Math.max(.04,S[F]/255)):pe?.[1].length===3?[...pe[1]].map(D=>parseInt(D,16)/8):[1,1,1];X={batch:{color:f&&B?B:[1,1,1],tint:A,recolored:Se,vcolor:!f,palette:[],stride:Ne,data:new Float32Array(4096)},length:0,seen:a.collectPalette===!1||d?void 0:new Set},c.set(Te,X)}const se=X.batch,C=k.points;if(B&&X.seen&&(E||!X.seen.has(B))){const S=B;E||X.seen.add(S),se.palette.some(A=>A[0]===S[0]&&A[1]===S[1]&&A[2]===S[2])||se.palette.push(S)}if(X.length+C.length*Ne>se.data.length){const S=new Float32Array(Math.max(se.data.length*2,X.length+C.length*Ne));S.set(se.data.subarray(0,X.length)),se.data=S}const H=se.data;let G=X.length;if(Ue&&!ae&&!ne&&Math.abs(k.normal[2])<.3){const S=k.normal,A=Math.hypot(S[0],S[1])||1,D=(C[0][0]*S[0]+C[0][1]*S[1])/A;if(Re===At){const F=ba((C[0][0]+C[1][0]+C[2][0])/3-t[0],(C[0][1]+C[1][1]+C[2][1])/3-t[1],S),q=(Math.min(C[0][2],C[1][2],C[2][2])+Math.max(C[0][2],C[1][2],C[2][2]))/2-L,re=m.at(-1);re&&re.plane===D&&Math.abs(re.along-F)<1&&Math.abs(re.height-q)<.2?re.along=(re.along+F)/2:m.push({normal:S,plane:D,along:F,height:q})}else if(k.surface==="wall"||Be(oe??"")?.[1]==="wall"){let F=1/0,q=-1/0;for(let Ee=0;Ee<C.length;Ee++){const Ie=((C[Ee][1]-t[1])*S[0]-(C[Ee][0]-t[0])*S[1])/A;Ie<F&&(F=Ie),Ie>q&&(q=Ie)}const re=va.has(Be(oe??"")?.[2]??"");p.push({batch:se,at:G,normal:S,plane:D,low:F,high:q,level:re?Math.round(Ue*1.5):Ue})}}for(let S=0;S<C.length;S++){const A=C[S];o(w,L,A[0],A[1],A[2],k.ground?.[S],Ve),H[G++]=($===1?A[0]:V+(A[0]-V)*$)-t[0],H[G++]=Ve[0],H[G++]=($===1?A[1]:W+(A[1]-W)*$)-t[1],H[G++]=(ne?ne[S].x:k.normal[0])*Xe,H[G++]=(ne?0:k.normal[2])*Xe,H[G++]=(ne?ne[S].y:k.normal[1])*Xe;const D=K&7&~(1<<S);if(f){const[F,q]=Aa(A,k.normal,Me,it);H[G++]=F,H[G++]=q,H[G++]=Me+D/8}else if(ae){const F=ae(A),q=d?be+D/8:gt;H[G++]=F[0],H[G++]=F[1],H[G++]=ae.underEave?-(q+1):q}else H[G++]=D&1?-be:be,H[G++]=D&2?-_e:_e,H[G++]=D&4?-Ae:Ae;H[G++]=Ve[1]}X.length=G},$e=i.style!=="silhouette"&&i.diagnostic==="none"?Ht(a.snowAltitudes.get(w.id)??w.ground_z_m,i.roofSnow):0,eo=$e||d?Nt(w.function,w.historicalCondition):0,dt=(k,K=0)=>{const E=k.material??k.materials.cladding,ge=($e||d)&&k.surface==="roof"&&!/^city3d:(wall|tree|road|water)/.test(E)&&!w.id.startsWith("city3d-")&&!((d||b)&&nt(E))?Math.round(Ot(k.normal,-(k.normal[0]+k.normal[1])*.4,eo,/^city3d:cover:([a-z]+)/.exec(E)?.[1])*8):0;Qt(k,K,$e*ge/8,ge)},ut=!!de||!!g&&!Z(w)&&!!zt(w);if(Zt){const k=[];vt(w,E=>k.push(E),s,n,r,a.yardStrips,ut,!!(d||b)&&O);const K=Lo(k,ft,!!d&&O,!!d&&O);k.forEach((E,te)=>dt(E,K[te]))}else vt(w,dt,s,n,r,a.yardStrips,ut);p.length&&ya(p,m,s?(R>>>16)%32:void 0,!!de,!!d)}const v=[];for(const{batch:y,length:x}of c.values())x&&(y.data=y.data.slice(0,x),v.push(y));return v}const ye=256,J=4,Lt=ye/J,Ca=12,za=64,Ke=[0,0];function Pa(e,t,a,s,n){const r=He(e);if(Number.isFinite(r)){n[0]=(r+Math.min(0,t[2]-r))*s,n[1]=r*s+Math.max(0,t[5]-r);return}n[0]=1/0,n[1]=-1/0;for(let o=0;o<4;o++){const l=a.heightAt(t[o&1?3:0],t[o&2?4:1]);n[0]=Math.min(n[0],l-1),n[1]=Math.max(n[1],l+(t[5]-t[2]))}}class tn{constructor(t,a,s){this.scene=t,this.relief=a,this.exaggeration=s}blocks=[];altitudes=new Na;byKey=new Map;next=0;step(t){const a=this.scene.buildings,s=this.relief,n=this.exaggeration;for(;this.next<a.length;){const r=a[this.next++],o=rt(r),l=(o[0]+o[3])/2,i=(o[1]+o[4])/2,c=ot(r),h=[Math.floor(l/ye)*ye,Math.floor(i/ye)*ye],f=c?"yard":/^city3d-(wall|bridge|quay|harbour|stairs|canal|canopy|boardwalk):/.exec(r.id)?.[1]??"building",d=`${h}/${f}`;let u=this.byKey.get(d);u||(this.byKey.set(d,u={key:d,origin:h,buildings:[],yard:c,boardwalk:f==="boardwalk",width:0,ground:0,minX:1/0,minY:1/0,maxX:-1/0,maxY:-1/0,low:1/0,high:-1/0,levels:f==="boardwalk"?1:3,cells:new Int32Array(J*J+1),cellOf:[]}),this.blocks.push(u)),u.buildings.push(r),u.cellOf.push(Math.min(J-1,Math.floor((l-h[0])/Lt))+J*Math.min(J-1,Math.floor((i-h[1])/Lt))),this.altitudes.add(r);const b=Math.min(o[3]-o[0],o[4]-o[1]),g=c?1:Math.max(.25,b*Math.min(Ca,Math.max(o[3]-o[0],o[4]-o[1])));if(u.width+=(c?1:Math.max(1,b))*g,u.ground+=g,u.minX=Math.min(u.minX,o[0]),u.minY=Math.min(u.minY,o[1]),u.maxX=Math.max(u.maxX,o[3]),u.maxY=Math.max(u.maxY,o[4]),Pa(r,o,s,n,Ke),u.low=Math.min(u.low,Ke[0]),u.high=Math.max(u.high,Ke[1]),this.next%za===0&&performance.now()>t)return!1}if(this.next===a.length){if(performance.now()>t)return!1;for(const r of this.blocks){r.width/=r.ground;const o=r.cellOf,l=r.cells,i=new Array(o.length);for(const h of o)l[h+1]++;for(let h=0;h<J*J;h++)l[h+1]+=l[h];const c=l.slice(0,J*J);for(let h=0;h<o.length;h++)i[c[o[h]]++]=r.buildings[h];for(let h=0;h<i.length;h++)r.buildings[h]=i[h];r.cellOf=void 0}this.next++}return!0}}function on(e,t,a){const s=t>0?1/t:1;return(n,r,o,l,i,c,h)=>{if(c===void 0&&Number.isFinite(r)){h[0]=i>=r?i-r:(i-r)*t,h[1]=r*t;return}a?.(o,l);const f=e.groundAt?e.groundAt(o,l):e.heightAt(o,l);h[0]=i-(c??f*s),h[1]=f}}class Na{towns=new Map;owners=new Map;add(t){const a=t.parcel_id?.split("/")[0],s=a?.startsWith("layout-")?a:t.id;let n=this.towns.get(s);n||this.towns.set(s,n={sum:0,count:0}),Number.isFinite(t.ground_z_m)&&(n.sum+=t.ground_z_m,n.count++),this.owners.set(t.id,s)}get(t){const a=this.owners.get(t),s=a===void 0?void 0:this.towns.get(a);return s?s.count?s.sum/s.count:0:void 0}}function an(e,t,a,s,n){return{appearance:{...t,textured:!1,ambience:void 0,lightsOn:void 0},materials:e.materials??[],collectPalette:!1,planRoofs:!!s,roofInk:!!n||!!t.edges,yardStrips:!0,snowAltitudes:a,look:s,slots:n}}const nn=e=>e.roof==="minimal"?"boxes":tt(e)?"crafted":"massing";function sn(e,t,a,s,n,r){const o=e.buildings.slice(n,r).filter(d=>t===0||!d.id.startsWith("city3d-stairs"));if(e.yard)return Je(ze(o,e.origin,a,t>0,void 0,t,s).map(d=>d.data));if(t!==ke)return Je(ze(o,e.origin,a,t>0,void 0,void 0,s).map(d=>d.data));const l=a.appearance.roof==="minimal",i=d=>Oa(d)&&(!l||d.id.startsWith("city3d-")),c=o.filter(i),h=c.length?o.filter(d=>!i(d)):o,f=[...ze(h,e.origin,a,!0,void 0,void 0,s,d=>Ba(d,l)),...c.length?ze(c,e.origin,a,!1,void 0,void 0,s):[]];return Je(f.map(d=>d.data))}function Je(e){if(e.length===1)return e[0];let t=0;for(const n of e)t+=n.length;const a=new Float32Array(t);let s=0;for(const n of e)a.set(n,s),s+=n.length;return a}const ke=2,Ge=e=>e.levels,Oa=e=>!Z(e)&&e.volumes.some(t=>t.envelope==="open");function Ba(e,t=!1){if(!Number.isFinite(He(e))||t&&e.id.startsWith("city3d-"))return e;const a=t||!e.roof_footprint.length?e.footprint:e.roof_footprint;if(Z(e))return a===e.roof_footprint?e:{...e,roof_footprint:a};if(!e.volumes.length)return e;const s=t?wo(e):void 0;if(s)return s;const n=[...e.volumes.map(o=>o.foundation),...e.structural_foundations??[]].reduce((o,l)=>l?Math.min(o,l.z_min_m):o,e.ground_z_m);return{...e,...{base_z_m:n},roof_footprint:a,projection:"native-building-visual-1",height_m:De(e),materials:e.volumes[0].materials,volumes:void 0,structural_features:void 0,structural_foundations:void 0}}const fe=[10,6,3],Jt=.15,Ga=2;function rn(e,t){return t[0]=Jt/e,t[1]=Ga*t[0],t}const ln=9;function Da(e,t,a=0,s=1/0,n=1){const r=Ge(e);if(t*n<Jt*(a===r?1.15:1))return r;const o=s<(a===0?.85:1)?1:0;return Math.max(o,ko(t,a))}function Wa(e,t,a=!1,s=1,n=!1){const r=Ge(e);if(e.yard)return Da(e,t,0,1/0,s);if(e.boardwalk)return n||s>=we||t*s>=3?0:r;for(let o=a==="overview"?1:a?ke:0;o<fe.length;o++)if(t*s>=fe[o])return o;return n||s>=we?ke:r}const Pe=.2;function cn(e,t,a,s=!1,n=1,r=!1){const o=Wa(e,t,s,n,r);if(a<0||a===o||e.yard)return o;if(e.boardwalk){const b=3*(a===0?1-Pe:1+Pe);return r||n>=we||t*n>=b?0:Ge(e)}const l=t*n,i=Ge(e),c=s==="overview"?1:s?ke:0,h=1-Pe,f=1+Pe;if(a===i)return o!==i&&!r&&n<we&&l<fe[fe.length-1]*f?i:o;if(a<c||a>=fe.length)return o;const d=a===c||l<fe[a-1]*f,u=l>=fe[a]*h||a===ke&&(r||n>=we);return d&&u?a:o}const fn=(e,t)=>e==="minimal"||(t?e==="flat"||e==="crafted"?"overview":!0:!1),Ha=`
float baseOcclusion(vec3 normal,vec3 p){
  if(abs(normalize(normal).y)>.5||p.y<-1000.)return 1.;
  return mix(.72,1.,smoothstep(0.,2.4,p.y));
}
uniform int uNight;
${Mo}
${xo}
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
`,Fa=`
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
  return color*(1.+g);
}
`,hn=`
  extra=vec3(0.);
  if(houseLayer<.5){extra=floor(base*.5);base-=2.*extra;}`,Ua=`
// Light of the lit opening of a wall: a pool around it, widened with the pixel so a far one does not sparkle.
float wallGlow(vec3 extra,vec3 N,vec3 p,float height,float fp){
  if(extra.x<15.5||uNight!=1)return 0.;
  float h=length(N.xz);
  if(h<.1)return 0.;
  float along=mod(dot(p.xz,vec2(-N.z,N.x)/h)-.5*extra.y+15.75,32.)-16.;
  float rise=height-.5*extra.z,reach=1.5+min(fp,2.5);
  return (extra.x-16.)/15.*1.6*exp(-(along*along+rise*rise)/(reach*reach));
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
`,$a=`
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
`,dn=`#version 300 es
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
// The selected building (buildingsLayer.ts highlight): its slots marked in a mask laid out as the look table, read only
// while a building is selected.
uniform highp sampler2D uSelection;
uniform bool uSelected;
uniform mat4 uProjection;
// Block origin relative to the target (x, y) and minus the target's height.
uniform vec4 uBlock; // w: local ground luma, or -1 without a sample
uniform vec3 uHouseInset; // world target x/y and whether the look table carries the inset
uniform vec4 uRoofSun;
uniform vec2 uPlanRoof; // plan strength and street-scale material simplification
flat out float planGrainFade;
uniform float uRise;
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
  if(uSelected&&texelFetch(uSelection,ivec2(slot&1023,slot>>10),0).r>.5)base=mix(base,vec3(.9,.17,.21),.55);
  // The table's code (buildingsMesh.ts faceCode: the material class, plus 64 x the grain gain in sixteenths of a face the
  // town look painted) unless the face has its own. Block-local metres keep the grain's hashes exact.
  float lookCode=floor(ink.a/16.);
  if(code<.5)code=lookCode;
  // extra: the snow (1 to 15) of the table, or the night light of a wall (16 to 31) with the place of its lit opening.
  float glow=mod(a.y,32.);
  extra=!swatch&&glow>15.5?vec3(glow,floor(a.y/32.),a.z):vec3(ink.a-16.*lookCode,0.,0.);
  if(swatch&&extra.x>.5)houseLayer=0.;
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
    float pixels=uYard.x/max((uProjection*vec4(uBlock.xy+place.xz,(seat+place.y)*uRise+uBlock.z,1.)).w,1.);
    float stand=smoothstep(uYard.y,uYard.z,pixels);
    place.xz+=n.xz*(stand*clamp(.42/pixels-.1,0.,1.2));
    place.y*=stand;
    n=materialClass>33.5?vec3(0.,1.,0.):n;
    materialClass=0.;
  }
  grainPosition=place;facadePosition=place;
  vec3 world=vec3(uBlock.xy+place.xz,(seat+place.y)*uRise+uBlock.z);
  vDistance=length(world-uEye);
  gl_Position=uProjection*vec4(world,1.);
  // Orthographic plan pixels ignore height; the depth buffer still chooses the uppermost roof.
  if(uTop) gl_Position.z=clamp(-(seat+place.y)*.00001,-.95,.95);
}`,un=`#version 300 es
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
${Ha}
${Fa}
${Ua}
${So}
${ca}
${$a}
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
  vec3 rgb;
  if(houseLayer>.5)rgb=houseSurface(base,houseLayer,N,grainPosition,houseUv);
  else if(townGain>0.&&cls>.5&&cls<18.5)rgb=coverGrainMarks(base,cls,N,grainPosition,townGain,flatCoverDirection);
  else rgb=materialGrain(base,cls,N,grainPosition,fp);
  rgb=mix(rgb,base,planGrainFade);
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
    rgb=buildingNight(rgb*light*baseOcclusion(n,facadePosition),facadePosition,lit,wallGlow(extra,N,grainPosition,facadePosition.y,fp));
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
}`;class mn{constructor(t){this.gl=t}blocks=[];bytes=0;source;templates=new Map;templateBytes=0;set(t){t!==this.source&&(this.releaseBlocks(!1),this.source=t)}matches(t){return this.source===t}get pending(){return this.blocks.length<(this.source?.blocks.length??0)}step(t,a){const s=this.source;if(!s||!this.pending)return;const n=this.gl,r=bt(!0,s.light),o=bt(!1,s.light);n.bindVertexArray(null);const l=(f,d=n.ARRAY_BUFFER)=>{const u=n.createBuffer();return n.bindBuffer(d,u),a?.(),n.bufferData(d,f,n.STATIC_DRAW),this.bytes+=f.byteLength,u};for(const f of[r,o])this.templates.has(f)||(this.templates.set(f,{vertices:l(f.vertices),indices:l(f.indices,n.ELEMENT_ARRAY_BUFFER)}),this.templateBytes+=f.vertices.byteLength+f.indices.byteLength);const i=this.templates.get(r),c=this.templates.get(o),h=(f,d,u)=>{const b=n.createVertexArray();n.bindVertexArray(b),n.bindBuffer(n.ARRAY_BUFFER,f.vertices),n.bindBuffer(n.ELEMENT_ARRAY_BUFFER,f.indices);for(let p=0;p<4;p++)n.enableVertexAttribArray(p),n.vertexAttribPointer(p,4,n.FLOAT,!1,Ro*4,p*16);const g=l(u);for(let p=0;p<3;p++){const m=5+p;n.enableVertexAttribArray(m),n.vertexAttribPointer(m,4,n.FLOAT,!1,yt*4,p*16),n.vertexAttribDivisor(m,1)}return{buffer:g,vao:b,indices:d.indices.length,count:u.length/yt}};do{const f=s.blocks[this.blocks.length];this.blocks.push({block:f,trunks:h(i,r,f.trunks),lobes:f.lobes.length?h(c,o,f.lobes):void 0})}while(this.pending&&performance.now()<t);n.bindVertexArray(null),n.bindBuffer(n.ARRAY_BUFFER,null),n.bindBuffer(n.ELEMENT_ARRAY_BUFFER,null)}draw(t){const a=this.gl;a.bindVertexArray(t.trunks.vao),a.drawElementsInstanced(a.TRIANGLES,t.trunks.indices,a.UNSIGNED_SHORT,0,t.trunks.count);let s=t.trunks.indices*t.trunks.count/3;const n=t.lobes;return n&&(a.bindVertexArray(n.vao),a.drawElementsInstanced(a.TRIANGLES,n.indices,a.UNSIGNED_SHORT,0,n.count),s+=n.indices*n.count/3),s}releaseBlocks(t){if(!t){const a=this.gl;for(const{trunks:s,lobes:n}of this.blocks)a.deleteVertexArray(s.vao),a.deleteBuffer(s.buffer),n&&(a.deleteVertexArray(n.vao),a.deleteBuffer(n.buffer))}this.blocks.length=0,this.bytes=this.templateBytes,this.source=void 0}drop(t=!1){if(this.releaseBlocks(t),!t)for(const{vertices:a,indices:s}of this.templates.values())this.gl.deleteBuffer(a),this.gl.deleteBuffer(s);this.templates.clear(),this.templateBytes=this.bytes=0}}export{Ha as B,Va as C,hn as F,mn as G,Ja as H,da as L,Ua as R,un as W,ln as Y,ze as a,rt as b,Ba as c,Fa as d,ca as e,$a as f,Za as g,Pa as h,Ne as i,sn as j,J as k,Ka as l,Qa as m,dn as n,nn as o,tn as p,fn as q,Ge as r,en as s,an as t,Da as u,cn as v,on as w,Lt as x,rn as y,ye as z};
