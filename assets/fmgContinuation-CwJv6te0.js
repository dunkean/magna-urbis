import{s as a}from"./mapLabels-8XqzQVq8.js";import{v as n,w as l,x as u,y as s,z as m}from"./project-L_4lZ943.js";import"./i18n-CyCQiVbp.js";import"./viewDepth-CrP6-kid.js";import"./preload-helper-B7SoxsF6.js";import"./terrainProgress-Dz-w-CSZ.js";import"./deviceClass-B-QHT7-S.js";import"./languages-DRUaDSMJ.js";import"./settlements-fICWKBDb.js";import"./raster-CedfveuD.js";import"./view-Dx17apWq.js";import"./services-BteTk2dN.js";import"./machineTier-DKHPFdDy.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function T(i,p,e){if(e.source!=="azgaar-burg"||!e.seed||a(i.options.seed)!==e.seed)throw new Error("The incoming burg must have the same seed as the open project.");const o=i.urban?.local?.main?.growth,t=e.population;if(!t||!Number.isInteger(t))throw new Error("Supply a whole population in people.");if(o&&((o.leg??0)!==(o.legs?.length??0)||n(o).population!==l(o).at(-1)))throw new Error("Apply the last stage before extending this history.");let r=o?t===p.population?o:u(o,t):{from:p.population,target:t};if(!s(r))throw new Error("A first history needs two different populations.");return e.culture&&e.culture!==p.culture&&(r=m(r,{kind:"culture",culture:e.culture,leg:r.leg??0,population:p.population})),r}export{T as continueBurg};
