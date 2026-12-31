import type { World } from '../gen/types';
import type { View } from '../render/view';
import { townUrban } from './edits';
import { nativeCityRecords } from './nativeProducts';
import { localEditRegions, localOccupationRegions, type EditRect } from './localEditRegion';
import { setLocalEditTrace, type LocalEditCommand, type LocalEditPhase, type LocalEditRunTrace, type LocalEditWorkerTrace } from './localEditTrace';

export interface EditSelection {
  town?: string;
  kind?: string;
  id?: string;
  point?: { x: number; y: number };
}

interface EditClick {
  at: number;
  deliveredAt: number;
  target: string;
  label?: string;
  trusted: boolean;
  shift: boolean;
  screen: { x: number; y: number };
  disabled: boolean;
  view: View;
  before: ReturnType<typeof pageState>;
  after?: ReturnType<typeof pageState>;
  modeRequests: string[];
  command?: LocalEditCommand;
}

interface EditRun {
  command: LocalEditCommand;
  began: number;
  click?: EditClick;
  selection?: EditSelection;
  phases: Partial<Record<LocalEditPhase, number>>;
  worker?: LocalEditWorkerTrace;
  status?: 'done' | 'refused' | 'cancelled';
  error?: string;
  request?: number;
  before?: World;
  after?: World;
  work?: Record<string, number>;
}

/** Count work through the end of this revision, independently of when the driver reads its report. */
const workNow = () => (globalThis as { __muWork?: Record<string, number> }).__muWork ?? {};

const text = (selector: string) => document.querySelector(selector)?.textContent?.trim().slice(0, 300);
function pageState(busy: boolean, selection?: EditSelection, mode?: string) {
  return {
    busy,
    selection,
    mode,
    inspectTarget: document.querySelector<HTMLSelectElement>('#inspect-target')?.value,
    selectOnMap: document.querySelector<HTMLInputElement>('#inspect-mode')?.checked,
    activeTool: text('#active-tool'),
    inspectorInert: document.querySelector<HTMLElement>('#inspector')?.inert,
    sheetObject: text('.entity-sheet:not([hidden]) h2'),
    selectionStatus: text('#selection-status'),
    toast: text('#toast:not([hidden])'),
  };
}

function worldCounters(before: World | undefined, after: World, town: string) {
  const previous = before && townUrban(before, town)?.buildings;
  const next = townUrban(after, town)?.buildings;
  const oldObjects = new Set(previous);
  const newObjects = new Set(next);
  const snapshot = nativeCityRecords(after)?.[town];
  const previousScene = before && nativeCityRecords(before)?.[town]?.scene,
    previousHouses = new Set(previousScene?.buildings),
    current = snapshot?.scene?.buildings ?? [];
  const scope = (rects: readonly EditRect[] | undefined) => {
    if (!rects) return { full: true, share: 1 };
    const span = (lo: number, hi: number) => Math.max(0, Math.min(hi, after.mapSize) - Math.max(lo, 0));
    const area = rects.reduce((sum, r) => sum + span(r.x0, r.x1) * span(r.y0, r.y1), 0);
    return { full: false, rectangles: rects.length, share: area / (after.mapSize * after.mapSize) };
  };
  return {
    redraw: scope(localEditRegions(before, after)),
    occupation: scope(localOccupationRegions(before, after)),
    nativeHouses: current.length,
    retainedNativeHouses: current.filter(item => previousHouses.has(item)).length,
    buildingsBefore: previous?.length ?? 0,
    buildingsAfter: next?.length ?? 0,
    buildingRecordsNewOrChanged: next?.filter(building => !oldObjects.has(building)).length ?? 0,
    buildingRecordsRemovedOrChanged: previous?.filter(building => !newObjects.has(building)).length ?? 0,
    housesRegenerated: after.stats[`v2.housesRegenerated:${town}`],
    scope: after.stats[`v2.localEditScope:${town}`],
    urbanBackend: snapshot?.backend,
    stageWallMs: snapshot?.timings,
    refusals: snapshot?.scene?.refusals.length,
  };
}

export function editMeasurements(bindings: { isBusy(): boolean; view(): View; selection?(): EditSelection | undefined }) {
  let listening: AbortController | undefined;
  let clicks: EditClick[] = [];
  let latest: EditRun | undefined;
  let input: EditClick | undefined;
  let expected: string | undefined;
  let mode: string | undefined;

  function begin(command: LocalEditCommand): LocalEditRunTrace {
    const click = input;
    if (click) click.command = command;
    const work = { ...workNow() };
    const run: EditRun = { command, click, began: performance.now(), phases: {}, selection: bindings.selection?.() };
    latest = run;
    return {
      phase: phase => {
        run.phases[phase] = performance.now();
      },
      worker: data => {
        run.worker = data;
      },
      world: (before, after) => {
        run.before = before;
        run.after = after;
      },
      finish: (status, error, request) => {
        run.work = {};
        for (const [name, n] of Object.entries(workNow())) {
          const delta = n - (work[name] ?? 0);
          if (delta) run.work[name] = delta;
        }
        Object.assign(run, { status, error, request });
      },
    };
  }

  function enable(on = true): void {
    listening?.abort();
    setLocalEditTrace(on ? begin : undefined);
    clicks = [];
    latest = input = expected = mode = undefined;
    if (!on) return;
    listening = new AbortController();
    const options = { capture: true, signal: listening.signal };
    const state = () => pageState(bindings.isBusy(), bindings.selection?.(), mode);
    window.addEventListener(
      'v2-edit-mode',
      event => {
        mode = (event as CustomEvent<string>).detail;
        input?.modeRequests.push(mode);
      },
      options,
    );
    window.addEventListener(
      'click',
      event => {
        const deliveredAt = performance.now();
        if (!(event.target instanceof Element)) return;
        const target = event.target.closest('button, select, input, [role=button], #map') ?? event.target;
        const row: EditClick = {
          at: event.timeStamp,
          deliveredAt,
          target: target.id ? `#${target.id}` : target.tagName.toLowerCase(),
          label: target.getAttribute('aria-label') ?? target.getAttribute('title') ?? target.textContent?.trim().slice(0, 100),
          trusted: event.isTrusted,
          shift: event.shiftKey,
          screen: { x: event.clientX, y: event.clientY },
          disabled: !!target.closest(':disabled, [aria-disabled=true], [inert]'),
          view: { ...bindings.view() },
          before: state(),
          modeRequests: [],
        };
        clicks.push(row);
        if (clicks.length > 200) clicks.shift();
        if (event.isTrusted && (!expected || event.target.closest(expected))) {
          input = row;
          expected = undefined;
        }
        // Capture after target and bubble handlers, including the modes requested by relayed clicks.
        setTimeout(() => {
          if (input === row) input = undefined;
          row.after = state();
        }, 0);
      },
      options,
    );
  }

  function report() {
    if (!latest) return { clicks, run: undefined };
    const { click, began, phases, worker, before, after, request, ...result } = latest;
    const origin = click?.at ?? began;
    const relative = (timestamp: number | undefined) => (timestamp === undefined ? undefined : timestamp - origin);
    const part = (start?: number, end?: number) => (start === undefined || end === undefined ? undefined : Math.max(0, end - start));
    const pageTime = (time?: number) => (time === undefined ? undefined : time - performance.timeOrigin);
    const render = performance
      .getEntriesByType('mark')
      .filter((entry): entry is PerformanceMark => entry.startTime >= (phases.showStart ?? began) && entry.name.startsWith('v2:render:') && request !== undefined && (entry as PerformanceMark).detail?.request === request)
      .map(entry => ({ name: entry.name, ms: relative(entry.startTime) }));
    const passes = performance
      .getEntriesByType('measure')
      .filter(entry => phases.showStart !== undefined && entry.startTime >= phases.showStart && entry.startTime + entry.duration <= (phases.displayWaitEnd ?? 0) && (entry.name.startsWith('v2pass:') || entry.name === 'v2:show'))
      .map(entry => ({ name: entry.name, startMs: relative(entry.startTime), durationMs: entry.duration }));
    return {
      clicks,
      run: {
        ...result,
        request,
        click,
        startEpochMs: performance.timeOrigin + origin,
        phasesMs: Object.fromEntries(Object.entries(phases).map(([phase, time]) => [phase, relative(time)])),
        durationsMs: {
          firstUsefulFrame: render.find(entry => entry.name === 'v2:render:first-useful-frame')?.ms,
          visibleComplete: render.find(entry => entry.name === 'v2:render:visible-complete')?.ms,
          clickDispatch: part(click?.at, click?.deliveredAt),
          backgroundDrain: part(phases.accepted, phases.queueStopped),
          runtimeSelection: part(phases.engineStart, phases.inputPacking),
          inputPacking: part(phases.inputPacking, phases.workerSent),
          inputTransit: part(phases.workerSent, pageTime(worker?.received)),
          workerQueue: part(worker?.received, worker?.started),
          workerCompute: part(worker?.computing, worker?.computed),
          workerPostprocess: part(worker?.computed, worker?.packing),
          deltaPacking: part(worker?.packing, worker?.packed),
          workerAfterPacking: part(worker?.packed, worker?.sent),
          outputTransit: part(pageTime(worker?.sent), phases.workerReceived),
          clientDispatch: part(phases.workerReceived, phases.internStart),
          clientIntern: part(phases.internStart, phases.internEnd),
          scenePreparation: part(phases.showStart, phases.showEnd),
          worldPanels: part(phases.showEnd, phases.worldUiEnd),
          displayWait: part(phases.worldUiEnd, phases.displayWaitEnd),
          inspector: part(phases.inspectorStart, phases.inspectorEnd),
          interactive: relative(phases.unlocked),
        },
        ...(worker && { retainedInput: worker.retainedInput, transferredBufferBytes: worker.transferBytes }),
        ...(after && { counters: worldCounters(before, after, result.command.town) }),
        visibility: document.visibilityState,
        render,
        passes,
      },
    };
  }

  return {
    enable,
    arm: (selector: string) => {
      expected = selector;
    },
    status: () => (latest ? (latest.status ?? 'running') : undefined),
    report,
  };
}
