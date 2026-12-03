import{s as y,c as K}from"./cityEmbed.worker-BjkdMraY.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function j(e,n){const r=e.water;if(!r)throw new Error("The imported river needs vector hydrology.");const t=e.width,w=t/e.resolution,M={w:e.resolution,h:e.resolution,cell:w,data:e.height},p=[],m=[],u=[];let c=0;const g=(o,i,h)=>{p.push(o,i),m.push(Math.max(0,y(M,o,i)+.02));const d=n.headwater?Math.min(1,h/Math.min(300,t*.16)):1;u.push(K(2+(n.width-2)*d,r.widthScale??1))},[f,b]=n.points[0];g(f*t,b*t,0);for(let o=1;o<n.points.length;o++){const i=n.points[o-1],h=n.points[o],d=(h[0]-i[0])*t,v=(h[1]-i[1])*t,l=Math.hypot(d,v);if(!l)continue;const a=Math.max(1,Math.ceil(l/Math.min(w,25)));for(let s=1;s<=a;s++)g(i[0]*t+d*s/a,i[1]*t+v*s/a,c+l*s/a);c+=l}const x={id:1,joins:-1,points:p,level:m,area:u,kind:m.map(()=>0)};return{...e,water:{...r,editedNetwork:!0,rivers:{rivers:[x],widthScale:r.widthScale,oxbows:[],braids:[],distributaries:[],lengthKm:c/1e3,meanderRuns:0,meanderKm:0,braidedKm:0,avulsions:0,deltas:0,ms:0}}}}export{j as withImportedRiver};
