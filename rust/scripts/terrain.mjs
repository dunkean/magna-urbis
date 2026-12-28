import { existsSync, watch } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildWasmVariant, buildWasmVariants } from './wasmVariants.mjs';
import { buildPreviewEngine } from './previewEngine.mjs';

const rustDir = fileURLToPath(new URL('..', import.meta.url));
const webDir = resolve(rustDir, '../web');
const cargoBin = join(homedir(), '.cargo', 'bin');
const env = { ...process.env, PATH: cargoBin + delimiter + (process.env.PATH ?? '') };
const action = process.argv[2] ?? 'dev';
const windows = process.platform === 'win32';
const executable = name => {
  const local = join(cargoBin, name + (windows ? '.exe' : ''));
  return existsSync(local) ? local : name;
};

function run(command, args, cwd = rustDir) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: 'inherit', windowsHide: true });
    child.once('error', error => reject(new Error(`${command}: ${error.message}`)));
    child.once('exit', code => code === 0 ? resolveRun() : reject(new Error(`${command} exited with ${code}`)));
  });
}

// Incremental `wasm-dev` package for the watch loop (single thread).
const wasm = () => buildWasmVariant('single', { dev: true });
const vite = (...args) => run(process.execPath, [join(webDir, 'node_modules/vite/bin/vite.js'), ...args], webDir);

// Native neural relief service (pure Rust, Vulkan/DX12/Metal through wgpu).
async function neural() {
  const neuralArgs = ['run', '--release', '-p', 'magna-urbis-neural', '--bin', 'neural', '--'];
  const weights = process.env.MAGNA_NEURAL_WEIGHTS ?? join(rustDir, 'pkg/neural-weights');
  if (!['coarse', 'base', 'decoder'].every(name => existsSync(join(weights, `${name}.safetensors`)))) {
    console.log('Préparation des poids neuronaux (une fois) depuis Infinite Map et le cache Terrain Diffusion…');
    await run(executable('cargo'), [...neuralArgs, 'export', '--out', weights]);
  }
  await run(executable('cargo'), [...neuralArgs, 'serve', '--weights', weights, ...process.argv.slice(3)]);
}

async function main() {
  if (action === 'wasm') return wasm();
  // Optimised browser packages: pkg/wasm (single thread) and pkg/wasm-threads.
  if (action === 'wasm-release') return buildWasmVariants().then(buildPreviewEngine);
  if (action === 'wasm-threads') return buildWasmVariant('threads').then(buildPreviewEngine);
  if (action === 'neural') return neural();
  if (action === 'neural-build') return run(executable('cargo'), ['build', '--release', '-p', 'magna-urbis-neural', '--bin', 'neural']);
  if (action === 'check') {
    await run(executable('cargo'), ['fmt', '--all', '--', '--check']);
    await run(executable('cargo'), ['clippy', '--workspace', '--all-targets', '--', '-D', 'warnings']);
    await run(executable('cargo'), ['check', '--workspace', '--target', 'wasm32-unknown-unknown']);
    return;
  }
  if (action === 'build') {
    await buildWasmVariants();
    await buildPreviewEngine();
    await vite('build', '--config', 'vite.v2.config.ts');
    return;
  }
  if (action !== 'dev') throw new Error('Usage: terrain.mjs dev|wasm|wasm-release|wasm-threads|build|check|neural|neural-build');
  await wasm();
  let timer, building = false, pending = false;
  async function rebuild() {
    if (building) { pending = true; return; }
    building = true;
    try { await wasm(); }
    catch (error) { console.error(error.message); }
    finally {
      building = false;
      if (pending) { pending = false; void rebuild(); }
    }
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => void rebuild(), 250); };
  const crateWatch = watch(join(rustDir, 'crates'), { recursive: true }, (_event, file) => {
    // Neural and interiors crates are independent of the terrain WASM package.
    if (file && /\.(rs|toml)$/.test(String(file)) && !/^(neural|interiors)/.test(String(file))) schedule();
  });
  const manifestWatch = watch(join(rustDir, 'Cargo.toml'), schedule);
  console.log('V2: http://127.0.0.1:5174/v2.html (Rust WASM auto-rebuild enabled)');
  try { await vite('--config', 'vite.v2.config.ts'); }
  finally { clearTimeout(timer); crateWatch.close(); manifestWatch.close(); }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
