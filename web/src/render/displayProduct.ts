/** Immutable content identity is the revision. Metadata-only copies retain the original product identity. */
export const DISPLAY_PRODUCT_VERSION = 3;
const owners = new WeakMap<object, object>();
const revisions = new WeakMap<object, number>();
let nextRevision = 0;
export function productOwner<T extends object | undefined>(value: T): T {
  return value ? ((owners.get(value) ?? value) as T) : value;
}
export function retainProductIdentity(copy: object | undefined, source: object | undefined): void {
  if (copy && source && copy !== source) owners.set(copy, productOwner(source));
}
export function productRevision(value: object | undefined | null): number {
  if (!value) return 0;
  const owner = productOwner(value);
  let revision = revisions.get(owner);
  if (revision === undefined) {
    revision = ++nextRevision;
    revisions.set(owner, revision);
  }
  return revision;
}
export function productKey(...parts: (number | string)[]): string {
  return `${DISPLAY_PRODUCT_VERSION}:${parts.join(':')}`;
}
export function measureDisplayProduct<T>(product: string, build: () => T): T {
  const start = performance.now();
  try {
    return build();
  } finally {
    performance.measure(`displayprep:${product}:build`, { start });
  }
}
