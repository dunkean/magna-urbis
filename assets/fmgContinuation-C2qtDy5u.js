import{s as a}from"./moatLine-CbplT_WI.js";import{h as n,j as l,k as u,v as m,w as s}from"./project-BN9CtZCM.js";import"./viewDepth-A-OmDhJa.js";import"./settlements-B4H12Ghq.js";import"./i18n-DcZAktPE.js";import"./preload-helper-B7SoxsF6.js";import"./terrainProgress-S-LMhnmD.js";import"./deviceClass-B-QHT7-S.js";import"./languages-BJRQnMNN.js";import"./raster-C73dBbwA.js";import"./services-B_vnHx9G.js";import"./edits-DRWozMPT.js";import"./noise-B5nM-XYB.js";import"./mapLabels-CRnjQsvL.js";import"./view-Dx17apWq.js";import"./machineTier-BQezX5qc.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function B(i,p,t){if(t.source!=="azgaar-burg"||!t.seed||a(i.options.seed)!==t.seed)throw new Error("The incoming burg must have the same seed as the open project.");const o=i.urban?.local?.main?.growth,e=t.population;if(!e||!Number.isInteger(e))throw new Error("Supply a whole population in people.");if(o&&((o.leg??0)!==(o.legs?.length??0)||n(o).population!==l(o).at(-1)))throw new Error("Apply the last stage before extending this history.");let r=o?e===p.population?o:u(o,e):{from:p.population,target:e};if(!m(r))throw new Error("A first history needs two different populations.");return t.culture&&t.culture!==p.culture&&(r=s(r,{kind:"culture",culture:t.culture,leg:r.leg??0,population:p.population})),r}export{B as continueBurg};
