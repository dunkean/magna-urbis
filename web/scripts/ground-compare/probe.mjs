// GL call instrumentation adapted from one-backend/shader-compile/measure.mjs.
// The navigation gesture and three-frame completion rule come from tile-latency/measure.mjs.
export function installProbe() {
  Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined });
  const p = (window.__compare = { programs: [], gpu: {}, frameCount: 0 });
  const shaders = new WeakMap(),
    programs = new WeakMap(),
    queries = new WeakMap();
  const encoder = new TextEncoder();
  let shaderId = 0;
  const now = () => performance.now();
  const stack = () =>
    (new Error().stack ?? '')
      .split('\n')
      .slice(4, 11)
      .map(line => line.trim());
  const wrap = (proto, name, fn) => {
    const original = proto[name];
    if (original)
      proto[name] = function (...args) {
        return fn.call(this, original, ...args);
      };
  };
  const timed = (gl, original, args, stats) => {
    const before = now();
    try {
      return original.apply(gl, args);
    } finally {
      stats.block += now() - before;
    }
  };
  for (const proto of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
    wrap(proto, 'shaderSource', function (original, shader, source) {
      shaders.set(shader, { id: ++shaderId, bytes: encoder.encode(source).length, block: 0 });
      return original.call(this, shader, source);
    });
    for (const call of ['compileShader', 'getShaderParameter', 'getShaderInfoLog']) {
      wrap(proto, call, function (original, shader, ...args) {
        const s = shaders.get(shader);
        if (!s) return original.call(this, shader, ...args);
        if (call === 'compileShader') s.start = now();
        return timed(this, original, [shader, ...args], s);
      });
    }
    wrap(proto, 'createProgram', function (original) {
      const handle = original.call(this);
      if (handle) programs.set(handle, { site: stack(), shaders: [] });
      return handle;
    });
    wrap(proto, 'attachShader', function (original, handle, shader) {
      const record = programs.get(handle),
        source = shaders.get(shader);
      if (record && source) record.shaders.push(source);
      return original.call(this, handle, shader);
    });
    wrap(proto, 'detachShader', function (original, handle, shader) {
      const record = programs.get(handle),
        source = shaders.get(shader);
      if (record && source) record.shaders = record.shaders.filter(attached => attached !== source);
      return original.call(this, handle, shader);
    });
    wrap(proto, 'linkProgram', function (original, handle) {
      const record = programs.get(handle);
      if (!record) return original.call(this, handle);
      const link = now();
      const attempt = { site: record.site, linkSite: stack(), link, start: Math.min(link, ...record.shaders.map(s => s.start ?? link)), bytes: record.shaders.reduce((size, s) => size + s.bytes, 0), block: 0 };
      p.programs.push(attempt);
      record.attempt = attempt;
      try {
        return timed(this, original, [handle], attempt);
      } finally {
        attempt.linkReturn = now();
        attempt.shaderBlock = record.shaders.reduce((ms, s) => ms + s.block, 0);
        attempt.shaderCalls = record.shaders.map(s => ({ id: s.id, block: s.block }));
      }
    });
    for (const call of ['getProgramParameter', 'getProgramInfoLog', 'getUniformLocation', 'getAttribLocation', 'getUniformBlockIndex', 'getActiveUniform', 'getActiveAttrib', 'useProgram', 'uniformBlockBinding', 'getActiveUniforms', 'getFragDataLocation', 'validateProgram']) {
      wrap(proto, call, function (original, handle, ...args) {
        const attempt = programs.get(handle)?.attempt;
        const status = call === 'getProgramParameter' && args[0] === this.LINK_STATUS;
        if (!attempt || (attempt.done !== undefined && !status)) return original.call(this, handle, ...args);
        const completion = call === 'getProgramParameter' && args[0] === 0x91b1;
        const result = timed(this, original, [handle, ...args], attempt);
        if (status) attempt.ok = result;
        if (completion) {
          attempt.polls = (attempt.polls ?? 0) + 1;
          if (!result) attempt.lastIncomplete = now();
        }
        if (attempt.done === undefined && (!completion || result)) {
          attempt.done = now();
          attempt.doneVia = completion ? 'COMPLETION_STATUS_KHR' : call;
        }
        return result;
      });
    }
  }
  const proto = WebGL2RenderingContext.prototype;
  const live = gl => gl.canvas?.classList?.contains('viewer-live');
  const epochs = new WeakMap();
  wrap(proto, 'getExtension', function (original, name) {
    const ext = original.call(this, name);
    if (name === 'EXT_disjoint_timer_query_webgl2' && live(this)) p.timerExtension = Boolean(ext);
    return ext;
  });
  // Observe the application's disjoint reads so the probe can also validate older compositor timers without clearing the flag itself.
  wrap(proto, 'getParameter', function (original, name) {
    const value = original.call(this, name);
    if (name === 0x8fbb && value && live(this)) epochs.set(this, (epochs.get(this) ?? 0) + 1);
    return value;
  });
  // The compositor already brackets its full GL presentation with this query. Attribute results
  // to the phase that issued the query even if the driver returns them after a phase change.
  wrap(proto, 'beginQuery', function (original, target, query) {
    if (target === 0x88bf && live(this)) queries.set(query, { phase: p.phase, epoch: epochs.get(this) ?? 0 });
    return original.call(this, target, query);
  });
  wrap(proto, 'getQueryParameter', function (original, query, parameter) {
    const value = original.call(this, query, parameter);
    const sample = queries.get(query);
    if (parameter === this.QUERY_RESULT && sample) {
      if (sample.phase && sample.epoch === (epochs.get(this) ?? 0) && Number.isFinite(value) && value >= 0) (p.gpu[sample.phase] ??= []).push(value / 1e6);
      queries.delete(query);
    }
    return value;
  });
  p.raf = () => new Promise(resolve => requestAnimationFrame(resolve));
  p.ground = () => {
    const g = window.__muLive?.layers?.ground;
    return { ready: g?.ready ?? false, otherTier: g?.otherTier ?? null, pending: g?.pending ?? null };
  };
  p.complete = () => {
    const ground = p.ground();
    return ground.ready && ground.otherTier === 0 && ground.pending === 0;
  };
  p.waitComplete = async limit => {
    const end = now() + limit;
    let consecutive = 0;
    while (now() < end) {
      await p.raf();
      consecutive = p.complete() ? consecutive + 1 : 0;
      if (consecutive >= 3 && now() <= end) return now();
    }
    return null;
  };
  p.marks = () =>
    performance
      .getEntriesByType('mark')
      .filter(e => e.name.startsWith('v2:render:'))
      .map(e => ({ name: e.name, time: e.startTime, ...e.detail }));
}

export async function loading({ style, limit }) {
  const p = window.__compare;
  const milestones = {};
  const requested = performance.now();
  p.requested = requested;
  p.loadingProgress = { requested, milestones, limit };
  const until = requested + limit;
  const select = document.querySelector('#map-style');
  select.value = style;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  const settled = window.__v2Test.settled({ timeout: limit }).then(
    state => {
      p.settled = state ?? null;
    },
    err => {
      p.settleError = err.message;
    },
  );
  void settled;
  let request,
    run = 0;
  while (performance.now() < until) {
    await p.raf();
    const marks = p.marks();
    request ??= marks.find(m => m.name === 'v2:render:request' && m.target === '2d' && m.time >= requested)?.request;
    if (request === undefined) continue;
    p.loadingProgress.request = request;
    const own = marks.filter(m => m.request === request && m.target === '2d');
    for (const name of ['programs-ready', 'first-useful-frame', 'visible-complete']) {
      const mark = own.find(m => m.name === 'v2:render:' + name);
      if (mark && mark.time <= until) milestones[name] = mark.time;
    }
    if (milestones['first-useful-frame'] !== undefined && p.complete()) {
      if (++run >= 3 && performance.now() <= until) milestones.exact ??= performance.now();
    } else run = 0;
    if (milestones.exact !== undefined && milestones['programs-ready'] !== undefined && milestones['visible-complete'] !== undefined && p.settled !== undefined) break;
    if (p.settleError && !p.settleError.includes('timed out')) break;
  }
  return {
    ...p.loadingProgress,
    captured: performance.now(),
    ground: p.ground(),
    settleError: p.settleError,
    exact: milestones.exact !== undefined,
    ready: milestones['programs-ready'] !== undefined && milestones['first-useful-frame'] !== undefined && milestones.exact !== undefined && milestones['visible-complete'] !== undefined && p.settled !== undefined,
  };
}

export async function display({ top, tilt, duration }) {
  const p = window.__compare,
    v = window.__v2Test;
  const views = {};
  async function sample(name, change) {
    const frames = [];
    let presented = window.__muLive.frames,
      lastPresentation;
    const start = performance.now();
    p.phase = name;
    let previous = start;
    while (previous - start < duration) {
      change(Math.min(1, (previous - start) / duration));
      await p.raf();
      const t = performance.now(),
        stats = window.__muLive;
      const count = stats.frames - presented;
      const cpu = count > 0 ? stats.frameMs.slice(-count) : [];
      frames.push({ t, raf: t - previous, cpu, presented: count, interval: count > 0 && lastPresentation !== undefined ? t - lastPresentation : null });
      if (count > 0) lastPresentation = t;
      previous = t;
      presented = stats.frames;
    }
    p.phase = null;
    views[name] = { frames };
  }
  // The viewer is demand-driven. Request an identical camera per rAF to measure rendered still frames.
  try {
    v.setView(top);
    await v.settled({ timeout: 90000 });
    await sample('top', () => v.setView(top));
  } catch (error) {
    views.top = { error: error.message };
  }
  const camera = { x: tilt.cx, y: tilt.cy, scale: tilt.scale, pitch: tilt.pitch, yaw: tilt.yaw, navigation: 'orbit' };
  try {
    v.setCamera3d(camera);
    await v.settled({ timeout: 90000 });
    if (Math.abs(v.camera3d().pitch - tilt.pitch) > 0.01) throw Error('Tilt camera did not reach requested pitch');
    await sample('tilt', () => v.setCamera3d(camera));
    await sample('orbit', progress => v.setCamera3d({ ...camera, yaw: camera.yaw + Math.PI * 2 * progress }));
  } catch (error) {
    views.tilt ??= { error: error.message };
    views.orbit ??= { error: error.message };
  }
  return views;
}

export async function navigate({ start, steps }) {
  const p = window.__compare,
    v = window.__v2Test;
  const frames = [],
    results = [];
  const current = v.getView();
  if (current.cx !== start.cx || current.cy !== start.cy || current.scale !== start.scale) {
    v.setView(start);
    try {
      await v.settled({ timeout: 90000 });
    } catch (error) {
      return { error: error.message, frames, results };
    }
  }
  if ((await p.waitComplete(60000)) === null) return { error: 'Start view incomplete after 60 s', frames, results };
  await new Promise(resolve => setTimeout(resolve, 1500));
  let view = { ...start },
    last,
    presented = window.__muLive.frames;
  function record(phase, gesture) {
    const time = performance.now();
    const count = window.__muLive.frames;
    frames.push({ time, interval: last === undefined ? null : time - last, phase, gesture, presented: count - presented, ...p.ground() });
    presented = count;
    last = time;
  }
  for (const step of steps) {
    const began = performance.now(),
      from = view;
    last = undefined;
    while (true) {
      const t = Math.min(1, (performance.now() - began) / step.ms);
      view = { cx: from.cx + (step.to.cx - from.cx) * t, cy: from.cy + (step.to.cy - from.cy) * t, scale: from.scale * Math.pow(step.to.scale / from.scale, t) };
      v.setView(view);
      await p.raf();
      record(step.name, true);
      if (t >= 1) break;
    }
    const inputEnd = performance.now();
    let complete = null,
      consecutive = 0;
    while (performance.now() - inputEnd < 20000) {
      await p.raf();
      record(step.name, false);
      consecutive = p.complete() ? consecutive + 1 : 0;
      if (consecutive >= 3) {
        if (performance.now() - inputEnd <= 20000) complete = performance.now();
        break;
      }
    }
    results.push({ name: step.name, began, inputEnd, complete, settleMs: complete === null ? null : complete - inputEnd });
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  return { results, frames };
}
