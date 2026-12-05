import{C as m,c as u,a as s,b as p}from"./view-C_24uWHc.js";import{aF as l}from"./urbanPack-BOX77Dsc.js";import"./i18n-cV3i63P4.js";import"./fmgNetworkRecipe-DQs4dkLk.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/function y(e){const t=new URLSearchParams(e.query);if((t.get("biome")??e.tags.biome)==="underdark")return"underdark";const i=t.get("climateZone")??t.get("climate")??e.tags.climate;return i==="snow"?"tundra":l[i??"temperate"]??"temperate"}function d(e){const t=new URLSearchParams(e.query),i=t.get("climate")??e.tags.climate??"temperate",c={...m[i]??m.temperate},n={temperature:"climTemperature",temperatureStd:"climTemperatureStd",precipitation:"climPrecipitation",precipitationCv:"climPrecipitationCv"};for(const a of Object.keys(n)){const r=t.get(a)??t.get(n[a]),o=Number(r);r!==null&&Number.isFinite(o)&&(c[a]=o)}return c}function C(e){const t=new URLSearchParams(e.query),i=u(t.get("climateZone")??t.get("climate")??e.tags.climate);if(i)return i;const c=d(e),n=a=>{const r=p[a];return Math.abs(r.temperature-c.temperature)/5+Math.abs(Math.log(r.precipitation/c.precipitation))+Math.abs(r.temperatureStd-c.temperatureStd)/300};return s.reduce((a,r)=>n(r)<n(a)?r:a)}export{y as decorBiome,d as decorClimate,C as decorClimateZone};
