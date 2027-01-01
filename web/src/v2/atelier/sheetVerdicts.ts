/** Verdicts, comments and retired rows laid over the building sheets of a test page (`?test=1`). */
import { saveFile } from '../battlemap/dom';
import { cultures, t } from './catalogue';
import { button, el } from './controls';
import { cellKey, reviewStore, round, sheetSeeds, type Decision, type Verdict } from './sheetReview';

interface Options {
  /** Every row of the sheet, filtered or not. */
  roles: string[];
  /** Keeps the retired rows of each sheet apart. */
  sheet: string;
  culture(): string;
  wealth(): number;
  fault(error: unknown): void;
}

export function createVerdicts({ roles, sheet, culture, wealth, fault }: Options) {
  const db = reviewStore();
  const values = new Map<string, Decision>();
  // A hidden use is a reversible review filter across all wealth settings
  // for this culture. It never removes the generator, comments or decisions.
  const removed = new Set<string>();
  const stats = el('span', 'statistics');
  const hiddenKey = (c: string) => 'mu-workshop-hidden/' + sheet + c;
  function hiddenUses(c: string): string[] {
    try {
      const value = JSON.parse(localStorage.getItem(hiddenKey(c)) ?? '[]');
      return Array.isArray(value) ? value.filter(r => roles.includes(r)) : [];
    } catch {
      return [];
    }
  }
  function count() {
    const entries = [...values.values()].filter(e => !removed.has(e.role)),
      ok = entries.filter(d => d.status === 'ok').length,
      fix = entries.filter(d => d.status === 'fix').length;
    stats.textContent = ok + ' ' + t('validés', 'approved') + ' · ' + fix + ' ' + t('à corriger', 'to fix') + ' · ' + ((roles.length - removed.size) * sheetSeeds.length - ok - fix) + ' ' + t('à vérifier', 'pending');
  }
  const dump = button(
    t('Exporter les avis', 'Export reviews'),
    async () => {
      try {
        const reviews = await db.read();
        const hidden = Object.fromEntries(
          Object.keys(cultures)
            .map(c => [c, hiddenUses(c)])
            .filter(([, v]) => v.length),
        );
        saveFile(new Blob([JSON.stringify({ round, seeds: sheetSeeds, reviews, removed: hidden }, null, 2)], { type: 'application/json' }), 'magna-urbis-' + round + '.json');
      } catch (e) {
        fault(e);
      }
    },
    false,
    t('Tous les avis enregistrés dans ce navigateur, toutes cultures et richesses confondues', 'All reviews in this browser across all cultures and wealth settings'),
  );

  /** The review controls of one row. `changed` runs once the row is retired or restored. */
  function row(label: HTMLElement, role: string, restore: boolean, changed: () => void) {
    const c = culture(),
      w = wealth();
    const approve: (() => void)[] = [];
    const approveRow = button(t('Valider la ligne', 'Approve row'), () => approve.forEach(f => f()), false, t('Valider les cases sans avis. Conserver les refus.', 'Approve pending cells. Keep rejected cases.'));
    approveRow.disabled = true;
    const toggle = button(restore ? t('Rétablir la ligne', 'Restore row') : t('Retirer la ligne', 'Remove row'), () => {
      const next = new Set(hiddenUses(c));
      if (restore) next.delete(role);
      else next.add(role);
      try {
        localStorage.setItem(hiddenKey(c), JSON.stringify([...next]));
      } catch (e) {
        fault(e);
        return;
      }
      changed();
    });
    toggle.className = 'remove-use';
    label.append(approveRow, toggle);
    let done = 0;

    /** The verdict and the comment of one building. */
    function tile(host: HTMLElement, foot: HTMLElement, warning: HTMLElement, seed: number) {
      const key = cellKey(role, seed),
        entry = values.get(key);
      let status: Verdict = entry?.status ?? 'todo';
      const yes = button('✓', () => save(status === 'ok' ? 'todo' : 'ok'), false, t('Valider', 'Approve'));
      const no = button('×', () => save(status === 'fix' ? 'todo' : 'fix'), false, t('À corriger', 'Needs work'));
      const note = el('input');
      yes.disabled = no.disabled = note.disabled = true;
      note.type = 'text';
      note.maxLength = 500;
      note.placeholder = t('Commentaire…', 'Comment…');
      note.value = entry?.comment ?? '';
      note.oninput = () => save(status);
      foot.append(yes, no);
      host.append(note);
      function mark() {
        yes.setAttribute('aria-pressed', String(status === 'ok'));
        no.setAttribute('aria-pressed', String(status === 'fix'));
        host.dataset.status = status;
      }
      function save(s: Verdict) {
        status = s;
        const decision = { culture: c, wealth: w, role, seed, status, comment: note.value, warning: warning.textContent || undefined, at: new Date().toISOString() };
        values.set(key, decision);
        mark();
        count();
        void db.save(decision).catch(fault);
      }
      mark();
      approve.push(() => {
        if (!yes.disabled && status === 'todo') save('ok');
      });
      return {
        drawn: () => (yes.disabled = false),
        finished() {
          no.disabled = note.disabled = false;
          if (++done === sheetSeeds.length) approveRow.disabled = false;
        },
      };
    }
    return { tile };
  }

  return {
    values,
    removed,
    stats,
    dump,
    row,
    scopes: { removed: t('Lignes retirées', 'Removed rows'), todo: t('À vérifier', 'Pending'), fix: t('À corriger', 'To fix') },
    /** Reads the decisions of the current culture and wealth, unless the sheet moved on meanwhile. */
    async load(stale: () => boolean) {
      const c = culture();
      const entries = await db.read(c, wealth()).catch(e => {
        if (!stale()) fault(e);
        return [];
      });
      if (stale()) return;
      removed.clear();
      for (const id of hiddenUses(c)) removed.add(id);
      values.clear();
      for (const entry of entries) if (roles.includes(entry.role)) values.set(cellKey(entry.role, entry.seed), entry);
      count();
    },
  };
}
