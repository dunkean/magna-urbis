/** The wall tool with no wall in hand: a click inside a town takes its wall, or opens the card of a town that has none. */
import type { PageActions, PageState } from '../page/contract';
import { editableWalls } from '../wallShape';
import { query } from './dom';

export function mountWallPick(state: PageState, actions: PageActions, picking: () => boolean, leave: () => void): void {
  const map = query('#map');
  let from: [number, number] | undefined;
  map?.addEventListener('pointerdown', event => void (from = event.button === 0 && picking() ? [event.clientX, event.clientY] : undefined), true);
  map?.addEventListener('click', event => {
    const session = state.wallShapeEditor.session();
    if (!from || Math.hypot(event.clientX - from[0], event.clientY - from[1]) > 5 || !picking() || state.busy || !session || !('picking' in session)) return;
    const box = map.getBoundingClientRect(),
      at = state.client.groundAt(event.clientX - box.left, event.clientY - box.top, box.width, box.height);
    if (!at) return;
    const reached = (state.world?.settlements ?? [])
      .map(place => ({ place, far: Math.hypot(place.center.x - at.x, place.center.y - at.y) / Math.max(1, place.radius) }))
      .filter(({ far }) => far < 1.1)
      .sort((a, b) => a.far - b.far)[0]?.place;
    if (!reached) return;
    const own = editableWalls(state.world).filter(wall => wall.town === reached.key);
    if (own.length) {
      state.wallShapeEditor.start(own[0].town, own[0].key);
      return;
    }
    leave();
    actions.showInspector(reached.key);
  });
}
