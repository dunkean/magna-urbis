import{z as s,A as a}from"./moatLine-9zy7SPSe.js";import"./viewDepth-CD3ORHIg.js";import"./preload-helper-B7SoxsF6.js";import"./terrainProgress-YHHiFsQb.js";import"./deviceClass-B-QHT7-S.js";import"./languages-BKSiLYCM.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function y(r="",n="aerial"){const t=new URLSearchParams(r).get("style"),e=s(a(t)?t:"parchment"),i=e.palette.name;return{format:"magna-surface-presentation",version:1,defaultView:n,mapStyle:i,terrainStyleId:e.id,terrainStyleFamily:e.traits.family,water:structuredClone(e.water),palette:structuredClone(e.palette),paletteSource:"magna-urbis/render/styles.ts",colorSpace:"srgb-css",sourceQuery:r.length<=8192?r:void 0,sourceQueryReference:"source.meta.query",sourceStyleExplicit:a(t),policy:{geometry:"unchanged",materialAssignments:"preserved",labelsAndLayout:"existing-map-renderers"}}}export{y as magnaSurfacePresentation};
