/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const x=({x0:t,y0:e,width:n,height:o},{x:s,y})=>s>=t&&s<=t+n&&y>=e&&y<=e+o,u=t=>({x:t.reduce((e,n)=>e+n.x,0)/t.length,y:t.reduce((e,n)=>e+n.y,0)/t.length}),l=t=>t.reduce((e,n,o)=>o?e+Math.hypot(n.x-t[o-1].x,n.y-t[o-1].y):0,0);function d(t,e){let n=l(t)*e;for(let o=1;o<t.length;o++){const[s,y]=[t[o-1],t[o]],c=Math.hypot(y.x-s.x,y.y-s.y);if(c>=n&&c>0)return{x:s.x+(y.x-s.x)*n/c,y:s.y+(y.y-s.y)*n/c};n-=c}return t[t.length-1]}const h=(t,e)=>`(${Math.round((e.x-t.x0)/t.width*100)}%, ${Math.round((e.y-t.y0)/t.height*100)}%)`;export{d as a,u as c,x as i,l,h as s};
