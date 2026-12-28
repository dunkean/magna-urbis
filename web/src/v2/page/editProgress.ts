import type { V2Progress } from '../contracts';
import { setDynamicText, setText } from '../i18n';
import { say } from '../simple/messages';
import type { PageState } from './contract';
import { $ } from './dom';

/** The first terrain run discovers the remaining work. Reserve the second half for it. */
export class EditSteps {
  private index = 1;
  private value = 0;
  constructor(private total?: number) {}

  afterTerrain(remaining: number): number {
    this.total = 1 + remaining;
    this.value = 50;
    return this.value;
  }

  get count(): string {
    return `${this.index}/${this.total ?? '…'}`;
  }

  next(): number {
    this.index++;
    return this.progress();
  }

  progress(p?: V2Progress): number {
    const part = p && p.total > 0 ? Math.max(0, Math.min(1, p.completed / p.total)) : 0;
    const town = p?.settlement;
    const fraction = town && town.total > 0 ? (town.index - 1 + part) / town.total : part;
    // Worker counters can restart inside a step.
    const percent = this.index === 1 || !this.total ? 50 * fraction : 50 + (50 * (this.index - 2 + fraction)) / (this.total - 1);
    this.value = Math.max(this.value, Math.min(100, percent));
    return this.value;
  }
}

export function startProgressClock(state: PageState, started: number): void {
  setText($('#progress-time'), '0 s');
  state.elapsedTimer = setInterval(() => {
    setText($('#progress-time'), `${Math.round((performance.now() - started) / 1000)} s`);
  }, 500);
}

/** Own the card across runs. Each run still locks and releases its own controls. */
export function startEditProgress(state: PageState, title: string, first: string, total?: number) {
  const steps = new EditSteps(total);
  state.editSteps = steps;
  const meter = $<HTMLProgressElement>('#progress');
  const label = (name: string, town = false) => {
    setDynamicText($('#progress-label'), () => `${say(title)} · ${steps.count} · ${town ? name : say(name)}`);
    setText($('#progress-detail'), '');
    $('#progress-context').hidden = true;
    meter.setAttribute('aria-describedby', 'progress-detail');
  };
  meter.setAttribute('aria-labelledby', 'progress-label');
  meter.value = 0;
  label(first);
  startProgressClock(state, performance.now());
  return {
    afterTerrain(remaining: number) {
      meter.value = steps.afterTerrain(remaining);
      label(first);
    },
    next(name: string, town = false) {
      meter.value = steps.next();
      label(name, town);
    },
    complete() {
      meter.value = 100;
    },
    finish() {
      state.editSteps = undefined;
      clearInterval(state.elapsedTimer);
      state.elapsedTimer = undefined;
      $('#progress-card').hidden = !state.busy;
      $('#app').setAttribute('aria-busy', String(state.busy));
    },
  };
}
