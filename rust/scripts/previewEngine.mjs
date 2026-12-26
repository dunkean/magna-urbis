// pkg/wasm-threads-preview: the threads package cut in two for the preview of Azgaar's Fantasy Map Generator (embed.html).
// The first file holds the functions a preview runs, a little over half of the engine; the second, the rest, is loaded by the first
// call that needs it. The code is the same, and so are the towns.
//
// The functions are those the reference towns run (web/scripts/preview_engine), as V8 compiles a function at its first call. Their
// numbers change with every build: the towns run again whenever the threads package changes (about a minute). wasm-split comes
// from the official Binaryen release, checked against its SHA-256 and kept in rust/target/tools (WASM_SPLIT=<path> replaces it).
// Without this package the preview uses the whole engine.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { targetRoot } from './wasmVariants.mjs';

const rustDir = resolve(fileURLToPath(new URL('..', import.meta.url))),
  webDir = resolve(rustDir, '../web'),
  source = join(rustDir, 'pkg/wasm-threads'),
  output = join(rustDir, 'pkg/wasm-threads-preview'),
  towns = join(webDir, 'scripts/preview_engine');
const GLUE = 'magna_urbis_wasm.js',
  MODULE = 'magna_urbis_wasm_bg.wasm',
  DEFERRED = 'magna_urbis_wasm_deferred.wasm';
const RELEASE = 'version_134.a';
const ARCHIVES = {
  'win32-x64': ['x86_64-windows', 'ef0abc38c2ff255e767709ee8796597bfb728f3eb5715eed9041b6398ac7ed16'],
  'linux-x64': ['x86_64-linux', '1d36402f83ccef82f7d53ed5cc4a1f55b73b4e9e141e469397cdcdc33d46f6dd'],
  'darwin-arm64': ['arm64-macos', '59b85a599916ea2956cf2cd83d7daf26911b3aa695c2102bb1daf39b818d732c'],
};
// What the browsers that run the threads package read. Newer encodings, which the tool would pick by itself, stay out.
const FEATURES = ['sign-ext', 'threads', 'mutable-globals', 'nontrapping-float-to-int', 'bulk-memory', 'bulk-memory-opt', 'exception-handling', 'reference-types', 'multivalue', 'extended-const'].map(name => `--enable-${name}`);

const sha256 = data => createHash('sha256').update(data).digest('hex');
function run(command, args, options = {}) {
  const { status, error, stderr } = spawnSync(command, args, { windowsHide: true, encoding: 'utf8', ...options });
  if (error || status) throw new Error(`${command}: ${error?.message ?? stderr?.slice(-600) ?? status}`);
}

async function wasmSplit() {
  if (process.env.WASM_SPLIT) return process.env.WASM_SPLIT;
  const archive = ARCHIVES[`${process.platform}-${process.arch}`];
  if (!archive) throw new Error('no wasm-split for this system (WASM_SPLIT=<path>)');
  const [system, digest] = archive,
    folder = join(targetRoot(), 'tools', `binaryen-${RELEASE}`),
    tool = join(folder, `binaryen-${RELEASE}`, 'bin', 'wasm-split' + (process.platform === 'win32' ? '.exe' : ''));
  if (existsSync(tool)) return tool;
  const response = await fetch(`https://github.com/WebAssembly/binaryen/releases/download/${RELEASE}/binaryen-${RELEASE}-${system}.tar.gz`);
  if (!response.ok) throw new Error(`Binaryen: HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (sha256(data) !== digest) throw new Error('Binaryen: unexpected SHA-256');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'release.tar.gz'), data);
  run(process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe') : 'tar', ['-xzf', 'release.tar.gz'], { cwd: folder });
  rmSync(join(folder, 'release.tar.gz'));
  return tool;
}

/** The pool of the threads package in Node: its workers are the browser's, which Node has under another name. */
const NODE_WORKERS = `import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
if (!isMainThread && workerData?.rayon)
  parentPort.once('message', async ({ init, receiver }) => {
    const engine = await import('../../../${GLUE}');
    await engine.default(init);
    parentPort.postMessage('ready');
    engine.wbg_rayon_start_worker(receiver);
  });
export async function startWorkers(module, memory, builder) {
  const start = () =>
    new Promise((ready, failed) => {
      const worker = new Worker(new URL(SELF), { workerData: { rayon: true } });
      worker.unref();
      worker.once('error', failed);
      worker.once('message', ready);
      worker.postMessage({ init: { module_or_path: module, memory }, receiver: builder.receiver() });
    });
  await Promise.all(Array.from({ length: builder.numThreads() }, start));
  builder.build();
}
`;

/** The numbers of the functions the reference towns run, half of the towns in each of two processes. */
async function functionsRun(engine) {
  cpSync(source, engine, { recursive: true });
  for (const snippet of readdirSync(join(engine, 'snippets'))) {
    const helper = join(engine, 'snippets', snippet, 'src/workerHelpers.js');
    if (existsSync(helper)) writeFileSync(helper, NODE_WORKERS.replace('SELF', JSON.stringify(pathToFileURL(helper).href)));
  }
  const halves = await Promise.all(['0/2', '1/2'].map(part => trace(engine, part)));
  return new Set(halves.flatMap(run => [...run]));
}

async function trace(engine, part) {
  const modules = new Map();
  let rest = '',
    said = '';
  await new Promise((done, failed) => {
    const child = spawn(process.execPath, ['--experimental-wasm-exnref', '--trace-wasm-compilation-times', join(webDir, 'node_modules/vitest/vitest.mjs'), 'run', '--config', join(towns, 'vitest.config.ts')], {
      cwd: webDir,
      env: { ...process.env, MAGNA_TRACE_ENGINE: engine, MAGNA_TRACE_PART: part },
      windowsHide: true,
    });
    const read = data => {
      const lines = (rest + data).split('\n');
      rest = lines.pop();
      for (const line of lines) {
        const [, module, index] = /^Compiled function (\w+)#(\d+) using/.exec(line) ?? [];
        if (!module) said = (said + line + '\n').slice(-3000);
        else modules.set(module, (modules.get(module) ?? new Set()).add(Number(index)));
      }
    };
    child.stdout.setEncoding('utf8').on('data', read);
    child.stderr.setEncoding('utf8').on('data', data => (said = (said + data).slice(-3000)));
    child.once('error', failed);
    child.once('exit', code => (code ? failed(new Error(`the reference towns failed\n${said}`)) : done()));
  });
  const engineRun = [...modules.values()].sort((a, b) => b.size - a.size)[0];
  if (!(engineRun?.size > 1000)) throw new Error('the reference towns told no function');
  return engineRun;
}

const COUNT_IMPORTS = `const m = new WebAssembly.Module(require('fs').readFileSync(process.argv[1])); process.stdout.write(String(WebAssembly.Module.imports(m).filter(i => i.kind === 'function').length))`;

/** The loader: the calls that leave the first file load the second, at once and in the thread that makes them (never the page's own). */
function splitGlue(code, table) {
  const imports = 'function __wbg_get_imports(memory) {';
  if (code.split(imports).length !== 2) throw new Error("the package's loader has changed");
  return code.replace(
    imports,
    () => `let deferredLoaded = false;
function loadDeferred() {
    if (deferredLoaded) return;
    const request = new XMLHttpRequest();
    request.open('GET', new URL('${DEFERRED}', import.meta.url), false);
    request.responseType = 'arraybuffer';
    request.send();
    if (request.status !== 200) throw new Error('The second part of the engine did not load: HTTP ' + request.status);
    // Its functions take their places in the shared table of the first file.
    new WebAssembly.Instance(new WebAssembly.Module(request.response), { primary: wasm });
    deferredLoaded = true;
}
const deferredFunction = index => (...args) => {
    if (!deferredLoaded) console.debug('Engine: second part loaded for function ' + index);
    loadDeferred();
    return wasm[${JSON.stringify(table)}].get(index)(...args);
};
function __wbg_get_imports(memory) {
    const imports = __wbg_get_first_imports(memory);
    imports['placeholder.deferred'] = new Proxy({}, { get: (_, index) => deferredFunction(Number(index)) });
    return imports;
}
function __wbg_get_first_imports(memory) {`,
  );
}

export async function buildPreviewEngine() {
  if (!existsSync(join(source, MODULE))) return rmSync(output, { recursive: true, force: true });
  const inputs = [join(source, MODULE), join(source, GLUE), fileURLToPath(import.meta.url), ...readdirSync(towns).map(name => join(towns, name))],
    stamp = sha256(inputs.map(path => sha256(readFileSync(path))).join());
  const stamped = join(output, 'source.sha256');
  if (existsSync(stamped) && readFileSync(stamped, 'utf8') === stamp) return console.log('pkg/wasm-threads-preview: unchanged.');
  const started = performance.now(),
    work = join(targetRoot(), `preview-engine-${process.pid}`);
  rmSync(output, { recursive: true, force: true });
  try {
    const tool = await wasmSplit(),
      ran = await functionsRun(join(work, 'engine')),
      module = join(source, MODULE),
      { stdout } = spawnSync(process.execPath, ['--experimental-wasm-exnref', '-e', COUNT_IMPORTS, module], { encoding: 'utf8', windowsHide: true }),
      imported = Number(stdout);
    if (!stdout || !Number.isInteger(imported)) throw new Error('the module could not be read');
    // The tool numbers the functions without the imported ones.
    writeFileSync(join(work, 'keep.txt'), [...ran].map(index => index - imported).filter(index => index >= 0).join('\n'));
    const made = join(work, 'package');
    cpSync(source, made, { recursive: true });
    run(tool, [...FEATURES, module, `--keep-funcs=@${join(work, 'keep.txt')}`, '-o1', join(made, MODULE), '-o2', join(made, DEFERRED)]);
    const read = `const m = new WebAssembly.Module(require('fs').readFileSync(process.argv[1])); process.stdout.write(JSON.stringify(WebAssembly.Module.imports(m).filter(i => i.kind === 'table').map(i => i.name)))`,
      tables = spawnSync(process.execPath, ['--experimental-wasm-exnref', '-e', read, join(made, DEFERRED)], { encoding: 'utf8', windowsHide: true }).stdout;
    // Beside the two tables of wasm-bindgen, the one through which the two files call each other.
    const shared = JSON.parse(tables || '[]').filter(name => !name.startsWith('__wbindgen'));
    if (shared.length !== 1) throw new Error(`unexpected tables: ${tables}`);
    writeFileSync(join(made, GLUE), splitGlue(readFileSync(join(source, GLUE), 'utf8'), shared[0]));
    writeFileSync(join(made, 'source.sha256'), stamp);
    renameSync(made, output);
    const size = path => (readFileSync(path).length / 1048576).toFixed(1);
    console.log(`pkg/wasm-threads-preview: ${size(module)} MiB -> ${size(join(output, MODULE))} + ${size(join(output, DEFERRED))} MiB on demand, ${ran.size} functions, in ${((performance.now() - started) / 1000).toFixed(0)} s`);
  } catch (error) {
    rmSync(output, { recursive: true, force: true });
    console.warn(`pkg/wasm-threads-preview not built (${error.message}); the preview will use the whole engine.`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildPreviewEngine();
