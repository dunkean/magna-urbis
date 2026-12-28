import{n as i}from"./settlements-CVKD4EIa.js";import{l as a}from"./i18n-Cfr3Gspm.js";import"./viewDepth-Wc7ELfxE.js";import"./preload-helper-B7SoxsF6.js";import"./raster-ClUFIyHp.js";import"./terrainProgress-D5iFcB8U.js";import"./deviceClass-B-QHT7-S.js";import"./languages-Bv_Ofe-x.js";/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/async function c(r,o){if(o?.profile==="local")return(await i(o,"/urban",JSON.stringify({...r,kind:"freePlot"}))).json();const t=await a();return JSON.parse(t.urban_free_plot(JSON.stringify(r)))}export{c as urbanFreePlot};
