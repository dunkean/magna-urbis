// Cold-link one WebGL2 shader pair. The complete inventory uses ground_compile_all.mjs.
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { inGroundWindow } from './ground-compare/chrome.mjs';
import { registerPath, selectedBackends } from './ground-compare/inputs.mjs';
import { compileShaderBatch, quadVertex } from './ground-compare/shader-compile.mjs';

const { values, positionals: files } = parseArgs({ allowPositionals: true, options: { backend: { type: 'string', default: 'd3d11' }, gpu: { type: 'string', default: '4090' }, vertex: { type: 'string' }, defines: { type: 'string' }, register: { type: 'string' } } });
if (!files.length) throw Error('Usage: glsl_check.mjs [--backend d3d11|vulkan|both] [--vertex vertex.glsl | --defines A=1,B] [--register path] fragment.glsl ...');
if (values.gpu !== '4090') throw Error('This checker uses the RTX 4090');
if (values.vertex !== undefined && (!values.vertex || files.length !== 1 || values.defines)) throw Error('--vertex requires one fragment file and uses the supplied stage pair');
const backends = selectedBackends(values.backend);
const register = await registerPath(values.register);
const vertex = values.vertex ? await readFile(values.vertex, 'utf8') : quadVertex;
let fragment = (await Promise.all(files.map(file => readFile(file, 'utf8')))).join('\n');
if (!values.vertex) {
  const defines = values.defines?.split(',').filter(Boolean) ?? [];
  const header = ['#version 300 es', 'precision highp float;', 'precision highp int;', 'precision highp sampler2D;', 'precision highp sampler2DArray;', ...defines.map(define => `#define ${define.replace('=', ' ')}`)].join('\n');
  fragment = /^\s*#version/.test(fragment) ? fragment.replace(/^\s*#version[^\n]*\n/, `${header}\n`) : `${header}\n${fragment}`;
}
const bytes = Buffer.byteLength((values.vertex ? vertex + fragment : fragment).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' '));
const file = basename(files[0]);
let failed = false;
await inGroundWindow({ register, purpose: 'ground compile', run: file }, async withPage => {
  for (const backend of backends) {
    try {
      await withPage({ backend, cold: true }, async (page, { renderer }) => {
        const {
          rows: [result],
        } = await compileShaderBatch(page, [{ file, vertex, fragment }]);
        failed ||= !result.ok;
        console.log(`${backend}: ${result.ok ? 'OK' : 'FAILED'} ${Math.round(result.coldMs)} ms cold, ${bytes} bytes stripped, ${result.uniforms} active uniforms, ${renderer}`);
        if (result.log) console.log(result.log);
      });
    } catch (error) {
      failed = true;
      console.error(`${backend}: ${error.message}`);
    }
  }
});
process.exitCode = failed ? 1 : 0;
