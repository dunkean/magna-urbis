// Serialized by Playwright and installed before the application creates a context.
export function installFeltProbe({ profileGl, recordState = profileGl, traceFlicker = false }) {
  const methods = [
    'readPixels',
    'getBufferSubData',
    'getError',
    'getProgramParameter',
    'getShaderParameter',
    'clientWaitSync',
    'getQueryParameter',
    'finish',
    'flush',
    'getParameter',
    'getActiveUniform',
    'getUniformLocation',
    'checkFramebufferStatus',
    'getShaderInfoLog',
    'getProgramInfoLog',
    'texImage2D',
    'texImage3D',
    'texSubImage2D',
    'texSubImage3D',
    'texStorage2D',
    'texStorage3D',
    'bufferData',
    'bufferSubData',
    'compileShader',
    'linkProgram',
    'createTexture',
    'deleteTexture',
    'createBuffer',
    'deleteBuffer',
  ];
  const proto = WebGL2RenderingContext.prototype;
  const links = new WeakMap(),
    compiles = new WeakSet(),
    available = new WeakSet(),
    contexts = new WeakMap();
  const sites = [],
    siteIds = new Map(),
    pending = Object.create(null);
  let frames = [],
    inputs = [],
    phaseStart,
    previous,
    contextId = 0,
    clock = 0,
    trackingMs = 0;
  const counters = () => {
    const live = window.__muLive;
    return { ground: live?.layers.ground?.baked ?? 0, overlay: live?.layers.overlay?.recorded ?? 0, trees: live?.layers.trees?.built ?? 0, drape: live?.drape?.repainted ?? 0 };
  };
  const tracedEvents = new WeakMap();
  const camera = view => view && [view.cx, view.cy, view.scale, view.pitch ?? 0, view.yaw ?? 0, view.eye ?? null];
  const viewerCamera = () => camera(window.__v2Test?.getView?.());
  const surface = target => target?.id || target?.localName || '';
  const types = ['wheel', 'pointerdown', 'pointerup', 'pointermove'];
  if (traceFlicker) types.push('gotpointercapture', 'lostpointercapture', 'pointercancel');
  for (const type of types) {
    window.addEventListener(
      type,
      event => {
        if (phaseStart === undefined || !event.isTrusted || (type === 'pointermove' && !event.buttons)) return;
        const row = { type, at: performance.now(), x: event.clientX, y: event.clientY, buttons: event.buttons, ...(type === 'wheel' && { deltaY: event.deltaY }) };
        if (traceFlicker) {
          row.target = surface(event.target);
          row.targetOwner = event.target?.closest?.('[id]')?.id;
          row.onMap = event.composedPath().some(node => node?.id === 'map-canvas');
          row.capture = event.target?.hasPointerCapture?.(event.pointerId) ?? false;
          row.viewerBefore = viewerCamera();
          tracedEvents.set(event, row);
        }
        inputs.push(row);
      },
      { capture: true, passive: true },
    );
    if (traceFlicker)
      window.addEventListener(
        type,
        event => {
          const row = tracedEvents.get(event);
          if (!row) return;
          row.viewerAfter = viewerCamera();
          row.capturedAfter = event.target?.hasPointerCapture?.(event.pointerId) ?? false;
          row.prevented = event.defaultPrevented;
        },
        { passive: true },
      );
  }
  const visitedTiles = new Set();
  function collectNewTiles(since) {
    let fresh = 0;
    for (const tile of window.__muGroundBakes ?? []) {
      const key = `${tile.tier}/${tile.ix}/${tile.iy}`;
      if (visitedTiles.has(key)) continue;
      visitedTiles.add(key);
      if (tile.at >= since) fresh++;
    }
    return fresh;
  }
  const coverage = state => {
    const live = window.__muLive;
    if (!state?.frame || state.frame.presenter === 'none') return ['blank', false, false, false];
    const view = state.frame.view,
      ground = live?.layers.ground;
    const held = state.preparing || state.live?.startsWith('holding') || state.frame.request !== state.request;
    if (state.frame.presenter === 'fallback') return ['stand-in', false, false, held];
    if (!state.compositor.active || !ground?.ready || !ground.drawCalls) return ['blank', false, false, held];
    const tilted = view.eye !== undefined || (view.pitch ?? 0) > 0 || (view.yaw ?? 0) !== 0;
    const blurry = !!ground.otherTier || !!state.compositor.ground?.coarse;
    const standIn = blurry || held;
    const vectorLayers = ['overlay', 'water', 'city'];
    const wanted = name => live.layers[name]?.configured || state.compositor.errors[name];
    const missing = tilted ? vectorLayers.some(wanted) && !live.drape?.tiles : vectorLayers.some(name => wanted(name) && !live.layers[name]?.ready);
    const vectorPending = tilted ? !!state.compositor.drapePending : state.compositor.pending.some(name => ['overlay', 'water', 'city'].includes(name));
    return [standIn ? 'stand-in' : 'ground', missing, vectorPending, held, blurry];
  };
  const layerFields = [
    'ready',
    'configured',
    'drawCalls',
    'triangles',
    'instances',
    'opacity',
    'presentedRevision',
    'direct',
    'tier',
    'otherTier',
    'drapeOtherTier',
    'fading',
    'recorded',
    'built',
    'blocks',
    'farTextures',
    'coarser',
    'thinner',
    'glyphs',
    'baked',
    'tiles',
    'repainted',
    'invalidatedBy',
    'pending',
  ];
  function layerState(live, state) {
    const layers = {};
    for (const [name, values] of Object.entries({ ...live?.layers, drape: live?.drape })) {
      if (!values) continue;
      layers[name] = Object.fromEntries(layerFields.filter(key => values[key] !== undefined).map(key => [key, values[key]]));
      if (live.pending?.[name] !== undefined) layers[name].workPending = live.pending[name];
    }
    return { layers, presentation: { presenter: state?.frame?.presenter, live: state?.live, request: state?.request, shownRequest: state?.frame?.request, preparing: state?.preparing, rest: state?.compositor?.rest }, viewer: viewerCamera() };
  }
  function collect(at) {
    const calls = Object.entries(pending);
    for (const [key] of calls) delete pending[key];
    if (phaseStart !== undefined) {
      const live = recordState && window.__muLive;
      const state = recordState ? window.__v2Test?.frameState?.() : undefined;
      const view = state?.frame?.view;
      frames.push({
        at,
        gap: previous === undefined ? 0 : at - previous,
        ...(calls.length && { calls }),
        ...(recordState && { mapFrame: live?.frames ?? 0, mapCpuMs: live?.frameMs.at(-1), coverage: coverage(state) }),
        ...(view && { camera: traceFlicker ? camera(view) : [view.cx, view.cy, view.scale, view.pitch ?? 0, view.yaw ?? 0] }),
        ...(traceFlicker && layerState(live, state)),
      });
    }
    previous = at;
    clock++;
    requestAnimationFrame(collect);
  }
  requestAnimationFrame(collect);

  function stateFor(gl) {
    let state = contexts.get(gl);
    if (!state) {
      state = { id: ++contextId, buffers: new Map(), previousUploads: new WeakMap() };
      contexts.set(gl, state);
    }
    return state;
  }
  function stackSite(wrapper) {
    const where = {};
    Error.captureStackTrace(where, wrapper);
    const stack = (where.stack ?? '')
      .split('\n')
      .map(line => line.match(/((?:https?|file):\/\/[^\s)]+):(\d+):(\d+)\)?$/))
      .filter(Boolean)
      .map(match => [match[1], Number(match[2]), Number(match[3])]);
    const key = JSON.stringify(stack);
    if (!siteIds.has(key)) {
      siteIds.set(key, sites.length);
      sites.push(stack);
    }
    return siteIds.get(key);
  }
  function viewBytes(source, offset = 0, length = 0) {
    if (!ArrayBuffer.isView(source)) return source instanceof ArrayBuffer ? new Uint8Array(source) : undefined;
    const stride = source.BYTES_PER_ELEMENT ?? 1;
    const count = length ? length * stride : source.byteLength - offset * stride;
    if (offset < 0 || count < 0 || offset * stride + count > source.byteLength) return;
    return new Uint8Array(source.buffer, source.byteOffset + offset * stride, count);
  }
  function pixelBytes(format, type) {
    if ([0x8363, 0x8033, 0x8034].includes(type)) return 2;
    if ([0x8368, 0x8c3b, 0x8c3e, 0x84fa].includes(type)) return 4;
    if (type === 0x8dad) return 8;
    const channels = { 0x1907: 3, 0x1908: 4, 0x190a: 2, 0x8227: 2, 0x8228: 2, 0x8d98: 3, 0x8d99: 4 }[format] ?? 1;
    const size = { 0x1402: 2, 0x1403: 2, 0x1404: 4, 0x1405: 4, 0x1406: 4, 0x140b: 2 }[type] ?? 1;
    return channels * size;
  }
  function textureBytes(method, a) {
    const image = method.startsWith('texImage'),
      three = method.endsWith('3D');
    const explicit = three || a.length >= 9;
    const data = a[image ? (three ? 9 : explicit ? 8 : 5) : three ? 10 : explicit ? 8 : 6];
    if (data == null) return 0;
    const width = explicit ? a[image ? 3 : three ? 5 : 4] : (data.videoWidth ?? data.naturalWidth ?? data.width ?? data.displayWidth);
    const height = explicit ? a[image ? 4 : three ? 6 : 5] : (data.videoHeight ?? data.naturalHeight ?? data.height ?? data.displayHeight);
    const depth = three ? a[image ? 5 : 7] : 1;
    const format = a[explicit ? (three ? (image ? 7 : 8) : 6) : image ? 3 : 4];
    const type = a[explicit ? (three ? (image ? 8 : 9) : 7) : image ? 4 : 5];
    return width * height * depth * pixelBytes(format, type) || 0;
  }
  function upload(state, method, a) {
    if (method.startsWith('texImage') || method.startsWith('texSubImage')) return [textureBytes(method, a), 0, 0];
    const whole = method === 'bufferData',
      source = a[whole ? 1 : 2];
    const buffer = a[0] === 0x8892 && state.buffers.get(a[0]);
    if (whole && typeof source === 'number') {
      if (buffer) state.previousUploads.delete(buffer);
      return [0, source, 0];
    }
    const bytes = viewBytes(source, a[3], a[4]);
    if (!bytes) return [0, 0, 0];
    // Compare small writes only, against the last write to the same buffer and byte range.
    // Array element bindings are VAO-local, so keep the duplicate detector on ARRAY_BUFFER.
    let repeated = 0;
    if (buffer) {
      const before = state.previousUploads.get(buffer),
        offset = whole ? 0 : a[1];
      if (bytes.length <= 64 * 1024) {
        if (before && before.frame < clock && before.offset === offset && before.bytes.length === bytes.length && before.bytes.every((byte, i) => byte === bytes[i])) repeated = bytes.length;
        state.previousUploads.set(buffer, { offset, frame: clock, bytes: bytes.slice() });
      } else state.previousUploads.delete(buffer);
    }
    return [bytes.length, 0, repeated];
  }
  function kind(method, a, result) {
    switch (method) {
      case 'compileShader':
        compiles.add(a[0]);
        break;
      case 'linkProgram':
        links.set(a[0], 'pending');
        break;
      case 'getProgramParameter': {
        const status = links.get(a[0]);
        if (a[1] === 0x91b1) {
          if (result) links.set(a[0], 'complete');
          return result ? 'completion-ready' : 'completion-pending';
        }
        if (status === 'pending' && a[1] === 0x8b82) links.set(a[0], 'complete');
        return status === 'pending' ? 'link-in-flight' : 'after-link';
      }
      case 'getShaderParameter': {
        if (a[1] !== 0x8b81) return 'metadata';
        const compiling = compiles.delete(a[0]);
        return compiling ? 'first-compile-status' : 'cached-compile-status';
      }
      case 'getQueryParameter':
        if (a[1] === 0x8867) {
          if (result) available.add(a[0]);
          return 'availability';
        }
        return available.has(a[0]) ? 'result-ready' : 'result-unverified';
      case 'clientWaitSync':
        return a[2] ? 'positive-timeout' : 'poll';
      case 'readPixels':
        return typeof a[6] === 'number' ? 'pixel-pack-buffer' : 'client-memory';
      case 'getParameter':
        return '0x' + Number(a[0]).toString(16);
    }
    return '';
  }
  if (profileGl) {
    const bind = proto.bindBuffer,
      begin = proto.beginQuery;
    Object.defineProperty(proto, 'bindBuffer', {
      configurable: true,
      writable: true,
      value(target, buffer) {
        if (target === 0x8892) stateFor(this).buffers.set(target, buffer);
        return bind.call(this, target, buffer);
      },
    });
    Object.defineProperty(proto, 'beginQuery', {
      configurable: true,
      writable: true,
      value(target, query) {
        available.delete(query);
        return begin.call(this, target, query);
      },
    });
    for (const method of methods) {
      const native = proto[method];
      if (typeof native !== 'function') continue;
      function wrapped(...a) {
        const start = performance.now();
        const result = native.apply(this, a);
        const end = performance.now(),
          variant = kind(method, a, result);
        if (phaseStart === undefined) return result;
        const context = stateFor(this);
        const site = stackSite(wrapped),
          id = [context.id, method, variant, site].join('|');
        const row = (pending[id] ??= { count: 0, ms: 0, maxMs: 0, bytes: 0, storageBytes: 0, repeatedBytes: 0, readBytes: 0 });
        const elapsed = end - start;
        row.count++;
        row.ms += elapsed;
        row.maxMs = Math.max(row.maxMs, elapsed);
        if (method.startsWith('tex') || method === 'bufferData' || method === 'bufferSubData') {
          const [bytes, storage, repeated] = upload(context, method, a);
          row.bytes += bytes;
          row.storageBytes += storage;
          row.repeatedBytes += repeated;
        }
        if (method === 'readPixels') row.readBytes += a[2] * a[3] * pixelBytes(a[4], a[5]);
        if (method === 'getBufferSubData') row.readBytes += viewBytes(a[2], a[3], a[4])?.length ?? 0;
        trackingMs += performance.now() - end;
        return result;
      }
      Object.defineProperty(proto, method, { configurable: true, writable: true, value: wrapped });
    }
  }
  let before;
  window.__felt = {
    start() {
      frames = [];
      inputs = [];
      before = recordState ? counters() : undefined;
      if (recordState) collectNewTiles(Infinity);
      trackingMs = 0;
      phaseStart = performance.now();
      return performance.timeOrigin + phaseStart;
    },
    stop() {
      const end = performance.now();
      for (const [key, row] of Object.entries(pending)) {
        const tail = frames.at(-1);
        const record = tail ?? { at: end, gap: 0 };
        if (!tail) frames.push(record);
        (record.calls ??= []).push([key, row]);
        delete pending[key];
      }
      const state = recordState ? window.__v2Test?.frameState?.() : undefined;
      const after = recordState ? counters() : undefined;
      const slow = recordState ? window.__muLive?.slow?.filter(([, , at]) => at >= phaseStart) : undefined;
      const firstBakedTiles = recordState ? collectNewTiles(phaseStart) : undefined;
      const result = { timeOrigin: performance.timeOrigin, start: phaseStart, end, frames, inputs, before, after, trackingMs, slow, state, firstBakedTiles };
      phaseStart = undefined;
      frames = [];
      return result;
    },
    sites: () => sites,
  };
}
