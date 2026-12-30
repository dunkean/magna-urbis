const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./table-CKrRxjN8.js","./preload-helper-B7SoxsF6.js","./main-IiJSZtyh.js","./i18n-B_Z63a-j.js","./viewDepth-BNb7Yrqn.js","./terrainProgress-CMhZca45.js","./deviceClass-B-QHT7-S.js","./languages-DtfYkXHV.js","./services-DY_o9CoX.js","./cityEmbedInput-GVft18mr.js","./project-B0HHBRpI.js","./settlements-CnCjW6cf.js","./raster-DBTRjhd_.js","./edits-DNy-aEG3.js","./noise-B5nM-XYB.js","./moatLine-8fWQLhNy.js","./mapLabels-CqVgI2C3.js","./view-Dx17apWq.js","./machineTier-BQezX5qc.js","./projectBinary-CMMOt7JA.js","./standaloneCastle-CxaSWrjW.js","./volumes-CPE2F4Kn.js","./curtainPlan-SBSvDVoc.js","./standaloneBuildings-Dt0MbUml.js","./worldTexture-DCfTc1V0.js","./drawnLabels-BpVIy8Vs.js","./terrain-CZKxpUnS.js","./webGpuAdapter-CCQpt7QP.js","./main-DnfZZJ6e.css","./store-6Ekp0rCm.js"])))=>i.map(i=>d[i]);
import{_ as Ut}from"./preload-helper-B7SoxsF6.js";/* empty css                  */import{g as Dt,b2 as Ot,b3 as Tt,aq as Rt,b4 as Gt,b5 as Wt,f as zt,b6 as Lt,af as I,ao as Ht,b7 as qt,s as Vt,b8 as Kt,ap as $t}from"./main-IiJSZtyh.js";import{t as tt,w as et}from"./i18n-B_Z63a-j.js";import{y as Xt,z as ut,$ as ot,ad as rt,D as Ft,G as Yt}from"./standaloneCastle-CxaSWrjW.js";import"./services-DY_o9CoX.js";import"./viewDepth-BNb7Yrqn.js";import"./deviceClass-B-QHT7-S.js";import"./cityEmbedInput-GVft18mr.js";import"./project-B0HHBRpI.js";import"./settlements-CnCjW6cf.js";import"./raster-DBTRjhd_.js";import"./edits-DNy-aEG3.js";import"./noise-B5nM-XYB.js";import"./moatLine-8fWQLhNy.js";import"./terrainProgress-CMhZca45.js";import"./mapLabels-CqVgI2C3.js";import"./view-Dx17apWq.js";import"./machineTier-BQezX5qc.js";import"./projectBinary-CMMOt7JA.js";import"./curtainPlan-SBSvDVoc.js";import"./standaloneBuildings-Dt0MbUml.js";import"./worldTexture-DCfTc1V0.js";import"./volumes-CPE2F4Kn.js";import"./drawnLabels-BpVIy8Vs.js";import"./terrain-CZKxpUnS.js";import"./webGpuAdapter-CCQpt7QP.js";import"./languages-DtfYkXHV.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function jt(h,e=4,t=2048){const o=Math.min(e,t/Math.max(h.width,h.height));return{frame:h,scale:o,w:Math.max(2,Math.round(h.width*o)),h:Math.max(2,Math.round(h.height*o))}}function it(h,e,t){const{frame:o,scale:a,w:n,h:r}=h;let i=1/0,s=-1/0;for(const d of e)for(let u=1;u<d.length;u+=2)i=Math.min(i,d[u]),s=Math.max(s,d[u]);const f=Math.max(0,Math.floor((i-o.y0)*a-.5)),g=Math.min(r-1,Math.ceil((s-o.y0)*a)),l=[];for(let d=f;d<=g;d++){const u=o.y0+(d+.5)/a;l.length=0;for(const c of e)for(let p=0,y=c.length-2;p<c.length;y=p,p+=2){const v=c[y+1],T=c[p+1];v>u!=T>u&&l.push(c[y]+(c[p]-c[y])*(u-v)/(T-v))}l.sort((c,p)=>c-p);for(let c=0;c+1<l.length;c+=2){const p=Math.max(0,Math.ceil((l[c]-o.x0)*a-.5)),y=Math.min(n-1,Math.ceil((l[c+1]-o.x0)*a-.5)-1);for(let v=p;v<=y;v++)t(d*n+v)}}}function yt(h,e,t,o,a){const{frame:n,scale:r,w:i,h:s}=h,f=Math.max(0,Math.floor((e-o-n.x0)*r)),g=Math.min(i-1,Math.ceil((e+o-n.x0)*r)),l=Math.max(0,Math.floor((t-o-n.y0)*r)),d=Math.min(s-1,Math.ceil((t+o-n.y0)*r));for(let u=l;u<=d;u++)for(let c=f;c<=g;c++)a(u*i+c,n.x0+(c+.5)/r-e,n.y0+(u+.5)/r-t)}function Mt(h,e,t,o){const n=new Float32Array(e*t),r=Math.max(e,t),i=new Float64Array(r),s=new Int32Array(r),f=new Float64Array(r+1);for(let l=0;l<n.length;l++)n[l]=h[l]===o?0:1e12;const g=(l,d,u)=>{for(let p=0;p<u;p++)i[p]=n[l+p*d];let c=0;s[0]=0,f[0]=-1/0,f[1]=1/0;for(let p=1;p<u;p++){let y;do{const v=s[c];y=(i[p]+p*p-i[v]-v*v)/(2*(p-v))}while(y<=f[c]&&--c>=0);c++,s[c]=p,f[c]=y,f[c+1]=1/0}c=0;for(let p=0;p<u;p++){for(;f[c+1]<p;)c++;n[l+p*d]=(p-s[c])**2+i[s[c]]}};for(let l=0;l<e;l++)g(l,e,t);for(let l=0;l<t;l++)g(l*e,1,e);for(let l=0;l<n.length;l++)n[l]=Math.sqrt(n[l]);return n}const pt=8,ht=h=>Math.round(Math.max(-1,Math.min(1,h))*127),Zt=h=>h>=1?0:(1-h*h)**2,wt=.7,Jt=.3;function Qt(h,e){const{w:t,h:o,scale:a}=e,n=t*o,r=new Uint8Array(n),i=new Float32Array(n),s=new Float32Array(n);for(const w of h.waters)it(e,w,m=>r[m]=1);for(const[w,m,x,M,F,E]of h.rivers){const S=x-w,C=M-m,D=Math.hypot(S,C);if(!D)continue;const B=Math.max(F,E)/2,Z=B+3;yt(e,(w+x)/2,(m+M)/2,D/2+Z,(J,Q,G)=>{const N=Math.max(0,Math.min(1,((Q+S/2)*S+(G+C/2)*C)/(D*D))),W=Math.hypot(Q+S/2-S*N,G+C/2-C*N);if(W>Z)return;W<=(F+(E-F)*N)/2&&(r[J]=1);const U=D/(.5+W*W);i[J]+=S/D*U,s[J]+=C/D*U})}const f=r.includes(1),g=new Float32Array(n).fill(pt);if(f){const w=Mt(r,t,o,1),m=Mt(r,t,o,0);for(let x=0;x<n;x++)g[x]=Math.max(-pt,Math.min(pt,(w[x]-m[x])/a))}const l=new Float32Array(n),d=new Float32Array(n),u=new Float32Array(n*4),c=(w,m,x,M)=>{u[4*w]+=m*Math.cos(x),u[4*w+1]+=m*Math.sin(x),u[4*w+2]+=m*Math.cos(M),u[4*w+3]+=m*Math.sin(M)};h.crowns.forEach(([w,m,x],M)=>{const F=M*2.39996,E=M*4.1327+1;yt(e,w,m,x,(S,C,D)=>{const B=Zt(Math.hypot(C,D)/x);B&&(l[S]=Math.max(l[S],B),d[S]+=B,c(S,B,F,E))})});for(let w=0;w<n;w++)if(d[w]>1)for(let m=0;m<4;m++)u[4*w+m]/=d[w];h.boats.forEach((w,m)=>{for(const[x,M]of oe(e,w))l[x]||c(x,M*Jt,m*1.7,m*2.9+1)});const p=new Uint8Array(n);for(const w of h.buildings)it(e,w.rings,m=>p[m]=1);const y=ee(h.crops??[],e),v=new Int8Array(n*4),T=new Int8Array(n*4);for(let w=0;w<n;w++){const m=Math.hypot(i[w],s[w]);m&&(v[4*w]=ht(i[w]/m),v[4*w+1]=ht(s[w]/m)),v[4*w+2]=ht(y[w]),v[4*w+3]=ht(l[w]||-p[w]);for(let x=0;x<4;x++)T[4*w+x]=ht(u[4*w+x])}return{grid:e,bank:g,ground:v,sway:T,hasWater:f}}const te=1.4;function ee(h,e){const{w:t,h:o,scale:a}=e,n=new Uint8Array(t*o);for(const r of h)it(e,r,i=>n[i]=1);return n.includes(1)?Mt(n,t,o,0).map(r=>Math.min(1,r/a/te)):new Float32Array(t*o)}function oe(h,e){const t=e.filter((s,f)=>!(f&1)),o=e.filter((s,f)=>f&1),a=new Map,n=(Math.min(...t)+Math.max(...t))/2,r=(Math.min(...o)+Math.max(...o))/2,i=Math.hypot(Math.max(...t)-n,Math.max(...o)-r)+wt;return yt(h,n,r,i,(s,f,g)=>{let l=1/0;for(let d=0,u=e.length-2;d<e.length;u=d,d+=2){const c=e[d]-e[u],p=e[d+1]-e[u+1],y=n+f-e[u],v=r+g-e[u+1],T=Math.max(0,Math.min(1,(y*c+v*p)/(c*c+p*p||1)));l=Math.min(l,Math.hypot(y-c*T,v-p*T))}l<wt&&a.set(s,(1-(l/wt)**2)**2)}),it(h,[e],s=>a.set(s,1)),a}function St(h,e,t,o,a=1,n=0){const{frame:r,scale:i,w:s,h:f}=h,g=Math.max(0,Math.min(s-1.001,(t-r.x0)*i-.5)),l=Math.max(0,Math.min(f-1.001,(o-r.y0)*i-.5)),d=Math.floor(g),u=Math.floor(l),c=g-d,p=l-u,y=(v,T)=>e[(T*s+v)*a+n];return(y(d,u)*(1-c)+y(d+1,u)*c)*(1-p)+(y(d,u+1)*(1-c)+y(d+1,u+1)*c)*p}const $=2*Math.PI,nt=(h,e)=>Math.max(1,Math.round(h*e)),bt=h=>h-Math.floor(h);function q(h,e){let t=Math.imul(h^Math.imul(e+1,2654435761),2246822507);return t=Math.imul(t^t>>>13,3266489909),((t^t>>>16)>>>0)/4294967296}const Et=5,ct=11,ae=5.5,ne=(h,e)=>h.filter((t,o)=>q(e,o*7+3)<.66);function ie(h,e,t,o,a){const n=new Float32Array(h.length*ct*Et),r=nt(1/ae,a),i=Math.cos(e.angle),s=Math.sin(e.angle),f=2+8*e.speed;return h.forEach(([g,l],d)=>{for(let u=0;u<ct;u++){const c=bt(r*o/a+u/ct+q(t,d)),p=q(t,d*ct+u+900),y=f*c**1.4,v=(Math.sin($*(c*.8+q(t,d+400)))*.5+(p-.5)*1.2)*c*1.6;n.set([g+i*y-s*v,l+s*y+i*v,.4+(1.9+p)*c,Math.min(1,c/.04)*(1-c)**1.6,p],(d*ct+u)*Et)}}),n}const _t=8,gt={swallow:{span:.41,speed:10,height:5,beat:6,beating:.6,way:"dart",group:[2,5],apart:0},pigeon:{span:.68,speed:13,height:9,beat:5.5,beating:.9,way:"cross",group:[2,7],apart:1.5},crow:{span:.97,speed:9,height:12,beat:3.4,beating:.85,way:"cross",group:[1,3],apart:4},gull:{span:1.28,speed:8,height:11,beat:2.4,beating:.35,way:"soar",group:[1,3],apart:0},duck:{span:.89,speed:14,height:8,beat:6.5,beating:1,way:"cross",group:[2,3],apart:1.8},buzzard:{span:1.28,speed:8,height:19,beat:2,beating:.12,way:"soar",group:[1,2],apart:0},stork:{span:1.89,speed:9,height:17,beat:1.8,beating:.45,way:"cross",group:[1,2],apart:5}},Bt=Object.keys(gt),se=15,re=14;function kt(h,e,t){const o=Math.cos(e),a=Math.sin(e);let n=[-1,-1,1,-1,1,1,-1,1].map((s,f)=>s*(f&1?h.height:h.width)/2);for(const s of[1,-1]){const f=(l,d)=>se-s*(-l*a+d*o-t),g=[];for(let l=0,d=n.length-2;l<n.length;d=l,l+=2){const u=f(n[d],n[d+1]),c=f(n[l],n[l+1]);if(u<0!=c<0){const p=u/(u-c);g.push(n[d]+(n[l]-n[d])*p,n[d+1]+(n[l+1]-n[d+1])*p)}c>=0&&g.push(n[l],n[l+1])}n=g}let r=1/0,i=-1/0;for(let s=0;s<n.length;s+=2){const f=n[s]*o+n[s+1]*a;r=Math.min(r,f),i=Math.max(i,f)}return r<=i?[r-2,i+re]:[0,0]}function he(h,e,t,{water:o,houses:a}={water:!0,houses:!0}){const n=Bt.filter(i=>i==="gull"||i==="duck"?o:i==="pigeon"||i==="swallow"?a||o:!0).map((i,s)=>[q(e,30+s),i]).sort((i,s)=>i[0]-s[0]).map(i=>i[1]),r=Math.max(3,Math.min(8,Math.round(h.width*h.height/7e3)));return n.unshift(...n.splice(n.findIndex(i=>gt[i].way!=="cross"),1)),Array.from({length:r},(i,s)=>{const f=n[s%n.length],{speed:g,way:l,group:d}=gt[f],u=d[0]+Math.floor(q(e,80+s)*(d[1]-d[0]+1)),c=$*q(e,50+s);if(l!=="cross"){const F=h.x0+h.width*(.15+.7*q(e,60+s)),E=h.y0+h.height*(.15+.7*q(e,70+s));return{species:f,x:F,y:E,heading:c,birds:u,loops:1,wait:0,line:0}}const p=q(e,60+s)<.5?-1:1,y=Math.hypot(h.width,h.height)/2,v=Math.max(60,1.2*g*t);let T=y*.3*q(e,70+s),[w,m]=kt(h,c,T*p);for(;T<y*.8&&m-w>v;)[w,m]=kt(h,c,(T+=y/60)*p);const x=m-w,M=(w+m)/2;return{species:f,x:h.x0+h.width/2+Math.cos(c)*M-Math.sin(c)*T*p,y:h.y0+h.height/2+Math.sin(c)*M+Math.cos(c)*T*p,heading:c,birds:u,loops:Math.max(1,Math.ceil(x/(g*t))),wait:Math.max(0,t-x/g)*((s+.25*q(e,90+s))/r),line:x}})}function ce(h,e,t,o){const a=[],n=$*bt(t/o),r=bt(t/o)*o;return h.forEach((i,s)=>{const{span:f,speed:g,height:l,beat:d,beating:u,way:c,apart:p}=gt[i.species],y=Bt.indexOf(i.species),v=Math.cos(i.heading),T=Math.sin(i.heading),w=(m,x)=>.97-.42*Math.max(0,Math.min(1,.5+2.2*(Math.sin(m)+2*u-1)))*(.5+.5*Math.sin(x));for(let m=0;m<i.birds;m++){const x=q(e,s*97+m*13+200),M=q(e,s*97+m*13+205),F=f*(.9+.2*x);if(c==="cross"){const G=-Math.sqrt(m)*p*(.7+.6*x),N=m?(M-.5)*2*Math.sqrt(m)*p*1.3:0;for(let W=0;W<i.loops;W++){const U=r+W*o-i.wait-i.line/(2*g),X=g*U+G+.6*Math.sin(U*.7+x*9),b=N+5*Math.sin(U*.23+s)+.6*Math.sin(U*.9+M*7),L=Math.atan2(1.15*Math.cos(U*.23+s)+.54*Math.cos(U*.9+M*7),g);a.push(i.x+v*X-T*b,i.y+T*X+v*b,i.heading+L,F,w(U*1.1+x*$,$*(U*d*(.95+.1*M)+x)),y,l,-.5*Math.sin(U*.23+s))}continue}const E=x<.5?-1:1,S=n*nt(.16,o)+x*$,C=n*nt(d,o)+M*$;let D,B,Z,J,Q;if(c==="soar"){const G=9+9*M,N=E*nt(g/($*G),o),W=Math.min(26,g*o/($*Math.abs(N)))*(.85+.15*x),U=n*N+x*$,X=n+M*$;D=W*Math.cos(U)+4*Math.cos(X),B=.86*W*Math.sin(U)+4*Math.sin(X),Z=-W*N*Math.sin(U)-4*Math.sin(X),J=.86*W*N*Math.cos(U)+4*Math.cos(X),Q=.6*E}else{const G=nt(.12,o),N=G+nt(.12,o)+1,W=Math.min(17,g*o/($*Math.hypot(G,.55*N))),[U,X,b,L]=[x,M,x*3.7,M*5.3].map(R=>R*$);D=W*(Math.cos(G*n+U)+.55*Math.cos(N*n+b)),B=W*(.8*Math.sin(E*G*n+X)+.5*Math.sin(N*n+L)),Z=-(G*Math.sin(G*n+U)+.55*N*Math.sin(N*n+b)),J=.8*E*G*Math.cos(E*G*n+X)+.5*N*Math.cos(N*n+L),Q=.7*Math.sin(N*n+L)}a.push(i.x+D,i.y+B,Math.atan2(J,Z),F,w(S,C),y,l,Q)}}),Float32Array.from(a)}const at=(h,e,t)=>{const o=Math.max(0,Math.min(1,(t-h)/(e-h)));return o*o*(3-2*o)},xt=(h,e)=>{const t=h[e]+h[e+1]+h[e+2]+24;return[(h[e]+8)/t,(h[e+1]+8)/t]},It=h=>h.sort((e,t)=>e-t)[h.length>>1];class At{constructor(e,t,o){this.w=e,this.h=t,this.table=new Float64Array((e+1)*(t+1));for(let a=0;a<t;a++){let n=0;for(let r=0;r<e;r++)n+=o(a*e+r),this.table[(a+1)*(e+1)+r+1]=this.table[a*(e+1)+r+1]+n}}table;mean(e,t,o){const a=Math.max(0,e-o),n=Math.max(0,t-o),r=Math.min(this.w,e+o+1),i=Math.min(this.h,t+o+1),s=this.table,f=this.w+1;return(s[i*f+r]-s[n*f+r]-s[i*f+a]+s[n*f+a])/((r-a)*(i-n))}}const dt=2.6,le=[.07,.17],ue=[.15,.27],de=[.045,.1],fe=1.3;function me(h,e,t,o=[]){const{width:a,height:n,data:r}=h,i=a*n,s=new Uint8Array(i*3),f=new Float32Array(i),g=new Float32Array(i),l={water:[[],[]],shore:[[],[]],leaf:[[],[]]};for(let m=0;m<n;m++)for(let x=0;x<a;x++){const M=m*a+x,F=e.x0+(x+.5)/a*e.width,E=e.y0+(m+.5)/n*e.height;f[M]=St(t.grid,t.bank,F,E),g[M]=St(t.grid,t.ground,F,E,4,3)/127;const S=g[M]>.6?l.leaf:g[M]<=.02&&f[M]<-.4?l.water:f[M]>dt&&f[M]<.9*pt&&g[M]<=.02?l.shore:void 0;if(!S||S!==l.water&&(x+m)%5)continue;const[C,D]=xt(r,4*M);S[0].push(C),S[1].push(D)}const d=([m,x])=>m.length>40?[It(m),It(x)]:void 0,u=d(l.water),c=d(l.shore),p=d(l.leaf),y=!!u&&(!c||Math.hypot(u[0]-c[0],u[1]-c[1])>.08),v=(m,x)=>M=>{const[F,E]=xt(r,4*M);return 1-at(x[0],x[1],Math.hypot(F-m[0],E-m[1]))},T=a/e.width;if(t.hasWater){const m=E=>f[E]<dt?1:0,x=y?v(u,le):void 0,M=x&&new At(a,n,E=>m(E)?x(E):0),F=Math.max(1,Math.round(.2*T));for(let E=0;E<n;E++)for(let S=0;S<a;S++){const C=E*a+S;if(!m(C))continue;const D=M?at(.45,.8,M.mean(S,E,F))*at(dt,dt-1,f[C]):at(.3,-.5,f[C])*(1-at(0,.15,g[C]));s[3*C]=Math.round(255*D)}}if(p){const m=new At(a,n,v(p,ue)),x=Math.max(1,Math.round(.45*T));for(let M=0;M<n;M++)for(let F=0;F<a;F++)g[M*a+F]>0&&(s[3*(M*a+F)+1]=Math.round(255*at(.45,.85,m.mean(F,M,x))))}const w={frame:e,w:a,h:n,scale:T};for(const m of o){const x=[],M=[];it(w,m,S=>{const[C,D]=xt(r,4*S);x.push(C),M.push(D)});const F=d([x,M]);if(!F||F[0]/F[1]>fe)continue;const E=v(F,de);it(w,m,S=>s[3*S+2]=Math.round(255*E(S)*(1-at(0,.1,g[S]))))}return s}const ft=(h,e,t)=>{let o=!1;for(let a=0,n=h.length-2;a<h.length;n=a,a+=2)h[a+1]>t!=h[n+1]>t&&e<(h[n]-h[a])*(t-h[a+1])/(h[n+1]-h[a+1])+h[a]&&(o=!o);return o},pe=.8,ge=2.4,ve=34;function we(h,e,t,o){const a=Math.round((e[0]-t.x0)*o-.5),n=Math.round((e[1]-t.y0)*o-.5),r=Math.round(1.3*o),i=Math.max(1,Math.round(.12*o));let s=22,f=e;for(let g=n-r;g<=n+r;g++)for(let l=a-r;l<=a+r;l++){const d=h.mean(l,g,i);for(const u of[.5,.75,1]){let c=1/0;for(let p=0;p<8;p++)c=Math.min(c,h.mean(Math.round(l+Math.cos(p*Math.PI/4)*u*o),Math.round(g+Math.sin(p*Math.PI/4)*u*o),i));c-d>s&&(s=c-d,f=[t.x0+(l+.5)/o,t.y0+(g+.5)/o])}}return f}function xe(h,e,t){const{width:o,height:a,data:n}=h,r=o/e.width,i=new At(o,a,d=>Math.min(n[4*d],n[4*d+1],n[4*d+2])),s=Math.max(1,Math.round(pe*r)),f=Math.round(ge*r),g=Math.max(1,Math.round(.25*r)),l=[];for(const{rings:d}of t){const u=d[0];if(Dt(u)<30)continue;const c=u.map((w,m)=>m&1?(w-e.y0)*r:(w-e.x0)*r),p=c.filter((w,m)=>!(m&1)),y=c.filter((w,m)=>m&1);let v=ve,T;for(let w=Math.max(s,Math.floor(Math.min(...y)));w<Math.min(a-s,Math.max(...y));w+=g)for(let m=Math.max(s,Math.floor(Math.min(...p)));m<Math.min(o-s,Math.max(...p));m+=g){const x=1.6*r;if(!ft(c,m-x,w)||!ft(c,m+x,w)||!ft(c,m,w-x)||!ft(c,m,w+x))continue;const M=i.mean(m,w,s)-i.mean(m,w,f);M>v&&(v=M,T=[e.x0+(m+.5)/r,e.y0+(w+.5)/r])}T&&l.push(we(i,T,e,r))}return l.length?l:t.flatMap(d=>d.chimney&&d.chimney[0]>e.x0&&d.chimney[0]<e.x0+e.width&&d.chimney[1]>e.y0&&d.chimney[1]<e.y0+e.height?[d.chimney]:[])}const j=`#version 300 es
precision highp float;
#define TAU 6.28318530718
`,lt=`uniform vec4 uView;
vec4 place(vec2 p) { vec2 q = (p - uView.xy) / uView.zw; return vec4(q.x * 2.0 - 1.0, 1.0 - q.y * 2.0, 0.0, 1.0); }
vec2 corner() { return vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)); }
`,ye=`${j}${lt}
uniform vec4 uFrame;
out vec2 vWorld;
void main() { vWorld = uFrame.xy + corner() * uFrame.zw; gl_Position = place(vWorld); }`,Me=`${j}
in vec2 vWorld;
uniform sampler2D uPicture, uMasks, uNoise, uLight;
uniform highp sampler2D uGround, uSway;
uniform vec4 uFrame, uBounds, uFeather;
uniform vec2 uResolution, uWind;
uniform float uTime, uLoop, uNight, uBankLod, uSharp;
uniform float uWater, uTrees, uCrops, uClouds, uBoats, uLamps;
out vec4 outColor;

vec2 pictureUv(vec2 p) { return (p - uFrame.xy) / uFrame.zw; }
float turns(float hz) { return max(1.0, floor(hz * uLoop + 0.5)) * uTime / uLoop; }
vec2 noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  return texture(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0).rg;
}
/** The picture off its own pixels: Catmull-Rom in five bilinear reads, so that what moves stays as crisp as what does not. */
vec3 picture(vec2 uv) {
  if (uSharp < 0.5) return texture(uPicture, uv).rgb;
  vec2 size = vec2(textureSize(uPicture, 0)), at = uv * size, mid = floor(at - 0.5) + 0.5, f = at - mid;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, near = (mid - 1.0) / size, inner = (mid + w2 / w12) / size, far = (mid + 2.0) / size;
  float centre = w12.x * w12.y, n = w12.x * w0.y, s = w12.x * w3.y, w = w0.x * w12.y, e = w3.x * w12.y;
  vec3 sum = textureLod(uPicture, inner, 0.0).rgb * centre + textureLod(uPicture, vec2(inner.x, near.y), 0.0).rgb * n + textureLod(uPicture, vec2(inner.x, far.y), 0.0).rgb * s
    + textureLod(uPicture, vec2(near.x, inner.y), 0.0).rgb * w + textureLod(uPicture, vec2(far.x, inner.y), 0.0).rgb * e;
  return clamp(sum / (centre + n + s + w + e), 0.0, 1.0);
}
/** Ripples: two octaves of a vector noise around 0. */
vec2 ripple(vec2 p) { return noise2(p * 1.15) + 0.6 * noise2(p * 2.7 + 31.7) - 0.8; }
float cloudAt(vec2 p) {
  float n = 0.55 * noise2(p / 62.0).x + 0.3 * noise2(p / 27.0 + 9.3).x + 0.15 * noise2(p / 11.0 + 4.1).x;
  return smoothstep(0.5, 0.72, n);
}

void main() {
  vec2 p = vWorld, uv = pictureUv(p), fieldUv = (p - uBounds.xy) / uBounds.zw;
  vec4 ground = texture(uGround, fieldUv), sway = texture(uSway, fieldUv);
  vec3 masks = texture(uMasks, uv).rgb;
  float wind = length(uWind), crown = max(0.0, ground.a), leaf = masks.g, wet = masks.r;
  vec2 along = wind > 0.0 ? uWind / wind : vec2(1.0, 0.0), across = vec2(-along.y, along.x);

  // Trees: each crown swings around its foot, pushed by gusts that travel across the map with the wind.
  float warp = noise2(p / 38.0).x;
  float gust = 0.5 + 0.5 * sin(TAU * (dot(p, along) / 74.0 + 0.9 * warp - turns(0.11)));
  gust = (0.3 + 0.7 * gust * gust) * min(1.4, 0.35 + 0.65 * wind);
  float a = TAU * turns(0.27), b = TAU * turns(0.43);
  vec2 swing = vec2(sway.x * cos(a) - sway.y * sin(a), sway.z * cos(b) - sway.w * sin(b));
  float inTree = smoothstep(0.0, 0.06, crown);
  vec2 shift = inTree * leaf * uTrees * gust * (along * (0.26 * swing.x + 0.24 * crown) + (across * 0.16 + along * 0.1) * swing.y);
  vec2 own = noise2(p / 0.75), leaves = sin(TAU * (turns(0.9) + 2.0 * own)) * inTree * leaf * uTrees * gust;
  shift += 0.035 * leaves * crown;
  // Hulls ride with the water around them.
  shift += (1.0 - inTree) * uBoats * 0.38 * (across * swing.x + along * 0.6 * swing.y);

  // Standing crops: the wind rolls over the ears in waves that run ahead of each other, and the light runs with them.
  float crop = max(0.0, ground.z) * masks.b * (1.0 - inTree) * uCrops, roll = 0.0;
  if (crop > 0.003) {
    float ahead = dot(p, along), aside = dot(p, across);
    roll = 0.62 * sin(TAU * (ahead / 12.0 + 1.3 * noise2(p / 19.0).x - turns(0.4))) + 0.38 * sin(TAU * (ahead / 4.3 + aside / 15.0 + 1.5 * noise2(p / 6.0 + 5.1).y - turns(0.85)));
    crop *= min(1.4, 0.3 + 0.7 * wind) * (0.55 + 0.45 * gust);
    shift += crop * (along * (0.1 + 0.17 * roll) + across * 0.03 * leaves.x);
  }

  // Water: two copies of the ripples carried by the current take turns, each reset while the other shows.
  float still = 1.0 - clamp(length(ground.xy) * 1.6 - 0.3, 0.0, 1.0);
  vec2 current = mix(ground.xy * 0.75, along * 0.22, still);
  float span = uLoop / max(1.0, floor(uLoop / 2.6 + 0.5)), first = fract(uTime / span), second = fract(first + 0.5), share = abs(1.0 - 2.0 * first);
  vec2 n = vec2(0.0);
  if (wet > 0.003 && uWater > 0.0) {
    n = mix(ripple(p - current * span * (first - 0.5)), ripple(p - current * span * (second - 0.5) + 17.3), share) / sqrt(share * share + (1.0 - share) * (1.0 - share));
    shift += 0.17 * uWater * wet * n;
  }

  vec2 source = pictureUv(p - shift);
  vec3 unmoved = picture(uv), c = picture(source);
  if (wet > 0.003 && uWater > 0.0) {
    // A ripple never pulls the bank, a hull or a leaf into the water.
    c = mix(unmoved, c, max(1.0 - wet, smoothstep(0.5, 0.95, texture(uMasks, source).r)));
    float slope = dot(n, vec2(0.6, 0.8)), amount = wet * min(1.5, uWater) * (1.0 - 0.6 * uNight);
    c *= 1.0 + 0.2 * slope * amount;
    c += vec3(0.62, 0.74, 0.7) * 0.13 * amount * smoothstep(0.42, 0.95, n.x * 0.75 - n.y * 0.65);
    float bank = (1.0 - smoothstep(0.55, 0.93, textureLod(uMasks, uv, uBankLod).r)) * (1.0 - inTree);
    c = mix(c, vec3(0.8, 0.87, 0.83), 0.2 * amount * bank * smoothstep(0.0, 0.7, n.y + 0.2));
  }
  c *= 1.0 + 0.055 * (leaves.x + 0.5 * leaves.y) * smoothstep(0.05, 0.4, crown);

  c *= 1.0 + crop * vec3(0.15, 0.14, 0.08) * roll;

  if (uClouds > 0.0) {
    // The clouds of this loop fade into those of the next, one loop upwind.
    vec2 pace = uWind * 5.0 + along;
    float shade = mix(cloudAt(p - pace * uTime), cloudAt(p - pace * (uTime - uLoop)), uTime / uLoop);
    c *= 1.0 - vec3(0.27, 0.24, 0.18) * min(1.6, uClouds) * shade * (1.0 - 0.75 * uNight);
  }

  // Dusk warms, night drains and cools; the lamps give the picture its own colours back.
  float dusk = 4.0 * uNight * (1.0 - uNight), luma = dot(c, vec3(0.3, 0.59, 0.11));
  vec3 lit = c;
  c *= mix(vec3(1.0), vec3(1.05, 0.88, 0.74), 0.75 * dusk);
  c = mix(c, mix(vec3(luma), c, 0.5) * vec3(0.25, 0.34, 0.54) + vec3(0.004, 0.008, 0.02), uNight);
  if (uLamps > 0.0) {
    vec3 light = texture(uLight, gl_FragCoord.xy / uResolution).rgb * uLamps;
    float roof = smoothstep(0.1, 0.9, -ground.a);
    c += (lit * 1.25 + 0.035) * light * mix(1.0, 0.16, roof) * (1.0 - 0.45 * inTree);
  }
  // Under one step of the 8-bit output: no bands in the dark pools.
  c += (texture(uNoise, gl_FragCoord.xy / 256.0).b - 0.5) / 255.0;
  vec4 edge = vec4(p - uFrame.xy, uFrame.xy + uFrame.zw - p);
  vec4 fade = mix(vec4(1.0), clamp(edge / max(uFeather, vec4(1e-3)), 0.0, 1.0), step(1e-3, uFeather));
  outColor = vec4(c, fade.x * fade.y * fade.z * fade.w);
}`,be=`${j}${lt}
layout(location = 0) in vec4 aLamp;
layout(location = 1) in vec3 aColour;
uniform float uTime, uLoop, uGain, uFire;
out vec2 vLocal;
flat out vec3 vColour;
flat out float vStrength;
float turns(float hz) { return max(1.0, floor(hz * uLoop + 0.5)) * uTime / uLoop; }
void main() {
  float own = fract(sin(dot(aLamp.xy, vec2(12.9898, 78.233))) * 43758.5453), reach = aLamp.z * 2.0;
  float flicker = 1.0 + 0.07 * sin(TAU * (turns(1.3) + own)) + 0.05 * sin(TAU * (turns(2.9) + own * 7.0)) + 0.04 * sin(TAU * (turns(0.4) + own * 3.0));
  vLocal = corner() * 2.0 - 1.0;
  // A fire (negative strength) burns by day too, and dances.
  if (aLamp.w < 0.0) flicker = 0.8 + 0.2 * sin(TAU * (turns(1.7) + own)) * sin(TAU * (turns(0.6) + own * 5.0)) + 0.14 * sin(TAU * (turns(4.1) + own * 9.0)) + 0.1 * sin(TAU * (turns(7.3) + own * 2.0));
  vColour = aColour;
  vStrength = abs(aLamp.w) * flicker * (aLamp.w < 0.0 ? uFire : uGain);
  gl_Position = place(aLamp.xy + vLocal * reach);
}`,Ee=`${j}
in vec2 vLocal;
flat in float vStrength;
flat in vec3 vColour;
out vec4 outColor;
void main() {
  float d = max(0.0, 1.0 - length(vLocal));
  outColor = vec4(vColour * vStrength * (0.95 * d * d + 0.9 * pow(d, 7.0)), 1.0);
}`,Ae=`${j}${lt}
layout(location = 0) in vec4 aPuff;
layout(location = 1) in float aSeed;
out vec2 vLocal;
flat out float vAlpha, vSeed;
void main() {
  vLocal = corner() * 2.0 - 1.0; vAlpha = aPuff.w; vSeed = aSeed;
  gl_Position = place(aPuff.xy + vLocal * aPuff.z * 1.35);
}`,Te=`${j}
in vec2 vLocal;
flat in float vAlpha, vSeed;
uniform sampler2D uNoise;
uniform float uSmoke, uNight;
out vec4 outColor;
void main() {
  float wisps = texture(uNoise, (vLocal * 1.6 + vSeed * 211.0) / 256.0 + vSeed).r * 0.6 + texture(uNoise, (vLocal * 3.6 + vSeed * 97.0) / 256.0).g * 0.4;
  float d = length(vLocal) + 0.55 * (wisps - 0.5), alpha = 0.5 * uSmoke * vAlpha * (1.0 - smoothstep(0.1, 0.95, d));
  outColor = vec4(mix(vec3(0.87, 0.86, 0.84), vec3(0.15, 0.18, 0.26), uNight), 1.0) * alpha;
}`,Re=`${j}${lt}
layout(location = 0) in vec4 aBird;
layout(location = 1) in vec4 aFlight;
uniform vec2 uCast;
uniform float uPixel;
out vec2 vLocal;
flat out float vOpen, vBlur, vBank, vHigh;
flat out int vKind;
void main() {
  vLocal = (corner() * 2.0 - 1.0) * 1.3; vOpen = aFlight.x; vKind = int(aFlight.y + 0.5); vHigh = aFlight.z; vBank = aFlight.w; vBlur = uPixel / aBird.w;
  vec2 u = vec2(cos(aBird.z), sin(aBird.z));
  gl_Position = place(aBird.xy + uCast * aFlight.z + (u * vLocal.x + vec2(-u.y, u.x) * vLocal.y) * aBird.w);
}`,Le=`${j}
in vec2 vLocal;
flat in float vOpen, vBlur, vBank, vHigh;
flat in int vKind;
uniform vec4 uInk;
uniform float uShadow;
out vec4 outColor;
const vec4 SHAPE[7] = vec4[7](vec4(0.26, 0.62, 0.20, 0.10), vec4(0.40, 0.42, 0.20, 0.25), vec4(0.42, 0.26, 0.13, 0.55), vec4(0.27, 0.40, 0.24, 0.12), vec4(0.30, 0.36, 0.15, 0.20), vec4(0.44, 0.16, 0.12, 0.70), vec4(0.36, 0.14, 0.09, 0.72));
const vec4 BODY[7] = vec4[7](vec4(0.38, 0.105, 0.42, 0.72), vec4(0.40, 0.16, 0.46, 0.68), vec4(0.38, 0.135, 0.46, 0.64), vec4(0.33, 0.085, 0.42, 0.46), vec4(0.44, 0.13, 0.74, 0.50), vec4(0.34, 0.115, 0.36, 0.52), vec4(0.30, 0.085, 0.62, 0.42));
const vec2 TAIL[7] = vec2[7](vec2(0.17, 0.75), vec2(0.22, -0.2), vec2(0.19, -0.25), vec2(0.11, 0.0), vec2(0.09, 0.0), vec2(0.29, -0.25), vec2(0.08, 0.0));
const vec3 WING[7] = vec3[7](vec3(0.10, 0.12, 0.17), vec3(0.47, 0.50, 0.55), vec3(0.09, 0.09, 0.10), vec3(0.66, 0.69, 0.72), vec3(0.36, 0.31, 0.25), vec3(0.34, 0.25, 0.17), vec3(0.84, 0.83, 0.79));
const vec3 TIP[7] = vec3[7](vec3(0.07, 0.07, 0.09), vec3(0.25, 0.27, 0.31), vec3(0.05, 0.05, 0.06), vec3(0.13, 0.13, 0.14), vec3(0.24, 0.21, 0.18), vec3(0.16, 0.12, 0.09), vec3(0.08, 0.08, 0.09));
const vec3 BACK[7] = vec3[7](vec3(0.09, 0.11, 0.18), vec3(0.40, 0.44, 0.50), vec3(0.08, 0.08, 0.09), vec3(0.88, 0.88, 0.86), vec3(0.42, 0.35, 0.27), vec3(0.30, 0.22, 0.15), vec3(0.88, 0.87, 0.83));
float under(float edge, float at, float soft) { return 1.0 - smoothstep(edge - soft, edge + soft, at); }
void main() {
  vec4 shape = SHAPE[vKind], body = BODY[vKind];
  vec2 tail = TAIL[vKind];
  float soft = 0.7 * vBlur + 0.02 + uShadow * 0.011 * vHigh, x = vLocal.x;
  // The wing on the inside of the turn drops away: it looks shorter.
  float open = vOpen * (1.0 - 0.16 * max(0.0, vBank * sign(vLocal.y))), y = abs(vLocal.y) / open;
  float lead = 0.12 + shape.z * sin(min(1.0, y / 0.9) * 2.6) - shape.y * y * y * y;
  float chord = shape.x * (1.0 - 0.42 * y) * sqrt(max(0.0, 1.0 - pow(y, mix(2.5, 9.0, shape.w))));
  float wing = under(lead, x, soft) * (1.0 - under(lead - chord, x, soft)) * under(1.0, y, soft);
  float s = clamp(-x / body.w, 0.0, 1.0), fan = mix(0.6 * body.y, tail.x, s);
  float end = body.w * (1.0 - tail.y * 0.45 * (1.0 - abs(vLocal.y) / tail.x));
  float tails = under(fan, abs(vLocal.y), soft) * step(x, 0.0) * under(end, -x, soft);
  float trunk = under(1.0, length(vec2((x - 0.02) / body.x, vLocal.y / body.y)), soft / body.y);
  // The neck narrows to a round head, and a short bill leads it.
  float head = 0.62 * body.y, ahead = body.z - head;
  float neck = under(mix(0.8 * body.y, 0.45 * body.y, clamp(x / ahead, 0.0, 1.0)), abs(vLocal.y), soft) * step(0.0, x) * under(ahead, x, soft);
  neck = max(neck, under(1.0, length(vec2((x - ahead) / (1.25 * head), vLocal.y / head)), soft / head));
  neck = max(neck, under(0.3 * head * (1.0 - (x - ahead) / (2.4 * head)), abs(vLocal.y), 0.6 * soft) * step(ahead, x) * under(ahead + 2.2 * head, x, soft));
  float torso = max(trunk, neck), cover = max(max(wing, tails), torso);
  if (uShadow > 0.5) { outColor = vec4(uInk.rgb, 1.0) * uInk.a * cover * (1.0 - 0.018 * vHigh); return; }
  // Flight feathers darken the rear edge and the tip; the light from the upper left picks one wing out as the bird turns.
  float rear = smoothstep(0.35, 0.95, (lead - x) / max(chord, 0.02));
  vec3 c = mix(WING[vKind], TIP[vKind], max(smoothstep(0.62, 0.9, y), 0.6 * rear));
  c = mix(c, mix(BACK[vKind], TIP[vKind], 0.5), (1.0 - wing) * tails);
  c = mix(c, BACK[vKind], torso);
  c *= 1.0 + 0.13 * vBank * sign(vLocal.y) * wing + 0.08 * torso;
  outColor = vec4(c * uInk.rgb, 1.0) * uInk.a * cover;
}`,Fe=`${j}${lt}
uniform vec4 uFrame;
out vec2 vWorld;
void main() { vWorld = uFrame.xy + corner() * uFrame.zw; gl_Position = place(vWorld); }`,Se=`${j}
in vec2 vWorld;
uniform vec4 uFrame, uInk;
uniform float uCell, uPixel, uHex, uHalf, uNight;
out vec4 outColor;
void main() {
  vec2 p = vWorld - uFrame.xy;
  float d;
  if (uHex > 0.5) {
    vec2 step2 = vec2(1.7320508, 1.0) * uCell;
    vec2 a = mod(p, step2) - 0.5 * step2, b = mod(p - 0.5 * step2, step2) - 0.5 * step2;
    vec2 q = abs(dot(a, a) < dot(b, b) ? a : b);
    d = 0.5 * uCell - max(q.y, q.y * 0.5 + q.x * 0.8660254);
  } else {
    vec2 q = abs(fract(p / uCell + 0.5) - 0.5) * uCell;
    d = min(q.x, q.y);
  }
  float line = uInk.a * clamp((uHalf - d) / uPixel + 0.5, 0.0, 1.0), halo = 0.25 * (1.0 - 0.6 * uNight) * uInk.a * clamp((uHalf - d) / uPixel + 1.5, 0.0, 1.0) * (1.0 - line);
  outColor = vec4(uInk.rgb * line + vec3(step(dot(uInk.rgb, vec3(0.3, 0.59, 0.11)), 0.5)) * halo, line + halo);
}`,_e=["water","trees","crops","smoke","birds","clouds","boats","lights"],Nt=2048,ke=[.42,.56];class Ie{constructor(e){this.canvas=e;const t=e.getContext("webgl2",{alpha:!1,antialias:!1,preserveDrawingBuffer:!1,powerPreference:"high-performance"});if(!t)throw new Error("WebGL2 is unavailable: the battlemap cannot be animated on this device.");this.gl=t,this.programs={ground:this.link(ye,Me),lamp:this.link(be,Ee),smoke:this.link(Ae,Te),bird:this.link(Re,Le),grid:this.link(Fe,Se)};const o=Uint8Array.from({length:256*256*4},(a,n)=>Math.floor(q(7321,n)*256));this.noise=this.texture(t.RGBA8,256,256,t.RGBA,t.UNSIGNED_BYTE,o,t.REPEAT),this.quad=t.createVertexArray(),this.sprites=this.instances(4,1),this.flights=this.instances(4,4),this.lamps=this.instances(4,3)}gl;bounds={x0:0,y0:0,width:1,height:1};chimneys=[];habitat={water:!1,houses:!1};programs;noise;quad;sprites;flights;lamps;lampCount=0;fires=0;glow=0;dark=!1;light;tiles=[];fields;setContent(e,t){this.clear(),this.bounds=Ot(e.map(p=>p.frame));const o=this.gl,a=Qt(t,jt(this.bounds)),{w:n,h:r}=a.grid;this.habitat={water:a.hasWater,houses:t.buildings.length>3},this.fields={ground:this.texture(o.RGBA8_SNORM,n,r,o.RGBA,o.BYTE,a.ground,o.CLAMP_TO_EDGE),sway:this.texture(o.RGBA8_SNORM,n,r,o.RGBA,o.BYTE,a.sway,o.CLAMP_TO_EDGE)};const i=[];e.forEach(({image:p,frame:y},v)=>{const T=Pe(p);for(const w of xe(T,y,t.buildings))i.some(m=>Math.hypot(m[0]-w[0],m[1]-w[1])<3)||i.push(w);this.tiles.push(this.tile(p,y,T,t,a,e.slice(0,v).map(w=>w.frame)))}),this.chimneys=i;const s=([p,y,v])=>zt(this.bounds,p,y,v),f=(t.fires??[]).filter(s).map(([p,y,v])=>[p,y,v,-.8]),g=[...t.lights.filter(s),...f],{lamps:l,fire:d,sky:u,night:c}=t.ambience??{lamps:[Tt],fire:Tt,sky:!0};this.glow=u?0:.6,this.dark=!!c,this.lampCount=g.length,this.fires=f.length,o.bindBuffer(o.ARRAY_BUFFER,this.lamps.buffer),o.bufferData(o.ARRAY_BUFFER,Float32Array.from(g.flatMap((p,y)=>[...p,...p[3]<0?d:l[Math.floor(q(4177,y)*l.length)]])),o.STATIC_DRAW)}tile(e,t,o,a,n,r){const i=this.gl,s=i.createTexture();i.bindTexture(i.TEXTURE_2D,s),i.texImage2D(i.TEXTURE_2D,0,i.RGBA8,i.RGBA,i.UNSIGNED_BYTE,e),this.sampling(i.CLAMP_TO_EDGE,!0);const f=this.texture(i.RGB8,o.width,o.height,i.RGB,i.UNSIGNED_BYTE,me(o,t,n,a.crops),i.CLAMP_TO_EDGE,!0),g=[0,0,0,0],l=t.x0+t.width,d=t.y0+t.height,u=.08*Math.min(t.width,t.height);for(const c of r){if(!Rt(t,c))continue;const p=c.x0+c.width,y=c.y0+c.height,v=Math.min(l,p)-Math.max(t.x0,c.x0)<Math.min(d,y)-Math.max(t.y0,c.y0);v&&c.x0<t.x0&&(g[0]=Math.max(g[0],Math.min(u,p-t.x0))),!v&&c.y0<t.y0&&(g[1]=Math.max(g[1],Math.min(u,y-t.y0))),v&&p>l&&(g[2]=Math.max(g[2],Math.min(u,l-c.x0))),!v&&y>d&&(g[3]=Math.max(g[3],Math.min(u,d-c.y0)))}return{frame:t,pixels:e.width,picture:s,masks:f,feather:g}}draw(e){const{gl:t,canvas:o}=this;if(!this.fields)return;const{effects:a,view:n,night:r}=e,i=(e.time%e.loop+e.loop)%e.loop,s=n.width/o.width,f={uView:[n.x0,n.y0,n.width,n.height],uTime:i,uLoop:e.loop,uNight:this.dark?0:r},g=a.lights>0&&(this.fires>0||this.lampCount>0&&(r>.15||this.glow>0));t.disable(t.DEPTH_TEST),g&&this.drawLight(f,a.lights*Math.max(this.glow,Math.min(1,(r-.15)/.5)),a.lights*(.35+.65*r)),t.bindFramebuffer(t.FRAMEBUFFER,null),t.viewport(0,0,o.width,o.height),t.clearColor(.07,.08,.07,1),t.clear(t.COLOR_BUFFER_BIT),t.enable(t.BLEND),t.blendFuncSeparate(t.SRC_ALPHA,t.ONE_MINUS_SRC_ALPHA,t.ONE,t.ONE);const l=this.use(this.programs.ground,{...f,uBounds:[this.bounds.x0,this.bounds.y0,this.bounds.width,this.bounds.height],uResolution:[o.width,o.height],uWind:[Math.cos(e.wind.angle)*e.wind.speed,Math.sin(e.wind.angle)*e.wind.speed],uWater:a.water,uTrees:a.trees,uCrops:a.crops,uClouds:a.clouds,uBoats:a.boats,uLamps:g?1:0});this.bind(l,{uGround:this.fields.ground,uSway:this.fields.sway,uNoise:this.noise,uLight:this.light?.texture??this.noise},2),t.bindVertexArray(this.quad);for(const y of this.tiles){if(!Rt(y.frame,n))continue;const{x0:v,y0:T,width:w,height:m}=y.frame;this.set(l,{uFrame:[v,T,w,m],uFeather:y.feather,uSharp:y.pixels/w<1.25/s?1:0,uBankLod:Math.log2(Math.max(1,Math.min(Nt,y.pixels)/w*1.1))}),this.bind(l,{uPicture:y.picture,uMasks:y.masks},0),t.drawArrays(t.TRIANGLE_STRIP,0,4)}const d=Math.round((this.bounds.x0-n.x0)/s),u=Math.round((this.bounds.y0-n.y0)/s),c=Math.round(this.bounds.width/s),p=Math.round(this.bounds.height/s);if(t.enable(t.SCISSOR_TEST),t.scissor(d,o.height-u-p,c,p),t.blendFunc(t.ONE,t.ONE_MINUS_SRC_ALPHA),a.smoke>0&&this.chimneys.length){const y=this.use(this.programs.smoke,{...f,uSmoke:a.smoke});this.bind(y,{uNoise:this.noise},0),this.drawSprites(this.sprites,ie(ne(this.chimneys,e.seed),e.wind,e.seed,i,e.loop),Et)}if(a.birds>0){const y=ce(he(this.bounds,e.seed,e.loop,this.habitat),e.seed,i,e.loop),v=this.use(this.programs.bird,{...f,uPixel:s,uCast:ke,uShadow:1,uInk:[.03,.05,.05,.34*Math.min(1,a.birds)*(1-.8*r)]});this.drawSprites(this.flights,y,_t);const T=1-.75*r;this.set(v,{uCast:[0,0],uShadow:0,uInk:[T,T,T,Math.min(1,a.birds)]}),t.drawArraysInstanced(t.TRIANGLE_STRIP,0,4,y.length/_t)}if(t.disable(t.SCISSOR_TEST),e.grid!=="none"){const y=[1,3,5].map(v=>parseInt(e.gridColour.slice(v,v+2),16)/255);this.use(this.programs.grid,{...f,uFrame:[this.bounds.x0,this.bounds.y0,this.bounds.width,this.bounds.height],uCell:e.cellMetres,uHex:e.grid==="hex"?1:0,uPixel:s,uHalf:.5*s*Wt(e.cellMetres/s),uInk:[y[0],y[1],y[2],e.gridStrength*Gt(e.cellMetres/s)]}),t.bindVertexArray(this.quad),t.drawArrays(t.TRIANGLE_STRIP,0,4)}t.bindVertexArray(null)}drawLight(e,t,o){const{gl:a,canvas:n}=this,r=Math.max(1,n.width>>1),i=Math.max(1,n.height>>1);if(this.light?.w!==r||this.light.h!==i){this.dropLight();const s=this.texture(a.RGBA8,r,i,a.RGBA,a.UNSIGNED_BYTE,null,a.CLAMP_TO_EDGE),f=a.createFramebuffer();a.bindFramebuffer(a.FRAMEBUFFER,f),a.framebufferTexture2D(a.FRAMEBUFFER,a.COLOR_ATTACHMENT0,a.TEXTURE_2D,s,0),this.light={texture:s,target:f,w:r,h:i}}a.bindFramebuffer(a.FRAMEBUFFER,this.light.target),a.viewport(0,0,r,i),a.clearColor(0,0,0,1),a.clear(a.COLOR_BUFFER_BIT),a.enable(a.BLEND),a.blendFunc(a.ONE,a.ONE),this.use(this.programs.lamp,{...e,uGain:t,uFire:o}),a.bindVertexArray(this.lamps.vao),a.drawArraysInstanced(a.TRIANGLE_STRIP,0,4,this.lampCount)}drawSprites(e,t,o){const a=this.gl;a.bindVertexArray(e.vao),a.bindBuffer(a.ARRAY_BUFFER,e.buffer),a.bufferData(a.ARRAY_BUFFER,t,a.DYNAMIC_DRAW),a.drawArraysInstanced(a.TRIANGLE_STRIP,0,4,t.length/o)}link(e,t){const o=this.gl,a=o.createProgram();for(const[r,i]of[[o.VERTEX_SHADER,e],[o.FRAGMENT_SHADER,t]]){const s=o.createShader(r);o.shaderSource(s,i),o.compileShader(s),o.attachShader(a,s),o.deleteShader(s)}if(o.linkProgram(a),!o.getProgramParameter(a,o.LINK_STATUS))throw new Error(`Battlemap shader: ${o.getProgramInfoLog(a)} ${(o.getAttachedShaders(a)??[]).map(r=>o.getShaderInfoLog(r)).join(" ")}`);const n=new Map;return{program:a,at(r){return n.has(r)||n.set(r,o.getUniformLocation(a,r)),n.get(r)}}}use(e,t){return this.gl.useProgram(e.program),this.set(e,t),e}set(e,t){const o=this.gl;for(const[a,n]of Object.entries(t)){const r=e.at(a);typeof n=="number"?o.uniform1f(r,n):n.length===2?o.uniform2f(r,n[0],n[1]):o.uniform4f(r,n[0],n[1],n[2],n[3])}}bind(e,t,o){const a=this.gl;Object.entries(t).forEach(([n,r],i)=>{a.activeTexture(a.TEXTURE0+o+i),a.bindTexture(a.TEXTURE_2D,r),a.uniform1i(e.at(n),o+i)})}texture(e,t,o,a,n,r,i,s=!1){const f=this.gl,g=f.createTexture();return f.bindTexture(f.TEXTURE_2D,g),f.pixelStorei(f.UNPACK_ALIGNMENT,1),f.texImage2D(f.TEXTURE_2D,0,e,t,o,0,a,n,r),this.sampling(i,s),g}sampling(e,t){const o=this.gl;t&&o.generateMipmap(o.TEXTURE_2D),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MIN_FILTER,t?o.LINEAR_MIPMAP_LINEAR:o.LINEAR),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MAG_FILTER,o.LINEAR),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_S,e),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_T,e)}instances(...e){const t=this.gl,o=t.createVertexArray(),a=t.createBuffer(),n=4*e.reduce((i,s)=>i+s,0);t.bindVertexArray(o),t.bindBuffer(t.ARRAY_BUFFER,a);let r=0;return e.forEach((i,s)=>{t.enableVertexAttribArray(s),t.vertexAttribPointer(s,i,t.FLOAT,!1,n,r),t.vertexAttribDivisor(s,1),r+=4*i}),t.bindVertexArray(null),{vao:o,buffer:a}}dropLight(){this.light&&(this.gl.deleteFramebuffer(this.light.target),this.gl.deleteTexture(this.light.texture),this.light=void 0)}clear(){const e=this.gl;for(const t of this.tiles)e.deleteTexture(t.picture),e.deleteTexture(t.masks);if(this.fields)for(const t of Object.values(this.fields))e.deleteTexture(t);this.tiles=[],this.fields=void 0}dispose(){this.clear(),this.dropLight(),this.gl.getExtension("WEBGL_lose_context")?.loseContext()}}function Pe(h){const e=Math.min(1,Nt/Math.max(h.width,h.height)),t=new OffscreenCanvas(Math.round(h.width*e),Math.round(h.height*e)),o=t.getContext("2d",{willReadFrequently:!0});return o.drawImage(h,0,0,t.width,t.height),o.getImageData(0,0,t.width,t.height)}const Ce=60,Pt=8,mt=30,Be=8192,Ne=2560,Ct=({grid:h,cellMetres:e,gridColour:t,gridStrength:o})=>({grid:h,cellMetres:e,gridColour:t,gridStrength:o}),Ue=[["north","▲"],["west","◀"],["east","▶"],["south","▼"]],De=[["dd2vtt","Universal VTT · .dd2vtt"],["foundry","Foundry VTT 14 · Scene ZIP"],["roll20","Roll20"],["owlbear","Owlbear Rodeo"]];function mo(h,e,t){const o=[...e];let a=Lt(o.map(b=>b.scene));const{dialog:n,body:r,tell:i}=Xt("battlemap-viewer",I.title,()=>J()),s=n.querySelector("h2");s.removeAttribute("data-i18n"),s.textContent=h,r.className="battlemap-viewer";const f=document.createElement("div"),g=document.createElement("canvas"),l=document.createElement("div");f.className="battlemap-stage",l.className="battlemap-controls",f.append(g),r.append(f,l);let d;try{d=new Ie(g),d.setContent(o,a)}catch(b){throw n.close(),b}let u=d.bounds;const c=Math.max(...o.map(b=>b.image.width/b.frame.width)),p=a.ambience?.sky===!1?0:1,y=a.ambience?.night?1:0,v={time:0,loop:Ce,view:u,night:y,wind:{angle:.45,speed:.8},seed:qt(JSON.stringify(a.frames[0])),effects:{water:1,trees:1,crops:1,smoke:1,birds:p,clouds:p,boats:1,lights:1},...Ct(Ht())},T=matchMedia("(prefers-reduced-motion: reduce)").matches;let w=!T,m=!1,x=0,M,F=1,E={x:u.x0+u.width/2,y:u.y0+u.height/2};const S=()=>{const b=g.width,L=g.height,R=Math.min(b/u.width,L/u.height)*F,_=b/R,A=L/R,z=(O,P,Y,k)=>k>=Y?P+Y/2:Math.max(P+k/2,Math.min(P+Y-k/2,O));return E={x:z(E.x,u.x0,u.width,_),y:z(E.y,u.y0,u.height,A)},{x0:E.x-_/2,y0:E.y-A/2,width:_,height:A}},C=()=>{const b=Math.min(2,devicePixelRatio||1),L=Math.max(1,Math.round(f.clientWidth*b)),R=Math.max(1,Math.round(f.clientHeight*b));(g.width!==L||g.height!==R)&&Object.assign(g,{width:L,height:R}),d.draw({...v,view:S()})},D=b=>{x=0,!m&&(w&&M!==void 0&&(v.time=(v.time+Math.min(.1,(b-M)/1e3))%v.loop),M=b,C(),w&&B())},B=()=>{!x&&!m&&(x=requestAnimationFrame(D))},Z=new ResizeObserver(B);Z.observe(f);function J(){m=!0,cancelAnimationFrame(x),Z.disconnect(),d?.dispose();for(const b of o)b.image.close()}if(f.addEventListener("wheel",b=>{b.preventDefault();const L=S(),R=g.getBoundingClientRect(),_=(b.clientX-R.left)/R.width-.5,A=(b.clientY-R.top)/R.height-.5,z=Math.max(1,Math.min(24,F*Math.exp(-b.deltaY*.0015))),O=1-F/z;E={x:E.x+_*L.width*O,y:E.y+A*L.height*O},F=z,B()},{passive:!1}),f.addEventListener("pointerdown",b=>f.setPointerCapture(b.pointerId)),f.addEventListener("pointermove",b=>{if(!f.hasPointerCapture(b.pointerId))return;const L=S(),R=g.getBoundingClientRect();E={x:E.x-b.movementX/R.width*L.width,y:E.y-b.movementY/R.height*L.height},B()}),t.extend){const b=Ue.map(([L,R])=>{const _=document.createElement("button");return _.type="button",_.className=`battlemap-arrow is-${L}`,_.textContent=R,_.title=`${tt(I[L])}. ${tt(I.extendHelp)}`,_.setAttribute("aria-label",tt(I[L])),_.onpointerdown=A=>A.stopPropagation(),_.onclick=async()=>{for(const A of b)A.disabled=!0;try{const A=await t.extend(L,E,z=>i(z));if(!A||!n.isConnected)return A?.image.close();if(o.some(({frame:z})=>Vt(z,A.frame)))A.image.close();else{const z=g.width/S().width;o.push(A),a=Lt(o.map(({scene:O})=>O)),d.setContent(o,a),u=d.bounds,v.view=u,F=Math.max(1,z/Math.min(g.width/u.width,g.height/u.height))}E={x:A.frame.x0+A.frame.width/2,y:A.frame.y0+A.frame.height/2},i(tt(I.extended)),B()}catch(A){i(A instanceof Error?A.message:String(A),!0)}finally{for(const A of b)A.disabled=!1}},_});f.append(...b)}async function Q(b,L){if(m)throw new Error("An export is already running");m=!0;const R=Math.min(c,b/Math.max(u.width,u.height));Object.assign(g,{width:2*Math.round(u.width*R/2),height:2*Math.round(u.height*R/2)}),g.style.objectFit="contain";try{return await L()}finally{m=!1,g.style.objectFit="",M=void 0,B()}}const G=(b=v.time,L=!1)=>Q(Math.min(Be,d.gl.getParameter(d.gl.MAX_RENDERBUFFER_SIZE)),()=>new Promise((R,_)=>{d.draw({...v,time:b,...L&&{grid:"none",night:0,effects:{...v.effects,birds:0,clouds:0,smoke:0}},view:u}),g.toBlob(A=>A?R(A):_(new Error("PNG export failed")),"image/png")})),N=()=>Q(Ne,async()=>{const b=["video/webm;codecs=vp8","video/webm;codecs=vp9","video/webm"].find(O=>globalThis.MediaRecorder?.isTypeSupported(O));if(!b)throw new Error(tt(I.noRecorder));const L=O=>d.draw({...v,time:O,loop:Pt,view:u}),R=g.captureStream(0),_=R.getVideoTracks()[0],A=async O=>{const P=new MediaRecorder(R,{mimeType:b,videoBitsPerSecond:2e7}),Y=[];P.ondataavailable=V=>Y.push(V.data);const k=new Promise((V,K)=>{P.onstop=()=>V(),P.onerror=()=>K(new Error("Recording failed"))});L(0),_.requestFrame(),await new Promise(V=>setTimeout(V,100)),P.start();const H=performance.now();for(let V=0;V<O;V++){L(V/mt),_.requestFrame();const K=H+(V+1)*1e3/mt;await new Promise(st=>setTimeout(st,Math.max(0,K-performance.now())))}return P.stop(),await k,Y};await A(mt*1.5);const z=await A(mt*Pt);return _.stop(),new Blob(z,{type:"video/webm"})}),W=async b=>{const{battlemapTable:L}=await Ut(async()=>{const{battlemapTable:_}=await import("./table-CKrRxjN8.js");return{battlemapTable:_}},__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29]),import.meta.url),{night:R}=v;return L(t.getWorld(),{name:Ft(h),format:b,picture:await G(0,!0),bounds:u,scene:a,map:t.map,cellMetres:v.cellMetres,light:R>.75?"night":R>.35?"dusk":"day"})};X();function U(){const b=document.createElement("fieldset"),L=document.createElement("legend"),R=document.createElement("select"),_=document.createElement("select"),A=document.createElement("input"),z=()=>{Object.assign(v,{grid:R.value,cellMetres:Number(_.value),gridColour:A.value,gridStrength:Number(O.value)});for(const P of[_,A,O])P.disabled=v.grid==="none";$t(Ct(v)),B()},O=rt(.1,1,.05,v.gridStrength,z,I.gridStrength);et(L,I.grid);for(const[P,Y]of[["square",I.square],["hex",I.hex],["none",I.noGrid]]){const k=document.createElement("option");k.value=P,et(k,Y),R.append(k)}for(const P of Kt)_.append(new Option(P===1.5?"1.5 m · 5 ft":`${P} m`,String(P)));A.type="color",R.setAttribute("aria-label",tt(I.grid)),R.value=v.grid,_.value=String(v.cellMetres),A.value=v.gridColour,R.onchange=_.onchange=A.oninput=z;for(const P of[_,A,O])P.disabled=v.grid==="none";b.className="battlemap-grid",b.append(L,R,ot(I.cell,_),ot(I.gridColour,A),ot(I.gridStrength,O)),l.append(b)}function X(){const b=k=>H=>{k(H),B()},L=ut(w?I.pause:I.play,()=>{w=!w,M=void 0,et(L,w?I.pause:I.play),B()});if(l.append(L),T){const k=document.createElement("p");k.className="hint",et(k,I.reduced),l.append(k)}U(),l.append(ot(I.time,rt(0,1,.01,y,b(k=>v.night=k))));const R=document.createElement("fieldset"),_=document.createElement("legend");et(_,I.effects),R.append(_);for(const k of _e.filter(H=>p||H!=="birds"&&H!=="clouds")){const H=document.createElement("input"),V=()=>{v.effects[k]=H.checked?Number(K.value):0,K.disabled=!H.checked,B()},K=rt(.1,2,.05,1,V,I.strength),st=ot(I[k],H);H.type="checkbox",H.checked=!0,H.onchange=V;const vt=document.createElement("div");vt.className="battlemap-effect",vt.append(st,K),R.append(vt)}l.append(R),l.append(ot(I.windDirection,rt(-180,180,1,v.wind.angle*180/Math.PI,b(k=>v.wind.angle=k*Math.PI/180)))),l.append(ot(I.windSpeed,rt(0,2,.05,v.wind.speed,b(k=>v.wind.speed=k))));const A=(k,H)=>{const V=k.dataset.i18n;k.disabled=!0,et(k,I.recording),H().then(({blob:K,extension:st})=>Yt(K,`${Ft(h)}.${st}`),K=>i(K instanceof Error?K.message:String(K),!0)).finally(()=>{k.disabled=!1,et(k,V)})},z=ut(I.exportLoop,()=>A(z,async()=>({blob:await N(),extension:"webm"}))),O=ut(I.exportStill,()=>A(O,async()=>({blob:await G(),extension:"png"}))),P=document.createElement("select"),Y=ut(I.exportTable,()=>A(Y,()=>W(P.value)));for(const[k,H]of De)P.append(new Option(H,k));P.setAttribute("aria-label",tt(I.exportTable)),Y.title=tt(I.exportTableHelp),l.append(z,O,Y,P)}return B(),{renderer:d,state:v,still:G,loop:N,table:W,close:()=>n.close()}}export{mo as openViewer};
