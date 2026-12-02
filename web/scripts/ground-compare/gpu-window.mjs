import { execFileSync, spawn } from 'node:child_process';
import { appendFile, mkdir, readFile, rmdir, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { web } from './inputs.mjs';

const lock = join(tmpdir(), 'magna-glsl-check.lock');
const powerShell = ['-NoProfile', '-File', fileURLToPath(new URL('./guard.ps1', import.meta.url))];
const ps = args => execFileSync('powershell.exe', [...powerShell, ...args], { encoding: 'utf8', windowsHide: true }).trim();

export function pinChromeHost() {
  ps(['-NodePid', String(process.pid)]);
  const luid = execFileSync('powershell.exe', ['-NoProfile', '-File', join(web, 'scripts', 'find-4090.ps1')], { encoding: 'utf8', windowsHide: true }).trim();
  if (!/^-?\d+,\d+$/.test(luid)) throw Error('No RTX 4090 LUID');
  return luid;
}

export const chromePids = profile => ps(['-Profile', profile]).split(',').map(Number);

function stamp() {
  const date = new Date();
  return new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', ' ');
}
export function gpuWindow({ register, port, purpose, interrupted, checkInterrupted, onLeaseLost, headed = false }) {
  const logWindow = (state, run, note) => appendFile(register, `${stamp()} — ${state} GPU ${purpose} ${run}${port ? `, :${port}` : ''}, RTX 4090 0x2684, cores 9–23, ${note}.\r\n`);

  async function acquireGpu() {
    let nextPeerCheck = 0;
    for (;;) {
      checkInterrupted();
      try {
        await mkdir(lock);
        return await stat(lock, { bigint: true });
      } catch (error) {
        if (error.code === 'ENOENT') continue;
        if (error.code !== 'EEXIST') throw error;
        try {
          const now = Date.now();
          if (now >= nextPeerCheck && now - (await stat(lock)).mtimeMs > 120000) {
            nextPeerCheck = now + 3000;
            // A legacy GLSL check may hold the directory longer than its original lease.
            if (ps(['-GpuPeers']) === 'IDLE' && now - (await stat(lock)).mtimeMs > 120000) await rmdir(lock);
          }
        } catch (race) {
          if (!['ENOENT', 'ENOTEMPTY', 'EPERM', 'EBUSY'].includes(race.code)) throw race;
        }
        await sleep(250);
      }
    }
  }

  async function ownsGpu(lease) {
    try {
      return (await stat(lock, { bigint: true })).ino === lease.ino;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  }

  async function cargoGuard() {
    const child = spawn('powershell.exe', powerShell, { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
    let release;
    const closed = new Promise(resolve => {
      release = resolve;
      child.once('close', resolve);
    });
    const idle = new Promise((resolve, reject) => {
      let response = '';
      child.stdout.on('data', chunk => {
        response += chunk;
        if (response.includes('IDLE')) resolve();
      });
      child.once('error', error => {
        release();
        reject(error);
      });
      child.once('close', code => reject(Error('Build mutex helper exited ' + code)));
    });
    child.stdin.on('error', () => {});
    const interrupt = setInterval(() => {
      if (interrupted()) child.kill();
    }, 500);
    try {
      await idle;
    } finally {
      clearInterval(interrupt);
    }
    return async () => {
      child.stdin.end('\n');
      await closed;
    };
  }

  // A registered build or GPU window can predate its first process and include tools that do not take these locks.
  async function pendingWindow() {
    const lines = (await readFile(register, 'utf8')).split(/\r?\n/);
    const builds = [],
      gpu = new Map();
    let activeWebBuild;
    for (const line of lines) {
      const event = line.match(/^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\s+— (IN PROGRESS|RELEASED) (.+)/);
      if (!event) continue;
      const [, date, state, description] = event;
      const age = Math.abs(Date.now() - new Date(date.replace(' ', 'T')).getTime());
      // Headed timing also needs the CPU cores to itself. Web-only qualification does not take Cargo's mutex.
      if (headed) activeWebBuild = state === 'IN PROGRESS' && age < 30 * 60_000 && /\b(?:vite|tsc|vitest)\b/i.test(description) ? line : undefined;
      const gpuKey = description
        .replace(/[^\w\s-]/g, '')
        .toLowerCase()
        .split(/\s+/)
        .slice(0, 3)
        .join(' ');
      if (state === 'RELEASED') {
        for (let i = builds.length - 1; i >= 0; i--) {
          if (description.toLowerCase().startsWith(builds[i].key)) builds.splice(i, 1);
        }
        if (/^(?:RTX 4090|GPU|machine) free\b|\bno process left\b/i.test(description)) gpu.clear();
        else gpu.delete(gpuKey);
      } else {
        if (age < 3 * 3600000 && /GPU|RTX 4090|WebView2|Chrome/i.test(description)) gpu.set(gpuKey, line);
        if (age < 2 * 3600000 && !/\b(?:no cargo|aucun cargo)\b/i.test(description) && /(?:cargo-sync|supervisor WASM|build.{0,30}WASM|WASM.{0,30}build|compilation.{0,30}WASM)/i.test(description)) {
          const key = description
            .split(/[(,:]|\b(?:wasm|cargo-sync|one cargo|cargo|compilation|build)\b/i)[0]
            .replace(/[\s:,—(]+$/, '')
            .toLowerCase();
          if (key) builds.push({ key, line });
        }
      }
    }
    return activeWebBuild ?? builds[0]?.line ?? [...gpu.values()].at(-1);
  }

  async function withWindow(run, task) {
    let lastPending, lastPeer;
    for (;;) {
      checkInterrupted();
      const pending = await pendingWindow();
      if (pending) {
        if (lastPending !== pending) console.log('Waiting on build register', pending);
        lastPending = pending;
        await sleep(2000);
        continue;
      }
      const lease = await acquireGpu();
      const heartbeat = setInterval(async () => {
        const now = new Date();
        try {
          if (await ownsGpu(lease)) await utimes(lock, now, now);
          else if (onLeaseLost) {
            console.error('Shared GPU lease changed during Chrome; ending this session');
            await onLeaseLost();
          }
        } catch (error) {
          console.error('GPU lock heartbeat', error);
        }
      }, 10000);
      let unguard,
        registered = false,
        result;
      try {
        const peer = ps(['-GpuPeers']);
        if (peer !== 'IDLE') {
          if (peer !== lastPeer) console.log('Waiting for earlier benchmark Chrome PID', peer);
          lastPeer = peer;
          await sleep(2000);
          continue;
        }
        unguard = await cargoGuard();
        checkInterrupted();
        if ((await pendingWindow()) || !(await ownsGpu(lease))) continue;
        await logWindow('IN PROGRESS', run, `one ${headed ? 'headed' : 'headless'} Chrome page; hold new builds until RELEASED`);
        registered = true;
        result = await task();
        return result;
      } finally {
        try {
          if (registered) await logWindow('RELEASED', run, result?.status ?? 'session ended');
        } finally {
          try {
            await unguard?.();
          } finally {
            clearInterval(heartbeat);
            if (await ownsGpu(lease)) {
              try {
                await rmdir(lock);
              } catch (error) {
                if (error.code !== 'ENOENT') throw error;
              }
            }
          }
        }
        // The other users of this lock poll every 250 ms.
        if (registered) await sleep(350);
      }
    }
  }

  return withWindow;
}
