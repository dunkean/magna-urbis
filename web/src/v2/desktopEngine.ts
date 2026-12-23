/** The native engine the desktop app owns: what the app knows about it when the page cannot reach it, and its restart. */
import { registerMessages, setText, translate } from './i18n';

type Invoke = <T>(command: string) => Promise<T>;
/** Rust: rust/desktop-v2/src/engine.rs `report`. */
export interface DesktopEngineReport {
  running: boolean;
  starting: boolean;
  /** Why the engine last stopped or could not start. */
  failure: string | null;
  port: number;
  /** The app itself reaches the engine. */
  answers: boolean;
  logFile: string;
  log: string;
}

const M = {
  starting: 'The native engine is starting. Check again in a moment.',
  blocked: 'The engine runs, but this window cannot reach it. An antivirus, a firewall or a proxy may be blocking local connections (127.0.0.1).',
  silent: 'The engine runs but does not answer yet. It may still be computing.',
  stopped: 'The engine stopped: {failure}. Generation continues with the slower built-in engine.',
  unknown: 'unknown reason',
  restart: 'Restart the engine',
  copy: 'Copy the engine log',
  copied: 'Engine log copied',
  neural: 'The native engine of the app is not reachable, so neural terrain cannot run. Open Settings to restart it.',
};
registerMessages({
  [M.starting]: { en: M.starting, fr: 'Le moteur natif démarre. Vérifiez à nouveau dans un instant.' },
  [M.blocked]: { en: M.blocked, fr: 'Le moteur tourne, mais cette fenêtre ne peut pas le joindre. Un antivirus, un pare-feu ou un proxy bloque peut-être les connexions locales (127.0.0.1).' },
  [M.silent]: { en: M.silent, fr: 'Le moteur tourne mais ne répond pas encore. Il est peut-être en plein calcul.' },
  [M.stopped]: { en: M.stopped, fr: 'Le moteur s’est arrêté : {failure}. La génération continue avec le moteur intégré, plus lent.' },
  [M.unknown]: { en: M.unknown, fr: 'raison inconnue' },
  [M.restart]: { en: M.restart, fr: 'Relancer le moteur' },
  [M.copy]: { en: M.copy, fr: 'Copier le journal du moteur' },
  [M.copied]: { en: M.copied, fr: 'Journal du moteur copié' },
  [M.neural]: { en: M.neural, fr: 'Le moteur natif de l’application est injoignable : le relief neuronal ne peut pas fonctionner. Ouvrez les réglages pour le relancer.' },
});

const invoke = (): Invoke | undefined => (typeof window === 'undefined' ? undefined : (window as Window & { __TAURI_INTERNALS__?: { invoke?: Invoke } }).__TAURI_INTERNALS__?.invoke);

export const DESKTOP_NEURAL_UNREACHABLE = M.neural;
export const inDesktopApp = (): boolean => !!invoke();

export async function desktopEngineReport(): Promise<DesktopEngineReport | undefined> {
  return invoke()?.<DesktopEngineReport>('desktop_engine_status').catch(() => undefined);
}

export function describeDesktopEngine(report: DesktopEngineReport): string {
  if (report.answers) return translate(M.blocked);
  if (report.starting) return translate(M.starting);
  if (report.running) return translate(M.silent);
  return translate(M.stopped).replace('{failure}', report.failure ?? translate(M.unknown));
}

/** Restart and log buttons under the offline engine row. */
export function desktopEngineActions(report: DesktopEngineReport, refresh: () => Promise<unknown>): HTMLElement {
  const actions = document.createElement('div');
  actions.className = 'backend-control';
  const button = (label: string, run: (button: HTMLButtonElement) => Promise<unknown>) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'small';
    setText(element, label);
    element.onclick = async () => {
      element.disabled = true;
      try {
        await run(element);
      } finally {
        element.disabled = false;
      }
    };
    actions.append(element);
  };
  button(M.restart, async () => {
    await invoke()?.('desktop_engine_restart');
    await refresh();
  });
  button(M.copy, async element => {
    await navigator.clipboard.writeText([describeDesktopEngine(report), `127.0.0.1:${report.port}`, navigator.userAgent, report.logFile, report.log].join('\n'));
    setText(element, M.copied);
  });
  return actions;
}
