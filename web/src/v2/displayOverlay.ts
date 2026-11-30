/**
 * `?debug=display`: the display report in a corner of the page (what draws the map, the GL renderers and WebGPU adapter,
 * the fallbacks and losses, the programs still compiling and the slowest ones). Diagnostics only, in English; refreshed
 * once a second, and only on a page opened with that parameter.
 */
import { displayRecord } from '../render/displayReport';

export function mountDisplayOverlay(report: () => Record<string, unknown>): void {
  const panel = document.createElement('pre');
  panel.dataset.displayReport = '';
  panel.style.cssText =
    'position:fixed;left:8px;bottom:8px;z-index:9999;max-width:min(560px,calc(100vw - 16px));max-height:45vh;overflow:auto;margin:0;padding:6px 8px;font:11px/1.35 ui-monospace,monospace;color:#e8e8e8;background:rgba(20,20,24,.82);border-radius:4px;pointer-events:auto;white-space:pre-wrap';
  document.body.append(panel);
  const refresh = (): void => {
    const view = report(),
      record = displayRecord(),
      compiling = record.programs.filter(p => p.ms === undefined),
      slowest = record.programs
        .filter(p => p.ms !== undefined)
        .sort((a, b) => b.ms! - a.ms!)
        .slice(0, 4);
    const lines = [
      `path ${view.path ?? '?'} · ground ${view.ground ?? '?'} · view ${view.view ?? '?'} · tilt ${view.tilt ?? '?'}${view.live ? ` · ${view.live}` : ''}`,
      ...Object.entries(record.renderers).map(([context, name]) => `${context}: ${name}`),
      ...(record.adapter ? [`webgpu adapter: ${record.adapter}`] : []),
      ...record.fallbacks.slice(-3).map(f => `fallback ${f.what}: ${f.why}`),
      ...record.losses.slice(-3).map(l => `lost ${l.what}: ${l.why}`),
      `programs ${record.programs.length} · compiling ${compiling.length}${compiling.length ? ` (${compiling.map(p => `${p.owner}:${p.key}`).join(', ')})` : ''}`,
      ...slowest.map(p => `  ${p.ms} ms ${p.owner}:${p.key}${p.sync ? ' (sync)' : ''}${p.failed ? ` FAILED ${p.failed}` : ''}`),
    ];
    const text = lines.join('\n');
    if (panel.textContent !== text) panel.textContent = text;
  };
  refresh();
  setInterval(refresh, 1000);
}
