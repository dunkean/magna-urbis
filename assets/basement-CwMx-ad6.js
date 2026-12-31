import{t as r}from"./roofLayer-BO284kLL.js";import{part as f,level as v}from"./document-BAi6Cvs4.js";import{L as c,v as p}from"./planFootprint-CZ3fapHv.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function d(e){let t=0;for(let s=0;s<(e.basements??0);s++)t+=e.levels[s].height;return t}function w(e,t){if(e.levels.length>=c)throw Error(r("Maximum de 32 niveaux atteint.","Maximum of 32 floors reached."));const s=e.levels[0];if(!s?.parts.length)throw Error(r("Dessinez d’abord un volume au niveau le plus bas.","Draw a volume on the lowest floor first."));const a=s.parts.find(o=>o.id===t),i=(a?[a]:s.parts).map(o=>({...f(o),roof:"none"})),n=v(i,2.6);n.windows="none";const l=(e.basements??0)+1,m=p({...e,basements:l,levels:[n,...e.levels]});e.levels.unshift(m.levels[0]),e.basements=l}export{w as a,d as b};
