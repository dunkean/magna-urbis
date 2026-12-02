export function installQuickProbe({ warmups }) {
  // The navigation probe enforces the same WebGL-only policy on the coverage page.
  if (warmups) Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined });
  const trace = (window.__quickGround = { errors: [], warmups: [] });
  const gl = WebGL2RenderingContext.prototype;
  const issue = message => {
    if (trace.errors.length < 100) trace.errors.push(message);
  };
  const statuses = gl.getProgramParameter,
    error = gl.getError;
  gl.getProgramParameter = function (program, parameter) {
    const result = statuses.call(this, program, parameter);
    if (program && parameter === this.LINK_STATUS && !result) issue(`WebGL2 link: ${this.getProgramInfoLog(program) || 'link status false'}`);
    return result;
  };
  gl.getError = function () {
    const code = error.call(this);
    if (code !== this.NO_ERROR) issue(`WebGL2 error 0x${code.toString(16)}`);
    return code;
  };
  document.addEventListener('webglcontextlost', () => issue('WebGL2 context lost'), true);

  if (warmups) {
    const draw = gl.drawArrays;
    gl.drawArrays = function (mode, first, count) {
      // GroundBaker.warm submits a three-vertex strip wholly outside the clip volume.
      if (mode === this.TRIANGLE_STRIP && first === 4 && count === 3 && this.canvas.classList?.contains('viewer-live')) trace.warmups.push(performance.now());
      return draw.call(this, mode, first, count);
    };
  }
}

export async function inspectGround(timeout) {
  const api = window.__v2Test;
  const frame = await api.settled({ timeout });
  const display = api.display();
  const revision = display.styleReport.presentedRevision;
  const material = performance.getEntriesByName('material:revision').findLast(entry => entry.detail.revision === revision)?.detail;
  return {
    ready: frame?.visibleComplete && frame.frame?.presenter === 'composed' && frame.frame.request === frame.request,
    variant: display.styleReport.presentedVariant,
    renderer: display.renderers.compositor,
    family: material?.family,
    recipe: material?.recipe,
    failures: [...Object.values(frame?.compositor.errors ?? {}), ...display.programs.filter(program => program.failed).map(program => program.failed), ...display.losses.map(loss => loss.why)],
  };
}
