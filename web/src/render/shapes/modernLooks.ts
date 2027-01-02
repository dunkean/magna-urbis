/** What each modern and future town is built in. Worn and a little dull: matter first, signs last. */
import type { ModernLook } from './modernCells';

const wall = (kind: string, ...hex: string[]): string[] => hex.map(c => `city3d:wall:${kind}@${c}`);
const cover = (kind: string, hex: string): string => `city3d:cover:${kind}@${hex}`;
const LEAVES = ['6a7350', '737b57', '5d6846'].map(c => cover('turf', c));
const BASE: ModernLook = {
  walls: wall('concrete', '9d988d', 'a8a398', '8d887e'),
  frame: wall('concrete', '8f8b82')[0],
  infill: wall('brick', '8b5f4e', '94685a', '7f5747'),
  base: wall('concrete', '77746d')[0],
  roof: wall('concrete', '7c7973')[0],
  cover: cover('metal', '7f8280'),
  glass: 'city3d:wall:opening@3c444a',
  lit: 'city3d:wall:lit@ab9468',
  dark: 'city3d:wall:opening@26241f',
  panel: wall('plaster', '6f675c', '8d6a4f', '7c7a62', '5f6a66', '86594a'),
  metal: wall('steel', '5a5b5a')[0],
  sheet: wall('steel', '82807a', '76695c', '6a7272', '8c8577'),
  plants: LEAVES,
  wood: wall('wood', '7a6852')[0],
  signs: wall('plaster', '8e4a3f', '4f6b74', '9a8248', '5d6d55', '7a5468'),
};
const of = (own: Partial<ModernLook>): ModernLook => ({ ...BASE, ...own });

export const MODERN_LOOKS = {
  brutal: of({ walls: wall('concrete', '9a958a', 'a5a094', '8b867c', '504d49'), frame: wall('concrete', '8b867c')[0], panel: wall('plaster', '6a635a', '9a5f3c', 'a08a4e', '5f6f62') }),
  kowloon: of({ walls: wall('plaster', '8d8a7e', '9a8f7c', '7c8078', 'a39a87', '86796b', '747570'), base: wall('concrete', '64625c')[0], signs: wall('plaster', '8f5146', '4d7375', '9c8248', '5a7560', '7c5266') }),
  capsule: of({ walls: wall('plaster', '8f8c84', 'b9b5a9', 'aeaa9f', 'bfbaac'), roof: wall('concrete', '85827a')[0], metal: wall('steel', '6d6c68')[0] }),
  neon: of({ walls: wall('steel', '4e5256', '5a6066', '4a5458'), frame: wall('steel', '43474a')[0], base: wall('concrete', '4c4b48')[0], roof: wall('concrete', '565552')[0], glass: 'city3d:wall:opening@35454e', signs: wall('plaster', '944c42', '44797d', 'a18545', '7a4c6c') }),
  units: of({ walls: wall('steel', '7b6f62', '70777a', '86827a', '776259', '707468', '857a66') }),
  works: of({ walls: wall('brick', '8d5c4a', '855544'), frame: wall('concrete', 'a39d90')[0], metal: wall('steel', '55605c')[0] }),
  'works-house': of({ walls: wall('brick', '8d5c4a', '93614e', '865645', '8a5a48'), frame: wall('concrete', 'a8a295')[0], panel: wall('wood', '6e5a46', '5f6b62', '7a5a48') }),
  ruin: of({ walls: wall('brick', '83604f', '8c6d5b', '8f8676'), frame: wall('concrete', '86827a')[0], infill: wall('brick', '77584a', '8a6a5a', '9a8f80'), panel: wall('wood', '6b5c4a', '75644f'), glass: 'city3d:wall:opening@2b2925', lit: 'city3d:wall:opening@2b2925' }),
  squat: of({ walls: wall('brick', '93705c', '8a6a58', '95715d'), frame: wall('concrete', '8f8b82')[0], signs: wall('plaster', '7a5a4c', '5f6f72', '8a7d58') }),
  salvage: of({ walls: wall('steel', '7c6f60', '74695e', '6a7068', '80735f'), cover: cover('metal', '7a6e60'), wood: wall('wood', '6b5b48')[0], frame: wall('wood', '5f5140')[0], panel: wall('wood', '655643', '5a5c4f'), glass: 'city3d:wall:opening@2b2925' }),
  timber: of({
    walls: wall('wood', '9a8466', '8a7862'),
    frame: wall('wood', '75644e')[0],
    base: wall('brick', '8f6a56')[0],
    roof: wall('concrete', '8a877e')[0],
    cover: LEAVES[0],
    panel: wall('wood', '7a6650', '6a7460', '8a6a50'),
    signs: wall('plaster', 'a8603f', '4f7480', 'b0923f', '6a7f4c'),
    glass: 'city3d:wall:opening@44504f',
  }),
  earthship: of({ walls: wall('earth', 'a88f6c'), frame: wall('wood', '7a664c')[0], cover: cover('turf', '7d7a58'), panel: wall('wood', '71604a', '5f7068'), glass: 'city3d:wall:opening@44504f' }),
  arcology: of({ walls: wall('plaster', 'bdb9ae', 'a9a59b'), frame: wall('plaster', 'b0aca1')[0], base: wall('concrete', '8f8c84')[0], roof: wall('concrete', '98958c')[0], panel: wall('plaster', '8e8a80', 'a39c8e', '7f8a86') }),
  habitat: of({ walls: wall('concrete', 'aba493', 'b3ac9b', 'a19a8a'), frame: wall('concrete', '9c9585')[0], base: wall('concrete', '8b8577')[0] }),
  googie: of({
    walls: wall('plaster', '9a8a74', '9fb0a5', 'c2ab8a', 'b98f7d', 'b7b19c', 'a9b3b8'),
    frame: wall('plaster', 'bdb7a8')[0],
    roof: wall('concrete', 'a5a196')[0],
    cover: cover('metal', 'a9a69b'),
    panel: wall('plaster', 'a6674c', '5f8585', 'b39350'),
    signs: wall('plaster', 'b0573f', '4c8588', 'c09a46'),
  }),
} satisfies Record<string, ModernLook>;
export type ModernLookName = keyof typeof MODERN_LOOKS;
