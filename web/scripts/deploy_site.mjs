/** Publish a committed source snapshot to V1, V2, or a V2 preview folder. */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageNeuralPublication } from './neural_publication.mjs';

// Preview targets publish V2 from any committed HEAD and replace only their own folder.
const targets = {
  v1: { repository: 'https://github.com/dunkean/magna-urbis-v1.git', domain: 'v1.magna-urbis.org', output: 'dist', folder: '' },
  v2: { repository: 'https://github.com/dunkean/magna-urbis.git', domain: 'magna-urbis.org', output: 'dist-v2', folder: '' },
  next: { repository: 'https://github.com/dunkean/magna-urbis.git', domain: 'magna-urbis.org', output: 'dist-v2', folder: 'next' },
  test: { repository: 'https://github.com/dunkean/magna-urbis.git', domain: 'magna-urbis.org', output: 'dist-v2', folder: 'test' },
};
const version = process.argv[2] ?? 'v2';
if (!Object.hasOwn(targets, version)) throw new Error(`Usage: node scripts/deploy_site.mjs ${Object.keys(targets).join('|')}`);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const target = targets[version];
const app = version === 'v1' ? 'v1' : 'v2';
// The Debug grid gallery (gallery/v2) is published separately by web/scripts/sheets/publish_gallery.mjs.
const preserved = new Set(['.git', 'gallery', 'scientific', ...(version === 'v2' ? [] : ['next', 'test'])]);
// A page opened before a publication still loads the lazy scripts and engines of its own build. V2 keeps only those and its styles,
// under a size: GitHub Pages stops publishing a site much over 1.2 GB.
const ASSET_RETENTION_DAYS = version === 'v1' ? 3 : 2;
const RETAINED = version === 'v1' ? /./ : /\.(js|css|wasm)$/;
const RETAINED_BYTES = version === 'v1' ? Infinity : 90e6;
function run(command, args, cwd = root, capture = false) {
  const result = spawnSync(command, args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
    // npm is a .cmd shim on Windows. All npm arguments below are fixed literals.
    shell: process.platform === 'win32' && command === 'npm',
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed (${result.status})`);
  return capture ? result.stdout.trim() : undefined;
}

const revision = run('git', ['rev-parse', 'HEAD'], root, true);
// Vite's HTML proxy cache needs one path spelling. Windows TEMP can use an
// 8.3 alias while Vite resolves imports to the long user-directory path.
const temporaryRoot = realpathSync.native(tmpdir());
const temporary = mkdtempSync(join(temporaryRoot, 'magna-urbis-publish-'));
// One persistent worktree per site, beside the checkout: it is reset to the published commit
// each time, but keeps node_modules, the Rust target and the built WASM packages between runs,
// so a publication rebuilds only what the commit changed. `--fresh` rebuilds everything.
// The previews share the V2 worktree and reuse its Rust target and packages.
const source = resolve(root, '..', '_worktrees', `publish-${app}`),
  clone = join(temporary, 'site'),
  site = join(clone, target.folder);
const state = join(source, '.publish-state');
const fresh = process.argv.includes('--fresh');
/** Inputs of a step, as git object ids of the commit: equal ids mean byte-identical inputs. */
const inputs = paths => paths.map(path => `${path} ${run('git', ['rev-parse', `${revision}:${path}`], root, true)}`).join('\n');
const stamp = name => (existsSync(join(state, name)) ? readFileSync(join(state, name), 'utf8') : '');
const remember = (name, value) => {
  mkdirSync(state, { recursive: true });
  writeFileSync(join(state, name), value);
};
try {
  if (fresh && existsSync(source)) run('git', ['worktree', 'remove', '--force', source]);
  if (!existsSync(source)) run('git', ['worktree', 'add', '--detach', source, revision]);
  else {
    run('git', ['checkout', '--detach', '--force', revision], source);
    // Drop everything the commit does not hold, except the reusable build state.
    run('git', ['clean', '-fdx', '-e', 'node_modules', '-e', 'rust/target', '-e', 'rust/pkg', '-e', '.publish-state'], source);
  }
  const web = join(source, 'web');
  const lock = inputs(['web/package-lock.json']);
  if (stamp('npm') !== lock || !existsSync(join(web, 'node_modules'))) {
    run('npm', ['ci'], web);
    remember('npm', lock);
  } else console.log('npm ci skipped: package-lock.json unchanged since the last publication.');
  // Both current interfaces import the Rust/WASM bridge. Its packages depend only on the Rust
  // sources and the preparation scripts: unchanged inputs give the same packages, kept from the
  // last publication. Otherwise cargo rebuilds incrementally in the persistent target.
  const wasm = inputs(['rust', 'web/scripts', 'web/package-lock.json']);
  const packages = ['wasm', 'wasm-threads', 'interiors'].every(name => existsSync(join(source, 'rust/pkg', name)));
  if (stamp('wasm') !== wasm || !packages) {
    remember('wasm', '');
    run('npm', ['run', 'prepare:v2'], web);
    remember('wasm', wasm);
  } else console.log('prepare:v2 skipped: Rust sources and preparation scripts unchanged since the last publication.');
  if (app === 'v2') {
    // The detached worktree has no sibling infinite_map or generated neural package.
    // Accept only the prepared main-checkout runtime and verified profile; never rebuild it here.
    // Staged afresh each time: the persistent worktree must not carry an older model set.
    rmSync(join(source, 'rust/pkg/neural-web'), { recursive: true, force: true });
    await stageNeuralPublication(join(root, 'rust/pkg/neural-web'), join(source, 'rust/pkg/neural-web'));
    run('npm', ['run', 'build:v2'], web);
    run('npm', ['run', 'test:v2:static'], web);
    run(process.execPath, ['scripts/v2_boot_check.mjs', target.output], web);
    run(process.execPath, ['scripts/v2_embed_check.mjs', '--software'], web);
    // prepare:v2 builds both core packages; the site must ship the threads one (cross-origin
    // isolated browsers) beside the single-thread fallback.
    const coreWasm = readdirSync(join(web, target.output, 'assets')).filter(name => /^magna_urbis_wasm_bg-.+\.wasm$/.test(name));
    if (coreWasm.length < 2) throw new Error(`Expected the single and threads core WASM assets, found: ${coreWasm.join(', ') || 'none'}`);
  } else run('npm', ['run', 'build'], web);
  const artifact = join(web, target.output);
  if (!existsSync(join(artifact, 'index.html'))) throw new Error('Missing index.html in build output');

  run('git', ['clone', '--depth', '1', '--branch', 'gh-pages', target.repository, clone]);
  mkdirSync(site, { recursive: true });
  // A page opened before this publication still lazily loads chunks of its own build: hashed
  // assets that leave the build stay published for ASSET_RETENTION_DAYS, counted from the first
  // publication without them (assets-retained.json on gh-pages records that date per file).
  const retentionFile = join(site, 'assets-retained.json'),
    retainedDir = join(temporary, 'retained');
  const retained = {};
  if (ASSET_RETENTION_DAYS) {
    const leftSince = existsSync(retentionFile) ? JSON.parse(readFileSync(retentionFile, 'utf8')) : {};
    const builtAssets = new Set(readdirSync(join(artifact, 'assets')));
    const now = Date.now();
    mkdirSync(retainedDir, { recursive: true });
    const left = (existsSync(join(site, 'assets')) ? readdirSync(join(site, 'assets')) : [])
      .filter(name => !builtAssets.has(name) && RETAINED.test(name))
      .map(name => ({ name, since: Number.isFinite(leftSince[name]) ? leftSince[name] : now, bytes: statSync(join(site, 'assets', name)).size }))
      .filter(({ since }) => now - since < ASSET_RETENTION_DAYS * 86400000)
      // The last build left first, its pages are the ones still open; then the small files, so that a few large ones that
      // do not fit cost no other script.
      .sort((a, b) => b.since - a.since || a.bytes - b.bytes);
    let kept = 0;
    for (const { name, since, bytes } of left) {
      if (kept + bytes > RETAINED_BYTES) continue;
      kept += bytes;
      retained[name] = since;
      renameSync(join(site, 'assets', name), join(retainedDir, name));
    }
  }
  // The root V2 publication keeps its scientific documentation alongside the current site.
  for (const entry of readdirSync(site)) {
    if (preserved.has(entry)) continue;
    const path = resolve(site, entry);
    if (dirname(path) !== resolve(site)) throw new Error('Unexpected publication path');
    rmSync(path, { recursive: true, force: true });
  }
  cpSync(artifact, site, { recursive: true });
  if (ASSET_RETENTION_DAYS) {
    cpSync(retainedDir, join(site, 'assets'), { recursive: true });
    writeFileSync(retentionFile, `${JSON.stringify(retained, null, 1)}\n`);
  }
  for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    if (existsSync(join(source, name))) cpSync(join(source, name), join(site, name));
  }
  if (!target.folder) {
    writeFileSync(join(clone, 'CNAME'), `${target.domain}\n`);
    writeFileSync(join(clone, '.nojekyll'), '');
  }
  writeFileSync(join(site, 'version.json'), `${JSON.stringify({ version, revision })}\n`);
  if (version === 'v2') {
    mkdirSync(join(site, 'v2'), { recursive: true });
    writeFileSync(join(site, 'v2/index.html'), '<!doctype html><meta charset="utf-8"><title>Magna Urbis V2</title><meta http-equiv="refresh" content="0;url=/"><script>location.replace("/"+location.search+location.hash)</script><a href="/">Magna Urbis V2</a>\n');
  }
  // GitHub loads push workflows from the branch receiving the push. Keep this
  // workflow at the distribution root for V2 and both preview publications.
  const cloudflareWorkflow = '.github/workflows/cloudflare-web.yml';
  if (app === 'v2') {
    mkdirSync(join(clone, '.github/workflows'), { recursive: true });
    cpSync(join(source, cloudflareWorkflow), join(clone, cloudflareWorkflow));
  }
  run('git', ['add', '-A'], clone);
  const changes = run('git', ['diff', '--cached', '--name-only', '-z'], clone, true).split('\0').filter(Boolean);
  if (target.folder && changes.some(path => !path.startsWith(`${target.folder}/`) && path !== cloudflareWorkflow)) throw new Error(`Preview publication would change files outside ${target.folder}/`);
  if (changes.length) {
    run('git', ['commit', '-m', `Publish Magna Urbis ${version.toUpperCase()} (${revision.slice(0, 8)})`], clone);
    // A concurrent publication fails safely: no force push.
    run('git', ['push', 'origin', 'gh-pages'], clone);
  }
  console.log(`Published ${version.toUpperCase()}: https://${target.domain}/${target.folder ? `${target.folder}/` : ''} (${revision})`);
} finally {
  if (dirname(resolve(temporary)) !== temporaryRoot) throw new Error('Unexpected temporary directory');
  rmSync(temporary, { recursive: true, force: true });
}
