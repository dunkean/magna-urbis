/**
 * The illustration service, in the page: the same jobs, history, battlemap grid, neighbours and global map as the Python
 * one (illustration/service.py, battlemap.py, outpaint.py, mosaic.py) for GPT Image, which needs nothing but a key.
 * Finished illustrations are kept in this browser (IndexedDB). The Python service remains for the local models and Gemini.
 */
import { gridFade, gridLineWidth } from './battle.mjs';
import { paintWithCodex } from './codex.mjs';
import { battlemapAvailability, groundFrame } from './framing.mjs';
import { openAiDimensions, paintWithOpenAi } from './openai.mjs';
import { clean, compilePrompt } from './prompt.mjs';
import { msg, t } from './text.mjs';

/** Address of this service beside the http:// ones. */
export const PAGE = 'page:';
const OVERLAP = .2, HISTORY = 60, FAMILY = 128, CANVAS_SIDE = 16384;
const DIRECTIONS = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] };
const OUTPAINT = 'This is an OUTPAINTING continuation of an existing tabletop battlemap, not a new independent illustration. '
  + 'Image 1 contains already finished artwork in the protected opaque mask area and a procedural layout in the transparent editable area. '
  + 'Image 2 is the procedural layout for the entire same rectangle. Continue the finished artwork across the editable area, following image 2 for roads, buildings, water and terrain positions. '
  + 'Keep exactly the same top-down camera, metres-per-pixel scale, materials, palette, lighting and architectural style. The actual finished reference artwork takes priority over generic style descriptions. '
  + 'Connect paths, walls, roofs, waterways and shadows naturally at the boundary. Do not invent land outside the supplied world layout. '
  + 'Do not paint any square or hexagonal grid; the application draws a single aligned grid after assembling the artwork. ';
/** The same for Codex, whose image tool takes no mask. */
const OUTPAINT_CODEX = 'This is a CONTINUATION of an existing tabletop battlemap, not a new independent picture. '
  + 'Image 1 holds, along one or more sides, already finished artwork; the rest of it, beyond a straight edge, is a plain procedural layout still to be painted. '
  + 'Image 2 is the procedural layout of the entire same rectangle. Paint the unfinished part in exactly the manner of the finished part, following image 2 for roads, buildings, water and terrain positions, and leave the finished part as it is. '
  + 'Keep exactly the same top-down camera, metres-per-pixel scale, materials, palette, lighting and architectural style. The finished artwork takes priority over the style words below. '
  + 'Connect paths, walls, houses, waterways and shadows naturally across the edge, which must not be seen. A house cut by the edge goes on with the same walls, floors and furniture. Do not invent land outside the supplied layout. '
  + 'Do not paint any grid. ';
/** The coloured key follows the images it explains: second beside a picture, third beside a neighbour and its layout. */
const keyImage = (layer, continuation) => layer ? (continuation ? 3 : 2) : undefined;
const REFERENCES = ' Reference image 1 is the source image to reproduce in the requested new style. '
  + 'Use its visible details, composition and layout as the primary reference, respecting the fidelity instructions above. '
  + 'Additional images are structural guides, not output styles.';

// ---- geometry, without a canvas
export function bounds(context) {
  const { cx, cy } = context.camera ?? {}, { width, height } = context.extentMetres ?? {};
  if (context.standingDegrees) throw Error(t('Une battlemap aux maisons debout ne se prolonge pas.'));
  if (context.projection !== 'orthographic' || ![cx, cy, width, height].every(Number.isFinite) || Math.min(width, height) <= 0) throw Error(t('L’extension continue nécessite une battlemap 2D avec une échelle mesurée.'));
  return [cx - width / 2, cy - height / 2, cx + width / 2, cy + height / 2];
}
export const dimensions = (width, height, pixels) => {
  const scale = Math.sqrt(pixels / (width * height)), fit = side => Math.max(16, Math.round(side * scale / 16) * 16);
  return [fit(width), fit(height)];
};
const family = job => job.continuation?.rootId ?? job.id;
const sameBounds = (a, b, tolerance = 1e-5) => a.every((value, i) => Math.abs(value - b[i]) < tolerance);

/** The grid lines as [x0, y0, x1, y1] in pixels. From above, the first square stands in the upper left corner, as in the files
 * of the virtual tabletops; in 3D the squares follow the camera's ground axes. */
export function gridLines(context, { grid = 'square', cellMetres = 1.5 }, width, height) {
  if (grid === 'none') return [];
  const frame = groundFrame(context), cell = Number(cellMetres), lines = [];
  if (!frame) throw Error(t('Échelle de grille indisponible.'));
  const project = (across, along) => {
    if (!frame.perspective) return [(.5 + across / frame.width) * width, (.5 + along / frame.height) * height];
    const depth = frame.distance - along * frame.cos;
    return [(.5 + across / (2 * depth * frame.tan * frame.aspect)) * width, (.5 + along * frame.sin / (2 * depth * frame.tan)) * height];
  };
  const [ox, oy] = frame.perspective ? [0, 0] : [frame.width / 2, frame.height / 2];
  if (grid === 'hex') {
    // Flat-top hexagons; the cell size is the distance between opposite faces. Three of six edges suffice over the lattice.
    const radius = cell / Math.sqrt(3), q0 = Math.floor((frame.minAcross + ox) / (1.5 * radius)) - 2, q1 = Math.ceil((frame.maxAcross + ox) / (1.5 * radius)) + 2;
    const r0 = Math.floor((frame.minAlong + oy) / cell) - 2, r1 = Math.ceil((frame.maxAlong + oy) / cell) + 2;
    if (Math.max(q1 - q0, r1 - r0) > 610) throw Error(t('Grille trop dense.'));
    for (let q = q0; q <= q1; q++) for (let r = r0; r <= r1; r++) {
      const x = q * radius * 1.5 - ox, y = (r + Math.abs(q % 2) * .5) * cell - oy;
      const corners = [[x + radius, y], [x + radius / 2, y + cell / 2], [x - radius / 2, y + cell / 2], [x - radius, y]].map(point => project(...point));
      for (let i = 0; i < 3; i++) lines.push([...corners[i], ...corners[i + 1]]);
    }
    return lines;
  }
  for (const [low, high, origin, ends] of [[frame.minAcross, frame.maxAcross, ox, v => [project(v, frame.minAlong), project(v, frame.maxAlong)]], [frame.minAlong, frame.maxAlong, oy, v => [project(frame.minAcross, v), project(frame.maxAcross, v)]]]) {
    const start = Math.ceil((low + origin) / cell), end = Math.floor((high + origin) / cell);
    if (end - start > 514) throw Error(t('Grille trop dense.'));
    for (let i = start; i <= end; i++) lines.push(ends(i * cell - origin).flat());
  }
  return lines;
}

/** Lays the grid over a picture of `width` by `height` pixels, a hair of the opposite tone along each line. */
export function layGrid(target, context, { grid, cellMetres, gridColour, gridStrength }, width, height) {
  const lines = gridLines(context, { grid, cellMetres }, width, height), frame = groundFrame(context);
  if (!lines.length) return;
  const cell = cellMetres * width / frame.width, thick = gridLineWidth(cell), strength = gridStrength * gridFade(cell), [r, g, b] = [1, 3, 5].map(at => parseInt(gridColour.slice(at, at + 2), 16)), tone = .3 * r + .59 * g + .11 * b < 128 ? 255 : 0;
  target.save(); target.beginPath();
  for (const [x0, y0, x1, y1] of lines) { target.moveTo(x0, y0); target.lineTo(x1, y1); }
  target.globalAlpha = .25 * strength; target.strokeStyle = `rgb(${tone},${tone},${tone})`; target.lineWidth = thick + 2; target.stroke();
  target.globalAlpha = strength; target.strokeStyle = gridColour; target.lineWidth = thick; target.stroke();
  target.restore();
}
/** The picture with that grid, as a PNG; the picture itself without one. */
export async function griddedPicture(blob, context, choices) {
  if (choices.grid === 'none') return blob;
  const image = await createImageBitmap(blob), { element, context: target } = canvas(image.width, image.height, image);
  image.close(); layGrid(target, context, choices, element.width, element.height);
  return png(element);
}

/** Where the part of `other` lying inside `target` is read and drawn, in pixels. */
export function overlap(target, other, [width, height], [sourceWidth, sourceHeight]) {
  const box = [Math.max(target[0], other[0]), Math.max(target[1], other[1]), Math.min(target[2], other[2]), Math.min(target[3], other[3])];
  if (box[2] <= box[0] || box[3] <= box[1]) return undefined;
  const px = v => Math.round((v - target[0]) / (target[2] - target[0]) * width), py = v => Math.round((v - target[1]) / (target[3] - target[1]) * height);
  const sx = v => (v - other[0]) / (other[2] - other[0]) * sourceWidth, sy = v => (v - other[1]) / (other[3] - other[1]) * sourceHeight;
  const x = px(box[0]), y = py(box[1]), w = px(box[2]) - x, h = py(box[3]) - y;
  return w > 0 && h > 0 ? { from: [sx(box[0]), sy(box[1]), sx(box[2]) - sx(box[0]), sy(box[3]) - sy(box[1])], to: [x, y, w, h] } : undefined;
}

/** Places of the tiles of one battlemap on the pixels of its global map. */
export function mosaicLayout(jobs) {
  const first = jobs[0], origin = bounds(first.context), sx = first.outputSize[0] / (origin[2] - origin[0]), sy = first.outputSize[1] / (origin[3] - origin[1]);
  const tiles = jobs.map(job => {
    const box = bounds(job.context), [width, height] = job.outputSize, x = (box[0] - origin[0]) * sx, y = (box[1] - origin[1]) * sy;
    if (job.status !== 'succeeded' || job.settings.output !== 'battlemap' || family(job) !== family(first)) throw Error(t('L’export global assemble uniquement les tuiles terminées d’une même battlemap.'));
    if (Math.abs(width / (box[2] - box[0]) / sx - 1) > 1e-6 || Math.abs(height / (box[3] - box[1]) / sy - 1) > 1e-6) throw Error(t('Les tuiles doivent conserver la même résolution par mètre.'));
    if (Math.abs(x - Math.round(x)) > .01 || Math.abs(y - Math.round(y)) > .01) throw Error(t('Les tuiles ne sont pas alignées sur les mêmes pixels.'));
    return { job, x: Math.round(x), y: Math.round(y), width, height };
  });
  const left = Math.min(...tiles.map(t => t.x)), top = Math.min(...tiles.map(t => t.y));
  for (const tile of tiles) { tile.x -= left; tile.y -= top; }
  return { tiles, width: Math.max(...tiles.map(t => t.x + t.width)), height: Math.max(...tiles.map(t => t.y + t.height)) };
}

// ---- pictures
function canvas(width, height, image) {
  const element = document.createElement('canvas'); element.width = width; element.height = height;
  const context = element.getContext('2d'); context.imageSmoothingQuality = 'high';
  if (image) context.drawImage(image, 0, 0, width, height);
  return { element, context };
}
const png = element => new Promise((resolve, reject) => element.toBlob(blob => blob ? resolve(blob) : reject(Error(t('Image trop grande pour ce navigateur.'))), 'image/png'));

// ---- storage
export function indexedStorage() {
  let opened;
  const database = () => (opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('magna-illustrations', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  }));
  const run = async (mode, work) => {
    const transaction = (await database()).transaction('files', mode);
    return new Promise((resolve, reject) => {
      const request = work(transaction.objectStore('files'));
      transaction.oncomplete = () => resolve(request?.result); transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  };
  return {
    get: key => run('readonly', store => store.get(key)),
    set: entries => run('readwrite', store => { for (const [key, value] of entries) store.put(value, key); }),
    all: prefix => run('readonly', store => store.getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`))),
  };
}

export function createPageService({ storage = indexedStorage(), send } = {}) {
  /** Jobs of this page, running or not. The finished ones are also stored. */
  const jobs = new Map(), aborts = new Map(), files = new Map();
  const get = async id => {
    const job = jobs.get(id) ?? await storage.get(`job/${id}`);
    if (!job) throw Error(t('Illustration inconnue.'));
    if (job.status !== 'generating') return structuredClone(job);
    return { ...structuredClone(job), message: t(job.settings.provider === 'codex' ? msg('Codex peint votre image… {seconds} s (deux à cinq minutes)') : msg('GPT Image peint votre image… {seconds} s (souvent une à deux minutes)'), { seconds: Math.round((Date.now() - job.createdAt * 1000) / 1000) }) };
  };
  const stored = async () => (await storage.all('job/')).sort((a, b) => b.createdAt - a.createdAt);
  const file = async (id, name) => files.get(`${name}/${id}`) ?? await storage.get(`${name}/${id}`);

  /** Draws the finished neighbours over `target`, and their place on `mask`. */
  async function pasteKnown(target, context, ids, mask) {
    for (const id of ids) {
      const job = await get(id), blob = await file(id, 'artwork.png') ?? await file(id, 'result.png');
      if (!blob) throw Error(t('La version sans grille de la carte voisine est indisponible.'));
      const image = await createImageBitmap(blob), place = overlap(bounds(context), bounds(job.context), [target.element.width, target.element.height], [image.width, image.height]);
      if (place) {
        target.context.drawImage(image, ...place.from, ...place.to);
        if (mask) { mask.context.fillStyle = '#fff'; mask.context.fillRect(...place.to); }
      }
      image.close();
    }
  }

  async function continuationOf(value, context, settings, style) {
    if (!value) return undefined;
    const parent = await get(value.parentId), direction = DIRECTIONS[value.direction];
    if (!direction || settings.output !== 'battlemap' || parent.status !== 'succeeded' || parent.settings.output !== 'battlemap') throw Error(t('La battlemap voisine doit être terminée avant de la prolonger.'));
    const [pw, ph] = parent.outputSize, { width, height } = parent.context.extentMetres, target = bounds(context), from = bounds(parent.context);
    const step = [direction[0] * width * (pw - Math.round(pw * OVERLAP)) / pw, direction[1] * height * (ph - Math.round(ph * OVERLAP)) / ph];
    if (!sameBounds(target, from.map((v, i) => v + step[i % 2]))) throw Error(t('La capture voisine ne correspond pas au cadrage attendu. Le zoom doit rester identique et la zone rester dans la carte.'));
    if (context.sourceId !== parent.context.sourceId) throw Error(t('La carte a changé ; démarrez une nouvelle battlemap.'));
    if (style !== parent.resolvedStyle) throw Error(t('L’extension conserve le style de la battlemap initiale.'));
    const rootId = family(parent), neighbours = [parent.id];
    for (const id of value.neighbours ?? []) {
      if (neighbours.includes(id)) continue;
      const job = await get(id).catch(() => undefined);
      if (!job || job.status !== 'succeeded' || family(job) !== rootId || job.context.sourceId !== context.sourceId) continue;
      if (overlap(target, bounds(job.context), [1000, 1000], [1000, 1000])) neighbours.push(id);
    }
    return { parentId: parent.id, rootId, direction: value.direction, neighbours, overlap: OVERLAP, outputSize: parent.outputSize };
  }

  async function run(job, source, layer, { key, engine }, signal) {
    const image = await createImageBitmap(source), size = [image.width, image.height], { settings, context, continuation } = job, saved = { 'source.png': source, ...(layer ? { 'layer.png': layer } : {}) };
    let reference = source, layout, mask;
    if (continuation) {
      const base = canvas(...size, image), cover = canvas(...size);
      await pasteKnown(base, context, continuation.neighbours, cover);
      layout = source; [reference, mask] = await Promise.all([png(base.element), png(cover.element)]);
    }
    const codex = settings.provider === 'codex', images = [['source', reference], ...(layout ? [['layout', layout]] : []), ...(layer ? [['key', layer]] : [])];
    const painted = codex ? await paintWithCodex({ engine, prompt: job.prompt, images, signal }) : await paintWithOpenAi({ key, model: settings.model, prompt: job.prompt + REFERENCES, quality: settings.cloudQuality,
      // A battlemap drawn for the model already has the pixels it works at.
      size: layer ? { width: size[0], height: size[1] } : openAiDimensions(...size, settings.pixels),
      images, mask, signal }, send);
    const result = await createImageBitmap(painted.image), native = [result.width, result.height], pixels = Math.max(native[0] * native[1], settings.outputPixels);
    const tactical = settings.output === 'battlemap', ratioError = Math.abs(native[0] / native[1] / (size[0] / size[1]) - 1);
    if (tactical && ratioError > .12) throw Error(t('OpenAI a modifié le format de la battlemap. Relancez avec un format proche de la capture.'));
    // Codex picks its size: within a hair of the frame the picture is brought back to it, beyond that its walls are elsewhere.
    if (codex && ratioError > .02) throw Error(t('L’image peinte n’a pas les proportions du cadre : ses murs ne tomberaient pas juste. Relancez.'));
    let outputSize = codex ? [native[0], Math.round(native[0] * size[1] / size[0])] : native;
    if (continuation) outputSize = continuation.outputSize;
    else if (!codex && tactical && (ratioError > .002 || pixels > native[0] * native[1])) outputSize = dimensions(...size, pixels);
    else if (pixels > native[0] * native[1]) outputSize = dimensions(...native, pixels);
    const artwork = canvas(...outputSize, result);
    if (continuation) await pasteKnown(artwork, context, continuation.neighbours);
    const untouched = !continuation && outputSize === native;
    saved['result.png'] = untouched ? painted.image : await png(artwork.element);
    if (tactical) {
      // The picture is kept without a grid: the window and the viewer lay theirs over it.
      job.battlemap = { ...battlemapAvailability(context, outputSize[0] * outputSize[1], settings.cellMetres), nativeCellPixels: job.battlemap.cellPixels, grid: 'none' };
    }
    image.close(); result.close();
    Object.assign(job, { status: 'succeeded', progress: 1, message: t('Illustration terminée.'), finishedAt: Date.now() / 1000, totalSeconds: Math.round(Date.now() / 1000 - job.createdAt), outputSize, nativeOutputSize: native,
      upscaled: outputSize[0] * outputSize[1] > native[0] * native[1], provenance: codex ? { provider: 'codex' } : { provider: 'openai', model: settings.model, usage: painted.usage } });
    for (const [name, blob] of Object.entries(saved)) files.set(`${name}/${job.id}`, blob);
    // A full or private browser store does not lose the picture: it stays in this page, ready to be saved as a PNG.
    try { await storage.set([...Object.entries(saved).map(([name, blob]) => [`${name}/${job.id}`, blob]), ...(job.scene ? [[`scene/${job.id}`, job.scene]] : []), [`job/${job.id}`, stripped(job)]]); for (const name of Object.keys(saved)) files.delete(`${name}/${job.id}`); }
    catch { job.message = t('Illustration terminée, mais ce navigateur n’a pas pu la conserver : enregistrez le PNG.'); }
  }
  const stripped = ({ scene, ...job }) => job;

  return {
    prompt(context, settings) { return compilePrompt(context, settings); },
    /** Starts an illustration of `image` (a Blob) and returns its job at once. */
    async submit({ image, layer, context: view, settings: chosen, battlemap: captured, continuation: extension, apiKey, engine }) {
      const context = clean(view), number = (name, fallback) => Number(chosen[name] ?? fallback);
      const settings = { ...chosen, mode: 'cloud', provider: chosen.provider === 'codex' ? 'codex' : 'openai', grid: chosen.grid ?? 'square', pixels: number('pixels', 1048576), outputPixels: number('outputPixels', 0), cellMetres: number('cellMetres', 1.5), projection: context.projection };
      if (!apiKey && settings.provider === 'openai') throw Error(t('Renseignez votre clé API OpenAI.'));
      if ([...jobs.values()].some(job => job.status === 'generating')) throw Error(t('Une illustration est déjà en cours.'));
      settings.layerImage = keyImage(layer, extension);
      const compiled = compilePrompt(context, settings), continuation = await continuationOf(extension, context, settings, compiled.style);
      // A finished tile of the same battlemap is reused: never bill twice for the same place.
      if (continuation) for (const previous of await stored()) if (family(previous) === continuation.rootId && sameBounds(bounds(previous.context), bounds(context))) return previous;
      const job = { id: crypto.randomUUID(), version: 1, status: 'generating', progress: null, createdAt: Date.now() / 1000, context, settings, description: compiled.description, resolvedStyle: compiled.style, promptCustomized: compiled.customized,
        prompt: (continuation ? `${settings.provider === 'codex' ? OUTPAINT_CODEX : OUTPAINT}\n\n` : '') + compiled.prompt, battlemap: settings.output === 'battlemap' ? compiled.battlemap : null, continuation, map: captured?.map, animated: !!captured?.scene, scene: captured?.scene };
      const abort = new AbortController();
      jobs.set(job.id, job); aborts.set(job.id, abort);
      void run(job, image, layer, { key: apiKey, engine }, abort.signal).catch(error => {
        if (job.status === 'cancelled') return;
        Object.assign(job, { status: 'failed', message: apiKey ? String(error?.message ?? error).replaceAll(apiKey, t('[clé masquée]')) : String(error?.message ?? error) });
      }).finally(() => aborts.delete(job.id));
      return get(job.id);
    },
    get, asset: file,
    scene: async id => jobs.get(id)?.scene ?? await storage.get(`scene/${id}`),
    busy: () => aborts.size > 0,
    async history() {
      const kept = await stored(), known = new Set(kept.map(job => job.id));
      return [...[...jobs.values()].filter(job => job.status === 'succeeded' && !known.has(job.id)).map(stripped), ...kept].slice(0, HISTORY);
    },
    cancel(id) {
      const job = jobs.get(id);
      if (job?.status === 'generating') { Object.assign(job, { status: 'cancelled', message: t(job.settings.provider === 'codex' ? msg('Annulé. Codex est arrêté.') : msg('Annulé. Une demande déjà transmise à OpenAI peut rester facturée.')) }); aborts.get(id)?.abort(); }
      return get(id);
    },
    async atlas(id) {
      const root = family(await get(id));
      return { rootId: root, jobs: (await stored()).filter(job => family(job) === root).slice(0, FAMILY) };
    },
    async mosaic(ids, choices) {
      const { tiles, width, height } = mosaicLayout(await Promise.all([...new Set(ids)].map(get)));
      if (width > 2 * CANVAS_SIDE || height > 2 * CANVAS_SIDE || width * height > CANVAS_SIDE ** 2) throw Error(t('Carte globale trop grande pour ce navigateur ({width} × {height} px).', { width, height }));
      const target = canvas(width, height);
      for (const tile of tiles) {
        const image = await createImageBitmap(await file(tile.job.id, 'artwork.png') ?? await file(tile.job.id, 'result.png'));
        target.context.drawImage(image, tile.x, tile.y); image.close();
      }
      if (choices && choices.grid !== 'none') {
        const [{ job }] = tiles, [x0, , x1] = bounds(job.context), metre = (x1 - x0) / job.outputSize[0];
        layGrid(target.context, { projection: 'orthographic', extentMetres: { width: width * metre, height: height * metre } }, choices, width, height);
      }
      return { blob: await png(target.element), width, height, tiles: tiles.length, filename: t('battlemap-globale-{id}.png', { id: family(tiles[0].job) }) };
    },
  };
}
