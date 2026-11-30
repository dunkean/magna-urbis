import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rustDir = fileURLToPath(new URL('..', import.meta.url));
const cargoBin = join(homedir(), '.cargo', 'bin');
const env = {
  ...process.env,
  PATH: cargoBin + delimiter + (process.env.PATH ?? ''),
  CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR ?? join(rustDir, 'out/target-houses'),
};
const windows = process.platform === 'win32';
const executable = name => {
  const local = join(cargoBin, name + (windows ? '.exe' : ''));
  return existsSync(local) ? local : name;
};
function run(command, args, cwd = rustDir) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: 'inherit', windowsHide: true });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolveRun() : reject(new Error(`${command} exited with ${code}`)));
  });
}
const wasm = release => run(executable('wasm-pack'), ['build', 'crates/houses-wasm', '--target', 'web', '--out-dir', '../../pkg/houses', release ? '--release' : '--dev', '--no-opt']);

async function main() {
  const action = process.argv[2] ?? 'wasm';
  if (action === 'wasm') return wasm(false);
  if (action === 'build') return wasm(true);
  if (action === 'check') {
    const packages = ['-p', 'magna-urbis-houses', '-p', 'magna-urbis-houses-wasm', '-p', 'magna-urbis-random'];
    await run(executable('cargo'), ['fmt', ...packages, '--', '--check']);
    await run(executable('cargo'), ['clippy', ...packages, '--all-targets', '--', '-D', 'warnings']);
    await run(executable('cargo'), ['check', ...packages, '--target', 'wasm32-unknown-unknown']);
    await run(executable('cargo'), ['test', '-p', 'magna-urbis-houses', '-p', 'magna-urbis-random']);
    // The native fixture checker is supplied beside the engine.
    const contractCheck = join(rustDir, 'scripts/check-house-contract.mjs');
    if (!existsSync(contractCheck)) throw new Error('Vérification du contrat maisons manquante : rust/scripts/check-house-contract.mjs');
    await run(process.execPath, [contractCheck]);
    return;
  }
  throw new Error('Usage: houses.mjs wasm|build|check');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
