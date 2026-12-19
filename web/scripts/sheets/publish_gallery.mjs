/**
 * Publish a completed Debug grid capture to the public gallery, https://magna-urbis.org/gallery/v2/.
 *
 *   node web/scripts/sheets/publish_gallery.mjs [--grid <dir>] [--folder v7-YYYYMMDD] [--capture-date YYYY-MM-DD] [--dry-run]
 *
 * Builds the gallery with gallery.py into a temporary folder (images in img/<folder>/<culture>/<view>.jpg),
 * clones gh-pages sparsely (only gallery/, no other blobs), replaces gallery/v2 with it, commits as dunkean and
 * pushes with the token in D:/workspace/dunk_token. Only gallery/v2 changes; the V2 site deploy
 * (deploy_site.mjs) keeps gallery/. A concurrent gh-pages push makes the push fail (no force): run it again.
 * --dry-run stops after the local commit and prints its summary. --preview (partial capture, for testing)
 * implies --dry-run: a preview never goes public.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const today = new Date().toISOString().slice(0, 10);
const grid = resolve(option('--grid', join(root, 'web/out/debug-grid')));
const folder = option('--folder', `v7-${today.replaceAll('-', '')}`);
const captureDate = option('--capture-date', today);
const preview = args.includes('--preview');
const dryRun = preview || args.includes('--dry-run');
const REPOSITORY = 'github.com/dunkean/magna-urbis.git';
const TOKEN_FILE = 'D:/workspace/dunk_token';
if (!/^[\w.-]+$/.test(folder)) throw new Error(`Invalid image folder: ${folder}`);
if (!existsSync(join(grid, 'debug-grid-plan.json'))) throw new Error(`No debug-grid-plan.json in ${grid}`);

const secrets = [];
function run(command, commandArgs, cwd = root) {
  const result = spawnSync(command, commandArgs, { cwd, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const hide = text => secrets.reduce((out, secret) => out.replaceAll(secret, '***'), text || '');
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${hide(commandArgs.join(' '))} failed (${result.status}): ${hide(result.stderr).trim()}`);
  return result.stdout.trim();
}

const temporaryRoot = realpathSync.native(tmpdir());
const temporary = mkdtempSync(join(temporaryRoot, 'magna-urbis-gallery-'));
try {
  const built = join(temporary, 'gallery');
  console.log(run('python', [join(root, 'web/scripts/gallery.py'), '--grid', grid, '--out', built, '--image-folder', folder, '--capture-date', captureDate, ...(preview ? ['--preview'] : [])]));
  run('python', [join(root, 'web/scripts/gallery_doc_links.py'), join(built, 'index.html')]);

  const clone = join(temporary, 'site');
  run('git', ['clone', '--depth', '1', '--branch', 'gh-pages', '--filter=blob:none', '--sparse', `https://${REPOSITORY}`, clone]);
  run('git', ['sparse-checkout', 'set', 'gallery'], clone);
  // The whole gallery/v2 is replaced: older image folders leave with the previous page.
  rmSync(join(clone, 'gallery/v2'), { recursive: true, force: true });
  cpSync(built, join(clone, 'gallery/v2'), { recursive: true });
  run('git', ['add', '-A', 'gallery'], clone);
  const changes = run('git', ['diff', '--cached', '--name-only', '-z'], clone).split('\0').filter(Boolean);
  const outside = changes.filter(path => !path.startsWith('gallery/v2/'));
  if (outside.length) throw new Error(`Gallery publication would change files outside gallery/v2/: ${outside.slice(0, 5).join(', ')}`);
  if (!changes.length) {
    console.log('Gallery unchanged: nothing to publish.');
  } else {
    run('git', ['-c', 'user.name=dunkean', '-c', 'user.email=dunkean@gmail.com', 'commit', '-q', '-m', `Publish Debug grid gallery (${folder})`], clone);
    console.log(run('git', ['show', '--stat', '--format=%h %s', 'HEAD'], clone).split('\n').slice(0, 3).join('\n'), `\n${changes.length} files changed under gallery/v2/`);
    if (dryRun) console.log('Dry run: not pushed.');
    else {
      const token = readFileSync(TOKEN_FILE, 'utf8').trim();
      secrets.push(token);
      run('git', ['-c', 'credential.helper=', 'push', `https://x-access-token:${token}@${REPOSITORY}`, 'HEAD:gh-pages'], clone);
      console.log(`Published https://magna-urbis.org/gallery/v2/ (images in img/${folder}/). Cloudflare redeploys from gh-pages in a few minutes.`);
    }
  }
} finally {
  if (dirname(resolve(temporary)) !== temporaryRoot) throw new Error('Unexpected temporary directory');
  rmSync(temporary, { recursive: true, force: true });
}
