import type { PlanRoom } from '../interiors/contract';

// Keep route policy separate from room geometry. A service destination
// does not grant permission to walk through its host to unrelated rooms.
type Room = Pick<PlanRoom, 'kind' | 'purpose'>;
export const sleeping = (r: Room) => ['chamber', 'host', 'dormitory', 'servants', 'cell'].includes(r.kind);
export const serviceCellar = (r: Room) => ['kitchen', 'workshop', 'brewhouse', 'buttery', 'store', 'stable'].includes(r.kind);
export const guestLounge = (r: Room) => r.kind === 'hall' && r.purpose === 'guestLounge';
export const openWorkshop = (r: Room) => (r.kind === 'workshop' && r.purpose === 'openWorkshop') || (r.kind === 'brewhouse' && r.purpose === 'openBrewery');
export const common = (r: Room) => ['passage', 'landing', 'gallery', 'gateway', 'porch', 'court', 'hall', 'shop'].includes(r.kind) || openWorkshop(r);
export const cellarOrigin = (r: Room) => common(r) || serviceCellar(r);
export function unsuitableNeighbours(a: Room, b: Room) {
  const service = (r: Room) => ['store', 'buttery', 'stable', 'tack', 'kitchen', 'workshop', 'brewhouse'].includes(r.kind);
  return (sleeping(a) && service(b)) || (sleeping(b) && service(a));
}
