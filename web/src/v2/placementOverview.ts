import { simplify } from '../gen/core/geom';
import type { World } from '../gen/types';
import type { ScreenProjection } from '../render/world/camera';

/** Keep the original urban flags. The cartography copy can omit towns drawn by the city renderer. */
export function placementOverview(world: World) {
  const sites = world.settlements?.filter(s => !s.urban && !((s.main || s.key === 'main') && world.urban));
  if (!sites?.length) return;
  const roads = (world.roads ?? []).filter(r => !r.urban).map(r => simplify(r.path, world.mapSize / 6000));
  return { sites, roads };
}

const MIN_RADIUS = 6;
const rim = Array.from({ length: 32 }, (_, i) => [Math.cos((i * Math.PI) / 16), Math.sin((i * Math.PI) / 16)]);

export function placementPaths(overview: NonNullable<ReturnType<typeof placementOverview>>, projection: ScreenProjection, scale: number, roadsVisible: boolean) {
  const at: [number, number] = [0, 0];
  const point = () => `${at[0].toFixed(1)} ${at[1].toFixed(1)}`;
  let roads = '',
    marks = '';
  if (roadsVisible) {
    for (const path of overview.roads) {
      let open = false;
      for (const p of path) {
        if (!projection.project(p.x, p.y, at)) {
          open = false;
          continue;
        }
        roads += (open ? 'L' : 'M') + point();
        open = true;
      }
    }
  }
  for (const { center, radius } of overview.sites) {
    if (!projection.project(center.x, center.y, at)) continue;
    const [x, y] = at;
    if (projection.tilted) {
      // Follow the ground while keeping the short axis readable.
      let path = '';
      for (const [dx, dy] of rim) {
        if (!projection.project(center.x + dx * radius, center.y + dy * radius, at)) {
          path = '';
          break;
        }
        const distance = Math.hypot(at[0] - x, at[1] - y);
        if (distance > 0 && distance < MIN_RADIUS) {
          at[0] = x + ((at[0] - x) * MIN_RADIUS) / distance;
          at[1] = y + ((at[1] - y) * MIN_RADIUS) / distance;
        }
        path += (path ? 'L' : 'M') + point();
      }
      if (path) {
        marks += path + 'Z';
        continue;
      }
    }
    const r = projection.tilted ? MIN_RADIUS : Math.max(MIN_RADIUS, radius * scale);
    marks += `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  }
  return { roads, marks };
}

/** Four paths in the existing map overlay, below the edit guides. */
export function mountPlacementOverview(svg: SVGSVGElement) {
  function stroke(colour: string, width: number) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', colour);
    path.setAttribute('stroke-width', String(width));
    path.setAttribute('stroke-linejoin', 'round');
    path.setAttribute('stroke-linecap', 'round');
    svg.append(path);
    return path;
  }
  const verge = stroke('#302319', 3.5),
    road = stroke('#ffe4a6', 1.7);
  const border = stroke('#341f18', 4.5),
    ring = stroke('#ffcb58', 2.4);
  border.setAttribute('fill', '#ffb638');
  border.setAttribute('fill-opacity', '0.22');
  let overview: ReturnType<typeof placementOverview>;
  return {
    setWorld(world?: World) {
      overview = world && placementOverview(world);
    },
    active: () => !!overview,
    draw(projection: ScreenProjection, scale: number, zoom: number) {
      const opacity = Math.max(0, Math.min(1, (4 - zoom) / 2));
      const paths = overview && placementPaths(overview, projection, scale, opacity > 0);
      for (const path of [verge, road]) {
        path.setAttribute('d', paths?.roads ?? '');
        path.setAttribute('opacity', String(opacity * 0.9));
      }
      for (const path of [border, ring]) path.setAttribute('d', paths?.marks ?? '');
    },
  };
}
