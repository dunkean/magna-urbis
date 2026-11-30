/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const o=1,t="surface-1.6.0",u="surface-1.5.2",A="population-1.2.0";var a=(l=>(l[l.Dry=0]="Dry",l[l.River=1]="River",l[l.Lake=2]="Lake",l[l.Ocean=3]="Ocean",l))(a||{}),S=(l=>(l[l.Flat=0]="Flat",l[l.Ridge=1]="Ridge",l[l.Shoulder=2]="Shoulder",l[l.Slope=3]="Slope",l[l.Hollow=4]="Hollow",l[l.Footslope=5]="Footslope",l[l.Valley=6]="Valley",l))(S||{}),h=(l=>(l[l.Residual=0]="Residual",l[l.Colluvial=1]="Colluvial",l[l.Alluvial=2]="Alluvial",l[l.Aeolian=3]="Aeolian",l[l.Coastal=4]="Coastal",l))(h||{}),R=(l=>(l[l.Natural=0]="Natural",l[l.Meadow=1]="Meadow",l[l.Crop=2]="Crop",l[l.Pasture=3]="Pasture",l[l.Orchard=4]="Orchard",l[l.Road=5]="Road",l[l.Built=6]="Built",l[l.Yard=7]="Yard",l))(R||{});function E(l){return{minX:l.originX,minZ:l.originZ,maxX:l.originX+(l.width-1)*l.spacingM,maxZ:l.originZ+(l.height-1)*l.spacingM}}function s(l){if(l?.aborted)throw new DOMException("Surface request aborted","AbortError")}function M(l){let e=2166136261;for(let r=0;r<l.length;r++)e=Math.imul(e^l.charCodeAt(r),16777619);return(e>>>0).toString(16).padStart(8,"0")}function d(l,e=0,r=1){return Math.max(e,Math.min(r,l))}export{h as D,S as L,R as O,u as S,a as W,s as a,A as b,d as c,t as d,o as e,M as h,E as t};
