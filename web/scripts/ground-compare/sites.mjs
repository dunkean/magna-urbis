import { readFile } from 'node:fs/promises';
import { SourceMap } from 'node:module';
import { basename, join } from 'node:path';

const cache = new Map();
async function bundle(dist, asset) {
  const file = join(dist, 'assets', asset);
  if (!cache.has(file))
    cache.set(
      file,
      (async () => {
        try {
          const code = (await readFile(file, 'utf8')).split('\n');
          const map = await readFile(file + '.map', 'utf8').then(
            json => new SourceMap(JSON.parse(json)),
            () => null,
          );
          return { code, map };
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          return {};
        }
      })(),
    );
  return cache.get(file);
}

const groundSource = /\/(?:render\/(?:ground\/|live\/groundLayer\.|world\/(?:terrainMesh|drapedGround)\.)|ui\/(?:glVariants|terrainGl)\.)/i;
const groundCall = /"ground-webgl"|Live ground program:|World terrain program:|Ground (?:bake|tile).*?(?:program|link|shader)|(?:gpuGround|groundBake|ground-bake)/i;
const otherDirect = /Vector link:|cityGl link:|Text layer|Live (?:text|quad|stamp)|World (?:drape|volume) program:/i;

export async function classifyPrograms(report, dist) {
  for (const program of report.programs) {
    if (program.owner) continue;
    const stack = program.site.length ? program.site : program.linkSite;
    program.owner = 'other';
    for (const [index, frame] of stack.entries()) {
      if (groundSource.test(frame)) {
        program.owner = 'ground';
        program.ownerSite = frame;
        break;
      }
      const match = frame.match(/\/assets\/([^:\s)]+):(\d+):(\d+)/);
      if (!match) continue;
      const file = basename(match[1]),
        line = Number(match[2]) - 1,
        col = Number(match[3]) - 1;
      const { code, map } = await bundle(dist, file);
      const mapped = map?.findEntry(line, col)?.originalSource;
      if (mapped && groundSource.test(mapped)) {
        program.owner = 'ground';
        program.ownerSite = mapped;
        break;
      }
      if (!code?.[line] || mapped) continue;
      const source = code[line];
      // The supplied bundles have no maps. Recognize distinctive code at the creation or
      // immediate caller site. Keep the resolved snippet for checking ownership in the raw run.
      const excerpt = index === 0 ? source.slice(col, col + 460) : source.slice(Math.max(0, col - 100), col + 75);
      if (index === 0) program.siteExcerpt = excerpt.slice(0, 460);
      if (otherDirect.test(excerpt) && index === 0) break;
      if (groundCall.test(excerpt)) {
        program.owner = 'ground';
        program.ownerSite = excerpt;
        break;
      }
    }
  }
}
