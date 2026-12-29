/** Pure view math shared by the canvas renderer and the viewer. */
export interface View {
  cx: number;
  cy: number;
  /** CSS pixels per meter */ scale: number;
  /** Tilt of the camera in radians: 0 or absent looks straight down (the 2D map). See render/world/camera.ts. */
  pitch?: number;
  /** Compass direction at the top of the screen, in radians clockwise from north; 0 or absent: north. */
  yaw?: number;
  /** A free eye (walking, flying): its altitude in metres as drawn, standing over (cx, cy), which is then the eye's
   * place rather than the ground point looked at; `pitch` may then look past the horizon. Absent: the orbit camera. */
  eye?: number;
  /** Walking a storey: clearance to its walls is independent of altitude above the street. */
  indoor?: boolean;
  /** Vertical field of view (radians) of a picture taken from straight above the centre: the ground stays a plan at one
   * scale and only what stands on it leans outwards. For a readback (v2/mapRenderer.ts exportStanding), never a camera of the viewer. */
  lens?: number;
  /** A plan view composed as a tilted one of pitch 0, for what stands on the ground (v2/display/composedView.ts posed): never set by the viewer. */
  standing?: boolean;
}
export interface Rect4 {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** CSS pixels per metre: enough to frame encounter areas on large displays. */
export const MAX_SCALE = 128;

export function viewRect(v: View, w: number, h: number, pad = 0): Rect4 {
  const hw = w / (2 * v.scale) + pad,
    hh = h / (2 * v.scale) + pad;
  return { minX: v.cx - hw, minY: v.cy - hh, maxX: v.cx + hw, maxY: v.cy + hh };
}
export const worldToScreen = (v: View, w: number, h: number, x: number, y: number): [number, number] => [(x - v.cx) * v.scale + w / 2, (y - v.cy) * v.scale + h / 2];
export const screenToWorld = (v: View, w: number, h: number, sx: number, sy: number): [number, number] => [(sx - w / 2) / v.scale + v.cx, (sy - h / 2) / v.scale + v.cy];

function fitScale(mapSize: number, w: number, h: number, bounds?: Rect4): number {
  const width = bounds ? bounds.maxX - bounds.minX : mapSize;
  const height = bounds ? bounds.maxY - bounds.minY : mapSize;
  return Math.min(Math.max(1, w - 24) / width, Math.max(1, h - 24) / height);
}
export function fitView(mapSize: number, w: number, h: number, bounds?: Rect4): View {
  return { cx: mapSize / 2, cy: mapSize / 2, scale: fitScale(mapSize, w, h, bounds) };
}
/** Keep scale in range and the view center inside the map. */
export function clampView(v: View, mapSize: number, w: number, h: number, maxScale = MAX_SCALE, bounds?: Rect4): View {
  // Zooming out stops a little past the whole-map view: further out the map is a speck with nothing to read.
  const scale = Math.max(fitScale(mapSize, w, h, bounds) * 0.8, Math.min(maxScale, v.scale));
  // A map narrower than the view stays whole on screen: wheel steps past the zoom limit used to keep shifting the
  // centre around the cursor, sliding the map out of view.
  const axis = (c: number, px: number, min = 0, max = mapSize): number => {
    const slack = (px / scale - (max - min)) / 2;
    return slack > 0 ? Math.max(mapSize / 2 - slack, Math.min(mapSize / 2 + slack, c)) : Math.max(min, Math.min(max, c));
  };
  return { cx: axis(v.cx, w, bounds?.minX, bounds?.maxX), cy: axis(v.cy, h, bounds?.minY, bounds?.maxY), scale };
}
/** Zoom by `factor`, keeping the world point under screen (sx, sy) fixed. */
export function zoomAt(v: View, factor: number, sx: number, sy: number, w: number, h: number): View {
  const [wx, wy] = screenToWorld(v, w, h, sx, sy);
  const scale = v.scale * factor;
  return { scale, cx: wx - (sx - w / 2) / scale, cy: wy - (sy - h / 2) / scale };
}
export function panBy(v: View, dxPx: number, dyPx: number): View {
  return { ...v, cx: v.cx - dxPx / v.scale, cy: v.cy - dyPx / v.scale };
}
