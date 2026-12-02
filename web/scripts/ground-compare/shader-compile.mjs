import { randomInt } from 'node:crypto';

export const quadVertex = '#version 300 es\nin vec2 aPos; out vec2 vUv; void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }';

export function coldSource(source, stage, nonce) {
  const code = source?.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, comment => comment.replace(/[^\n]/g, ' '));
  const main = /\bvoid\s+main\s*\(\s*(?:void\s*)?\)\s*\{/.exec(code ?? '');
  if (!main) throw Error(`${stage} shader has no main function`);
  // An unset uniform stays zero. Its nonzero comparison must survive translation to the driver cache key.
  const action = stage === 'vertex' ? 'gl_Position = vec4(0.0); return;' : 'discard;';
  const end = main.index + main[0].length;
  return `${source.slice(0, main.index)}\nuniform highp int uAuditCold;\n${source.slice(main.index, end)}\n  if (uAuditCold == ${nonce}) { ${action} }\n${source.slice(end)}`;
}

export async function compileShaderBatch(page, sources) {
  const used = new Set();
  const input = sources.map(({ file, vertex, fragment }) => {
    let nonce;
    do {
      nonce = randomInt(1, 0x7ffffff0);
    } while (used.has(nonce));
    used.add(nonce);
    return { file, vertex: coldSource(vertex, 'vertex', nonce), fragment: coldSource(fragment, 'fragment', nonce) };
  });
  return page.evaluate(async input => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) throw Error('WebGL2 unavailable for shader batch');
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    const batchStart = performance.now();
    const rows = [],
      pending = new Set();
    const shader = (type, source) => {
      const handle = gl.createShader(type);
      if (!handle) throw Error('Could not allocate shader');
      gl.shaderSource(handle, source);
      gl.compileShader(handle);
      return handle;
    };
    const finish = ({ file, started, program, vs, fs }) => {
      if (gl.isContextLost()) throw Error(`WebGL2 context lost while linking ${file}`);
      const ok = gl.getProgramParameter(program, gl.LINK_STATUS);
      const coldMs = performance.now() - started;
      const log = [
        ['vertex', gl.getShaderInfoLog(vs)],
        ['fragment', gl.getShaderInfoLog(fs)],
        ['link', gl.getProgramInfoLog(program)],
      ]
        .filter(([, message]) => message)
        .map(([stage, message]) => `${stage}: ${message}`)
        .join('\n');
      const uniforms = ok ? gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) : 0;
      rows.push({ file, ok, coldMs, uniforms, log });
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
    try {
      for (const { file, vertex, fragment } of input) {
        const started = performance.now();
        const vs = shader(gl.VERTEX_SHADER, vertex),
          fs = shader(gl.FRAGMENT_SHADER, fragment);
        const program = gl.createProgram();
        if (!program) throw Error(`Could not allocate program for ${file}`);
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        const job = { file, started, program, vs, fs };
        // ANGLE Vulkan can omit the extension. Finish each cold pair before submitting the next so its time remains attributable.
        if (parallel) pending.add(job);
        else finish(job);
      }
      if (pending.size) gl.flush();
      while (pending.size) {
        if (gl.isContextLost()) throw Error('WebGL2 context lost during the link batch');
        for (const job of pending) {
          if (!gl.getProgramParameter(job.program, parallel.COMPLETION_STATUS_KHR)) continue;
          finish(job);
          pending.delete(job);
        }
        if (pending.size) {
          if (performance.now() - batchStart > 100_000) throw Error(`Link batch timed out: ${[...pending].map(job => job.file).join(', ')}`);
          await new Promise(resolve => setTimeout(resolve, 4));
        }
      }
      const error = gl.getError();
      if (error !== gl.NO_ERROR) throw Error(`Shader batch WebGL error 0x${error.toString(16)}`);
      return { rows, parallel: !!parallel, linkWallMs: performance.now() - batchStart };
    } finally {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }, input);
}
