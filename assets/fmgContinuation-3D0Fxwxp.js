import{s as a}from"./moatLine-2Mtk-VPB.js";import{h as n,g as l,j as u,v as s,w as m}from"./project-DEJo1Cg-.js";import"./viewDepth-BrGSNMsO.js";import"./preload-helper-B7SoxsF6.js";import"./terrainProgress-D9sSK4iA.js";import"./deviceClass-B-QHT7-S.js";import"./languages-C3TcXlj7.js";import"./urbanSilhouettes-CDoNzSeH.js";import"./standaloneBuildings-C9Sb5Nxc.js";import"./mapLabels-CXKv9umg.js";import"./view-Dx17apWq.js";import"./machineTier-BQezX5qc.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function x(i,p,e){if(e.source!=="azgaar-burg"||!e.seed||a(i.options.seed)!==e.seed)throw new Error("The incoming burg must have the same seed as the open project.");const o=i.urban?.local?.main?.growth,t=e.population;if(!t||!Number.isInteger(t))throw new Error("Supply a whole population in people.");if(o&&((o.leg??0)!==(o.legs?.length??0)||n(o).population!==l(o).at(-1)))throw new Error("Apply the last stage before extending this history.");let r=o?t===p.population?o:u(o,t):{from:p.population,target:t};if(!s(r))throw new Error("A first history needs two different populations.");return e.culture&&e.culture!==p.culture&&(r=m(r,{kind:"culture",culture:e.culture,leg:r.leg??0,population:p.population})),r}export{x as continueBurg};
