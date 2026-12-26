/** Results kept for the keys used lately: between `limit` and twice that many. The meshes of a house read its derived
 * geometry several times in a row, then not again until the house is built anew; kept for as long as the house, the
 * geometry of every house once seen near filled the page's memory in a large town. */
export class RecentCache<K, V> {
  private current = new Map<K, V>();
  private previous = new Map<K, V>();
  constructor(private readonly limit = 256) {}
  /** The result kept for the key; undefined when there is none (a result may be null). */
  get(key: K): V | undefined {
    let value = this.current.get(key);
    if (value === undefined && (value = this.previous.get(key)) !== undefined) this.set(key, value);
    return value;
  }
  set(key: K, value: V): void {
    if (this.current.size >= this.limit && !this.current.has(key)) {
      this.previous = this.current;
      this.current = new Map();
    }
    this.current.set(key, value);
  }
}
