// Browser builds of the WASM crates:
//   pkg/wasm, pkg/interiors  single thread
//   pkg/wasm-threads-preview  the same in two files, for the town preview (previewEngine.mjs)
//   pkg/wasm-threads      shared memory + wasm-bindgen-rayon pool (`threads` feature), thread-caching
//                         allocator, panic=unwind with wasm exception handling. Needs nightly flags:
//                         RUSTC_BOOTSTRAP=1 on the pinned stable toolchain and `-Z build-std` (rust-src).
// The browser picks one at runtime (rust/bridge/wasmThreads.ts, `?threads=auto|on|off|pool`).
//
// Profiles. Published packages use `release` (opt 3, thin LTO, 16 codegen units). Measured on the
// hanseatic 10k case (web/scripts/bench_urban_wasm.mjs, noise about +-15%): fat LTO with one codegen
// unit ~ thin LTO at run time, but it ran the whole-program optimisation on one core; +simd128 no
// gain, wasm-opt -O3 no gain (-9% size, 5 min with binaryen.js), the caching allocator neutral
// single-threaded. `dev: true` uses `wasm-dev` (Cargo.toml): incremental, urban at opt 1, for
// iterating in the browser only; never publish it.
//
// Cache. Every checkout and worktree builds into the main checkout's rust/target/wasm-<variant>
// (MAGNA_WASM_TARGET_DIR overrides the root), so a new worktree reuses std and the dependencies.
// Cargo names path cdylibs without a hash: the module last built by another worktree would look
// fresh here, so the final crate is relinked whenever the building tree changes.
//
// MAGNA_WASM_OPT=1 runs wasm-opt -O3 (WASM_OPT=<path>, else web/node_modules/binaryen, else PATH).
// MAGNA_WASM_KEEP_NAMES=1 keeps function names in release WASM for browser profiling.
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rustDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const webDir = resolve(rustDir, '../web');
const cargoBin = join(homedir(), '.cargo', 'bin');
const windows = process.platform === 'win32';
const executable = name => {
  const local = join(cargoBin, name + (windows ? '.exe' : ''));
  return existsSync(local) ? local : name;
};

function run(command, args, extraEnv = {}, cwd = rustDir) {
  const env = { ...process.env, PATH: cargoBin + delimiter + (process.env.PATH ?? ''), ...extraEnv };
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: 'inherit', windowsHide: true });
    child.once('error', error => reject(new Error(`${command}: ${error.message}`)));
    child.once('exit', code => code === 0 ? resolveRun() : reject(new Error(`${command} exited with ${code}`)));
  });
}

/** rust/target of the main checkout, shared by its worktrees (this checkout's own when git is unavailable). */
export function targetRoot() {
  if (process.env.MAGNA_WASM_TARGET_DIR) return resolve(process.env.MAGNA_WASM_TARGET_DIR);
  const git = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: rustDir, encoding: 'utf8', windowsHide: true });
  const common = git.status === 0 ? git.stdout.trim() : '';
  const shared = common && join(dirname(common), 'rust');
  return join(shared && existsSync(shared) ? shared : rustDir, 'target');
}

// Rust's wasm32 default features (wasm-opt must accept what the module uses).
const BASE_FEATURES = ['--enable-bulk-memory', '--enable-nontrapping-float-to-int', '--enable-sign-ext',
  '--enable-mutable-globals', '--enable-reference-types', '--enable-multivalue'];
const CRATES = {
  wasm: { pkg: 'magna-urbis-wasm', out: { single: 'pkg/wasm', threads: 'pkg/wasm-threads' } },
  'interiors-wasm': { pkg: 'magna-urbis-interiors-wasm', out: { single: 'pkg/interiors' } },
};
export const VARIANTS = {
  single: {
    targetDir: 'wasm-single',
    rustflags: '',
    cargo: [],
    opt: BASE_FEATURES,
  },
  threads: {
    targetDir: 'wasm-threads',
    // Atomics need std rebuilt with them. The target default is panic=abort:
    // unwind (catch_unwind in the urban kernels) needs wasm exception handling,
    // in the standard exnref encoding (try_table: Chrome 137+, Firefox 131+,
    // Safari 18.4+; Firefox warns the legacy try/catch is deprecated).
    // MAGNA_WASM_LEGACY_EH=1 emits the legacy encoding for older browsers.
    // rustc does not link wasm32-unknown-unknown with shared memory by itself:
    // imported shared memory (max 4 GiB, the wasm32 limit) and the TLS exports
    // wasm-bindgen's thread start needs.
    rustflags: [`-C panic=unwind -C llvm-args=-wasm-use-legacy-eh=${process.env.MAGNA_WASM_LEGACY_EH === '1'}`,
      '-C target-feature=+atomics,+bulk-memory,+mutable-globals,+exception-handling',
      ...['--shared-memory', '--import-memory', '--max-memory=4294967296',
        '--export=__wasm_init_tls', '--export=__tls_size', '--export=__tls_align', '--export=__tls_base'].map(a => `-C link-arg=${a}`)].join(' '),
    cargo: ['--', '--features', 'threads', '-Z', 'build-std=panic_unwind,std'],
    env: { RUSTC_BOOTSTRAP: '1' },
    opt: [...BASE_FEATURES, '--enable-threads', '--enable-exception-handling'],
  },
};

function wasmOptCommand() {
  if (process.env.WASM_OPT) return [process.env.WASM_OPT];
  const npm = join(webDir, 'node_modules/binaryen/bin/wasm-opt');
  if (existsSync(npm)) return [process.execPath, npm];
  const probe = spawnSync('wasm-opt', ['--version'], { windowsHide: true });
  return probe.status === 0 ? ['wasm-opt'] : undefined;
}

/** Forces the unhashed cdylib to relink when another tree built it last into the shared target. */
function claimFinalCrate(profileDir, pkg) {
  const marker = join(profileDir, `${pkg}.source-tree`);
  const previous = existsSync(marker) ? readFileSync(marker, 'utf8') : '';
  if (previous === rustDir) return () => {};
  const fingerprints = join(profileDir, '.fingerprint');
  if (existsSync(fingerprints)) {
    for (const entry of readdirSync(fingerprints)) if (entry.startsWith(`${pkg}-`)) rmSync(join(fingerprints, entry), { recursive: true, force: true });
  }
  return () => writeFileSync(marker, rustDir);
}

/** Removes the optional function names used by debuggers, copying all other sections verbatim. */
export function stripWasmNames(wasm) {
  const headerSize = 8;
  if (wasm.length < headerSize || wasm.readUInt32LE(0) !== 0x6d736100 || wasm.readUInt32LE(4) !== 1) throw new Error('Invalid WebAssembly header');
  const sections = [wasm.subarray(0, headerSize)];
  let cursor = headerSize;
  const readLength = limit => {
    let value = 0;
    for (let shift = 0; shift < 35 && cursor < limit; shift += 7) {
      const byte = wasm[cursor++];
      value += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80 && value <= 0xffffffff) return value;
    }
    throw new Error('Invalid WebAssembly section length');
  };
  while (cursor < wasm.length) {
    const start = cursor;
    const type = wasm[cursor++];
    const length = readLength(wasm.length);
    const end = cursor + length;
    if (end > wasm.length) throw new Error('Truncated WebAssembly section');
    let name;
    if (type === 0) {
      const nameLength = readLength(end);
      if (cursor + nameLength > end) throw new Error('Truncated WebAssembly section name');
      name = wasm.toString('utf8', cursor, cursor + nameLength);
    }
    if (name !== 'name') sections.push(wasm.subarray(start, end));
    cursor = end;
  }
  return Buffer.concat(sections);
}

export async function buildWasmVariant(name, { crate = 'wasm', dev = false, workshop = false } = {}) {
  const variant = VARIANTS[name];
  const { pkg, out } = CRATES[crate];
  if (workshop && (crate !== 'interiors-wasm' || name !== 'single')) throw Error('Workshop requires the single-thread interiors crate');
  const destination = workshop ? 'pkg/workshop' : out[name];
  const outDir = join(rustDir, destination);
  // Built aside, put in place at the end: a page served from this checkout keeps its engine during the build.
  const built = `target/pkg-next/${pkg}-${name}`;
  const nextDir = join(rustDir, built);
  const profile = dev ? 'wasm-dev' : 'release';
  const targetDir = join(targetRoot(), variant.targetDir);
  const claimed = claimFinalCrate(join(targetDir, 'wasm32-unknown-unknown', profile), pkg);
  rmSync(nextDir, { recursive: true, force: true });
  const started = performance.now();
  await run(executable('wasm-pack'), ['build', `crates/${crate}`, '--target', 'web', '--out-dir', join('../..', built),
    '--profile', profile, '--no-opt', ...(workshop ? ['--', '--features', 'pilot'] : variant.cargo)], {
    CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS ?? '-2',
    ...variant.env,
    CARGO_TARGET_DIR: targetDir,
    CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS: variant.rustflags,
  });
  claimed();
  const wasm = join(nextDir, `${pkg.replaceAll('-', '_')}_bg.wasm`);
  const before = statSync(wasm).size;
  const opt = process.env.MAGNA_WASM_OPT === '1' && !dev ? wasmOptCommand() : undefined;
  if (opt) {
    const [command, ...prefix] = opt;
    await run(command, [...prefix, wasm, '-o', wasm, '-O3', ...variant.opt]);
  } else if (process.env.MAGNA_WASM_OPT === '1' && !dev) {
    console.warn('wasm-opt not found (npm i -D binaryen in web/, or WASM_OPT=<path>): module left as built.');
  }
  if (!dev && process.env.MAGNA_WASM_KEEP_NAMES !== '1') writeFileSync(wasm, stripWasmNames(readFileSync(wasm)));
  const after = statSync(wasm).size;
  // Cut from the package this build replaces.
  if (name === 'threads') rmSync(join(rustDir, 'pkg/wasm-threads-preview'), { recursive: true, force: true });
  cpSync(nextDir, outDir, { recursive: true, force: true });
  rmSync(nextDir, { recursive: true, force: true });
  console.log(`${destination} (${profile}): ${(before / 1048576).toFixed(1)} MiB${after !== before ? ` -> ${(after / 1048576).toFixed(1)} MiB` : ''} in ${((performance.now() - started) / 1000).toFixed(0)} s`);
}

/** Both browser variants. A failing threads build leaves the single package usable (auto falls back). */
export async function buildWasmVariants({ threads = true, dev = false } = {}) {
  await buildWasmVariant('single', { dev });
  if (!threads) return;
  try { await buildWasmVariant('threads', { dev }); }
  catch (error) {
    rmSync(join(rustDir, CRATES.wasm.out.threads), { recursive: true, force: true });
    console.warn(`pkg/wasm-threads not built (${error.message}); browsers will use pkg/wasm.`);
  }
}

// node wasmVariants.mjs [single] [threads] [--interiors] [--dev]; --interiors without a name builds the floor plans alone
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dev = args.includes('--dev');
  const names = args.filter(arg => !arg.startsWith('--'));
  const builds = (names.length ? names : ['single', 'threads']).map(name => [name, 'wasm']);
  if (args.includes('--interiors')) builds.splice(names.length ? builds.length : 0, names.length ? 0 : 2, ['single', 'interiors-wasm']);
  (async () => { for (const [name, crate] of builds) await buildWasmVariant(name, { crate, dev }); })()
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
