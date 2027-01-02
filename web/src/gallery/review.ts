/** Marks on the buildings (`?review=1`): kept in this browser, copied as text for whoever corrects them. */
const KEY = 'magna-gallery-review';
export interface Mark {
  culture: string;
  type: string;
  /** Without it the mark is on the whole row. */
  seed?: string;
  note: string;
}
type Place = Omit<Mark, 'note'>;
type Shelf = Pick<Storage, 'getItem' | 'setItem'>;
const same = (a: Place, b: Place): boolean => a.culture === b.culture && a.type === b.type && a.seed === b.seed;
export class Review {
  private marks: Mark[] = [];
  constructor(private readonly shelf?: Shelf) {
    try {
      const held = JSON.parse(shelf?.getItem(KEY) ?? '[]') as unknown;
      if (Array.isArray(held)) this.marks = held.filter((mark): mark is Mark => !!mark && typeof mark.culture === 'string' && typeof mark.type === 'string' && typeof mark.note === 'string');
    } catch {
      // Written by something else: a new list.
    }
  }
  get count(): number {
    return this.marks.length;
  }
  note(place: Place): string | undefined {
    return this.marks.find(mark => same(mark, place))?.note;
  }
  /** Without a note the mark goes. False when the browser could not keep it. */
  set(place: Place, note: string | undefined): boolean {
    this.marks = this.marks.filter(mark => !same(mark, place));
    if (note !== undefined) this.marks.push({ ...place, note: note.trim() });
    return this.keep();
  }
  clear(): boolean {
    this.marks = [];
    return this.keep();
  }
  /** One line a mark: culture, type, seed and note, between tabs. */
  text(): string {
    const order = [...this.marks].sort((a, b) => a.type.localeCompare(b.type) || a.culture.localeCompare(b.culture) || (a.seed ?? '').localeCompare(b.seed ?? ''));
    return [['culture', 'type', 'seed', 'note'], ...order.map(({ culture, type, seed, note }) => [culture, type, seed ?? 'whole row', note.replace(/\s+/g, ' ')])].map(cells => cells.join('\t')).join('\n');
  }
  private keep(): boolean {
    try {
      this.shelf?.setItem(KEY, JSON.stringify(this.marks));
      return !!this.shelf;
    } catch {
      return false;
    }
  }
}
