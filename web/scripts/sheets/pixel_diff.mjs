/**
 * Usage: node web/scripts/sheets/pixel_diff.mjs REFERENCE CANDIDATE OUTPUT [threshold=0]
 *
 * Recursively match PNGs by relative path and compare decoded 8-bit RGBA samples.
 * A pixel exceeds the threshold if any absolute channel delta is greater than it.
 * Writes metrics.json, index.html and heatmaps/. Black pixels are identical.
 * The red-to-yellow heat map emphasizes small differences (square-root scale).
 * Exit 1 for missing, unreadable or differently sized images, or an empty input.
 * Differences within matched images are reported and do not set the exit code.
 * PNG decoding and encoding use the pngjs bundle exported by the locked Playwright dependency.
 */
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const requireFromPlaywright = createRequire(import.meta.resolve('playwright'));
const { PNG } = requireFromPlaywright('playwright-core/lib/utilsBundle');
const channels = ['R', 'G', 'B', 'A'];

async function listPngs(root, directory = '') {
  const names = [];
  for (const entry of await readdir(path.join(root, directory), { withFileTypes: true })) {
    const name = directory ? `${directory}/${entry.name}` : entry.name;
    if (entry.isDirectory()) names.push(...(await listPngs(root, name)));
    if (entry.isFile() && /\.png$/i.test(entry.name)) names.push(name);
  }
  return names;
}

function compare(reference, candidate, threshold) {
  const { width, height } = reference;
  if (width !== candidate.width || height !== candidate.height) throw Error(`Image sizes differ (${width}×${height} vs ${candidate.width}×${candidate.height})`);
  const heatmap = new PNG({ width, height });
  const totals = [0, 0, 0, 0];
  const maxima = [0, 0, 0, 0];
  let aboveThreshold = 0;
  for (let offset = 0; offset < reference.data.length; offset += 4) {
    let pixelMax = 0;
    for (let channel = 0; channel < 4; channel++) {
      const delta = Math.abs(reference.data[offset + channel] - candidate.data[offset + channel]);
      totals[channel] += delta;
      maxima[channel] = Math.max(maxima[channel], delta);
      pixelMax = Math.max(pixelMax, delta);
    }
    if (pixelMax > threshold) aboveThreshold++;
    const heat = Math.round(255 * Math.sqrt(pixelMax / 255));
    heatmap.data[offset] = heat;
    heatmap.data[offset + 1] = Math.max(0, heat * 2 - 255);
    heatmap.data[offset + 2] = 0;
    heatmap.data[offset + 3] = 255;
  }
  const pixels = width * height;
  const channelValues = values => Object.fromEntries(channels.map((channel, i) => [channel, values[i]]));
  return { heatmap, metrics: { width, height, mean: channelValues(totals.map(total => total / pixels)), max: channelValues(maxima), aboveThreshold, percentAboveThreshold: (aboveThreshold / pixels) * 100 } };
}

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const href = (out, file) => {
  const relative = path.relative(out, file);
  if (path.isAbsolute(relative)) return pathToFileURL(file).href;
  return relative.split(path.sep).map(encodeURIComponent).join('/');
};
const image = url => `<a href="${escape(url)}"><img src="${escape(url)}" loading="lazy" alt=""></a>`;

function html(report, out) {
  const rows = report.images.map(record => {
    const name = `<th scope="row">${escape(record.file)}</th>`;
    if (record.error) return `<tr>${name}<td colspan="6">${escape(record.error)}</td></tr>`;
    const stats = `<td>${channels.map(c => record.mean[c].toFixed(4)).join(' / ')}</td><td>${channels.map(c => record.max[c]).join(' / ')}</td><td>${record.percentAboveThreshold.toFixed(4)}%</td>`;
    const previews = [path.join(report.reference, record.file), path.join(report.candidate, record.file), path.join(out, record.heatmap)];
    return `<tr>${name}${stats}${previews.map(file => `<td>${image(href(out, file))}</td>`).join('')}</tr>`;
  });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Pixel comparison</title>
<style>body{margin:24px;font:14px system-ui;color:#eee;background:#1a1c20}table{width:100%;border-collapse:collapse}td,th{padding:8px;border:1px solid #535760;text-align:left}thead{background:#2b2f38}img{display:block;width:100%;min-width:120px}a{color:#acd7ff}</style>
<h1>Pixel comparison</h1><p>${report.images.length} PNG paths. Pixels above ${report.threshold} have at least one larger RGBA delta. <a href="metrics.json">JSON metrics</a></p>
<table><thead><tr><th>Image</th><th>Mean RGBA</th><th>Max RGBA</th><th>Above threshold</th><th>Reference</th><th>Candidate</th><th>Heat map</th></tr></thead><tbody>${rows.join('\n')}</tbody></table></html>\n`;
}

function contains(directory, file) {
  const relative = path.relative(directory, file);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

async function main(args) {
  if (args.length < 3 || args.length > 4 || !/^\d+$/.test(args[3] ?? '0') || Number(args[3] ?? 0) > 255) {
    throw Error('Usage: node web/scripts/sheets/pixel_diff.mjs REFERENCE CANDIDATE OUTPUT [threshold 0–255]');
  }
  const [reference, candidate] = await Promise.all(args.slice(0, 2).map(directory => realpath(directory)));
  const threshold = Number(args[3] ?? 0);
  const [referenceFiles, candidateFiles] = await Promise.all([listPngs(reference), listPngs(candidate)]);
  const outputPath = path.resolve(args[2]);
  if ([reference, candidate].some(dir => contains(dir, outputPath))) throw Error('OUTPUT must be outside the input folders');
  await mkdir(outputPath, { recursive: true });
  const out = await realpath(outputPath);
  if ([reference, candidate].some(dir => contains(dir, out))) throw Error('OUTPUT must be outside the input folders');

  const referenceNames = new Set(referenceFiles);
  const candidateNames = new Set(candidateFiles);
  const report = { reference, candidate, threshold, images: [] };
  for (const file of [...new Set([...referenceNames, ...candidateNames])].sort()) {
    const record = { file };
    report.images.push(record);
    try {
      if (!referenceNames.has(file)) throw Error('Missing from reference');
      if (!candidateNames.has(file)) throw Error('Missing from candidate');
      const inputs = await Promise.all([readFile(path.join(reference, file)), readFile(path.join(candidate, file))]);
      const { heatmap, metrics } = compare(PNG.sync.read(inputs[0]), PNG.sync.read(inputs[1]), threshold);
      const heatmapFile = `heatmaps/${file}`;
      const target = path.join(out, heatmapFile);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, PNG.sync.write(heatmap));
      Object.assign(record, metrics, { heatmap: heatmapFile });
    } catch (error) {
      record.error = error.message;
    }
  }
  await Promise.all([writeFile(path.join(out, 'metrics.json'), JSON.stringify(report, null, 2) + '\n'), writeFile(path.join(out, 'index.html'), html(report, out))]);
  const errors = report.images.filter(record => record.error).length;
  console.log(`${report.images.length - errors} compared, ${errors} errors. ${path.join(out, 'index.html')}`);
  if (errors || report.images.length === 0) process.exitCode = 1;
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
