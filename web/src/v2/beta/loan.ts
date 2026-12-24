/** Moves live nodes of the page into the new interface and back to where they were, keeping their handlers. */
export interface Loan {
  /** Puts `node` in `host`; a node already lent only changes host. */
  take(node: Element | null | undefined, host: Element): void;
  giveBack(node?: Element): void;
}
export function createLoan(): Loan {
  const homes = new Map<Element, Comment>();
  const back = (node: Element, mark: Comment): void => {
    homes.delete(node);
    if (mark.isConnected) mark.replaceWith(node);
  };
  return {
    take(node, host) {
      if (!node || node.parentElement === host) return;
      if (!homes.has(node)) {
        const mark = document.createComment('lent');
        node.before(mark);
        homes.set(node, mark);
      }
      host.append(node);
    },
    giveBack(node) {
      if (!node) for (const [each, mark] of [...homes].reverse()) back(each, mark);
      else if (homes.has(node)) back(node, homes.get(node)!);
    },
  };
}
