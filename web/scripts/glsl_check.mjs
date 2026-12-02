// Links a WebGL2 program through headless Chrome and reports errors and cold link time.
// Pass --vertex vertex.glsl and one fragment file to check the exact pair. Without --vertex, fragments use the quad vertex shader.
// Default GPU is the RTX 4090 (the RTX 5090 is reserved by the owner); --gpu 5090 only with the owner's explicit go.
// Files are concatenated in order; "#version 300 es" and highp precision are prepended unless the first file has a #version line.
// One page at a time per GPU (lock dir), shader disk cache off, Chrome closed in finally. Never wrap this in a shell timeout.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gpuWindow } from './ground-compare/gpu-window.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const args = process.argv.slice(2);
let backend = 'd3d11';
let gpu = '4090';
let defines = [];
let vertexFile, register;
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--backend') backend = args[++i];
  else if (args[i] === '--gpu') gpu = args[++i];
  else if (args[i] === '--defines') defines = args[++i].split(',').filter(Boolean);
  else if (args[i] === '--vertex') vertexFile = args[++i] ?? '';
  else if (args[i] === '--register') register = args[++i] ?? '';
  else files.push(args[i]);
}
if (!files.length) throw Error('usage: glsl_check.mjs [--backend d3d11|vulkan|both] [--vertex vertex.glsl | --defines A=1,B] [--register path] fragment.glsl ...');
if (vertexFile !== undefined && (!vertexFile || files.length !== 1 || defines.length)) throw Error('--vertex requires one fragment file and uses both sources verbatim');
if (register !== undefined && (!register || gpu !== '4090')) throw Error('--register requires a build register path and the RTX 4090');

const quadVertex = '#version 300 es\nin vec2 aPos; out vec2 vUv; void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }';
const vertex = vertexFile ? readFileSync(resolve(vertexFile), 'utf8') : quadVertex;
let fragment = files.map(f => readFileSync(resolve(f), 'utf8')).join('\n');
if (!vertexFile) {
  const header = ['#version 300 es', 'precision highp float;', 'precision highp int;', 'precision highp sampler2D;', 'precision highp sampler2DArray;', ...defines.map(d => `#define ${d.replace('=', ' ')}`)].join('\n');
  fragment = /^\s*#version/.test(fragment) ? fragment.replace(/^\s*#version[^\n]*\n/, `${header}\n`) : `${header}\n${fragment}`;
}
const strippedBytes = source =>
  Buffer.byteLength(
    source
      .replace(/\/\/[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\s+/g, ' '),
  );
const bytes = strippedBytes(fragment) + (vertexFile ? strippedBytes(vertex) : 0);

// Cores 9-23 for Chrome, inherited from this process.
execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${process.pid}).ProcessorAffinity = 0xFFFE00`], { windowsHide: true });
const deviceId = { 4090: '0x2684', 5090: '0x2B85' }[gpu];
if (!deviceId) throw Error(`unknown --gpu ${gpu}`);
const finder = readFileSync(join(here, 'find-4090.ps1'), 'utf8').replace('desc.DeviceId == 0x2684', `desc.DeviceId == ${deviceId}`);
const luid = execFileSync('powershell.exe', ['-NoProfile', '-Command', finder], { encoding: 'utf8', windowsHide: true }).trim();
if (!/^-?\d+,\d+$/.test(luid)) throw Error(`No RTX ${gpu} LUID`);

const lock = join(tmpdir(), gpu === '4090' ? 'magna-glsl-check.lock' : `magna-glsl-check-${gpu}.lock`);
const takeLock = async () => {
  for (;;) {
    checkInterrupted();
    try {
      mkdirSync(lock);
      return;
    } catch {
      try {
        if (Date.now() - statSync(lock).mtimeMs > 120_000) rmSync(lock, { recursive: true, force: true });
      } catch {}
      await new Promise(r => setTimeout(r, 250));
    }
  }
};

let activeBrowser;
let interrupted = false;
const checkInterrupted = () => {
  if (interrupted) throw Error('Interrupted');
};

async function check(angle) {
  const dir = await mkdtemp(join(tmpdir(), 'glsl-check-'));
  const env = { ...process.env, VK_LOADER_DEVICE_ID_FILTER: deviceId };
  try {
    activeBrowser = await chromium.launchPersistentContext(dir, {
      headless: true,
      channel: 'chrome',
      env,
      args: [`--use-angle=${angle}`, '--enable-gpu', '--ignore-gpu-blocklist', `--use-adapter-luid=${luid}`, '--disable-gpu-shader-disk-cache'],
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
    });
    checkInterrupted();
    const [page] = activeBrowser.pages();
    return await page.evaluate(
      async ({ vertex, fragment }) => {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return { error: 'no webgl2' };
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        const par = gl.getExtension('KHR_parallel_shader_compile');
        const t0 = performance.now();
        const shader = (type, src) => {
          const s = gl.createShader(type);
          gl.shaderSource(s, src);
          gl.compileShader(s);
          return s;
        };
        const vs = shader(gl.VERTEX_SHADER, vertex);
        const fs = shader(gl.FRAGMENT_SHADER, fragment);
        const program = gl.createProgram();
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        if (par) while (!gl.getProgramParameter(program, par.COMPLETION_STATUS_KHR)) await new Promise(r => setTimeout(r, 2));
        const linked = gl.getProgramParameter(program, gl.LINK_STATUS);
        const ms = performance.now() - t0;
        const log = [
          ['vertex', gl.getShaderInfoLog(vs)],
          ['fragment', gl.getShaderInfoLog(fs)],
          ['link', gl.getProgramInfoLog(program)],
        ]
          .filter(([, message]) => message)
          .map(([stage, message]) => `${stage}: ${message}`)
          .join('\n');
        const uniforms = linked ? gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) : 0;
        return { renderer, linked, ms: Math.round(ms), log, uniforms };
      },
      { vertex, fragment },
    );
  } finally {
    try {
      await activeBrowser?.close();
    } finally {
      activeBrowser = undefined;
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

let failed = false;
async function checkBackends() {
  for (const angle of backend === 'both' ? ['d3d11', 'vulkan'] : [backend]) {
    checkInterrupted();
    const r = await check(angle);
    failed ||= !r.linked;
    console.log(`${angle}: ${r.linked ? 'OK' : 'FAILED'} ${r.ms ?? '-'} ms cold, ${bytes} bytes stripped, ${r.uniforms ?? 0} active uniforms, ${r.renderer ?? r.error}`);
    if (r.log) console.log(r.log.trim());
  }
}
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    interrupted = true;
    activeBrowser?.close().catch(console.error);
  });
if (register) {
  const inWindow = gpuWindow({
    register,
    purpose: 'ground compile',
    interrupted: () => interrupted,
    checkInterrupted,
    onLeaseLost: () => {
      interrupted = true;
      return activeBrowser?.close();
    },
  });
  await inWindow(basename(files[0]), checkBackends);
} else {
  await takeLock();
  try {
    await checkBackends();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}
process.exitCode = failed ? 1 : 0;
