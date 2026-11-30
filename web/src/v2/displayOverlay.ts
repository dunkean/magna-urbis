/**
 * `?debug=display`: the display report in a corner of the page (what draws the map, the GL renderers and WebGPU adapter,
 * the fallbacks and losses, the programs still compiling and the slowest ones). Diagnostics only, in English; refreshed
 * once a second, and only on a page opened with that parameter.
 */
import { displayRecord } from '../render/displayReport';
import { styleReport, type StyleReportInput } from '../render/style/report';

function mountOverlay(key: 'displayReport' | 'styleReport', content: () => string): void {
  const panel = document.createElement('pre');
  panel.dataset[key] = '';
  panel.style.cssText =
    'position:fixed;left:8px;bottom:8px;z-index:9999;max-width:min(560px,calc(100vw - 16px));max-height:45vh;overflow:auto;margin:0;padding:6px 8px;font:11px/1.35 ui-monospace,monospace;color:#e8e8e8;background:rgba(20,20,24,.82);border-radius:4px;pointer-events:auto;white-space:pre-wrap';
  document.body.append(panel);
  const refresh = (): void => {
    const text = content();
    if (panel.textContent !== text) panel.textContent = text;
  };
  refresh();
  setInterval(refresh, 1000);
}

export function mountDisplayOverlay(report: () => Record<string, unknown>): void {
  mountOverlay('displayReport', () => {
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
    return lines.join('\n');
  });
}

export function mountStyleOverlay(input: () => StyleReportInput): void {
  mountOverlay('styleReport', () => {
    const report = styleReport(input()),
      look = report.requested;
    const header = look
      ? `${look.preset === 'custom' ? look.id + ' (custom)' : look.preset} · ${look.variant}${look.variant === look.effectiveVariant ? '' : ` → ${look.effectiveVariant}`} · ${look.effectiveAmbience} · season ${look.season.toFixed(3)} · ${report.displayTier}`
      : 'No style resolved yet';
    const lines = [
      header,
      `${report.presenter} · ${report.camera}${report.frameCpuMs === undefined ? '' : ` · frame CPU ${report.frameCpuMs.toFixed(2)} ms`}${report.frameGpuMs === undefined ? '' : ` · last GPU sample ${report.frameGpuMs.toFixed(2)} ms`}`,
      ...(report.presentedVariant && report.presentedVariant !== look?.effectiveVariant ? [`Presented ground ${report.presentedVariant}`] : []),
      ...(report.drape?.baked ? [`Map drape · latest tile bake ${report.drape.bakeMs.toFixed(2)} ms CPU · ${report.drape.pending} pending`] : []),
      ...report.layers.flatMap(layer => [
        `${layer.id} · ${layer.state}${layer.owner ? ` · ${layer.owner}` : ''}${layer.program ? ` · ${layer.program}` : ''}${layer.cost?.cpuMs === undefined ? '' : ` · ${layer.cost.cpuMs.toFixed(2)} ms CPU`}`,
        `  ${JSON.stringify(layer.inputs)}`,
        ...(layer.cost?.bakeMs === undefined ? [] : [`  Bake ${layer.cost.bakeMs.toFixed(2)} ms CPU`]),
      ]),
      ...report.programs.map(p => `Recorded program ${p.owner} · ${p.key} · ${p.failed ?? (p.ms === undefined ? 'compiling' : `${p.ms} ms compile/link`)}`),
    ];
    return lines.join('\n');
  });
}
