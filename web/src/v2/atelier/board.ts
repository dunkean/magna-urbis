import { cells, insidePlot } from './plotLimit';
import { BOOL_GRID } from '../../gen/geo/bool';
import { locate } from '../../gen/geo/split';
import { heart, named, paintStorey, type StoreyLook } from '../interiors/draw';
import { circulationRoom, displayRoutes, type AccessNode } from './accessGraph';
import { boardEditHints, type BoardMark } from './boardEditHints';
import { roomLabel } from './roomLabels';
import { wallsOf, type Wall } from '../interiors/walls';
import { delta, roomAt, shapeOf, step } from './editGeometry';
import { roofSurfaces as roofsAt } from './roofLayer';
import { circle, has, polygon, rectangle, transform, valid } from './geometry';
import { freeSurface } from './surfaces';
import type { Board, BoardEvents, BoardState, EditTool, Tool } from './tools';
import type { InteriorPlan, Part, Point, Shape } from './types';

const PAPER = '#eee6d4';
const TEAL = '#16776f';
const INK = '#403b31';
const FADED = '#84785f';
const INVALID = '#a34534';
const HOVER = '#476b9f';
const HALO = '#fff9e9';
const UPPER_FLOOR = '#235cabcc';
const HIT_RADIUS = 9;
const DRAG_THRESHOLD = 3;

const HINTS: Record<Tool, readonly [string, string]> = {
  select: ['Click to select. Drag the outline or a corner.', 'Cliquez pour sélectionner. Faites glisser le contour ou un sommet.'],
  rectangle: ['Drag between opposite corners.', 'Tracez entre deux sommets opposés.'],
  circle: ['Drag from the centre to set the radius.', 'Partez du centre pour définir le rayon.'],
  polygon: ['Click to add vertices. Click the first vertex or press Enter to close.', 'Ajoutez des sommets. Cliquez sur le premier ou appuyez sur Entrée pour fermer.'],
  entrance: ['Click to place the entrance.', 'Cliquez pour placer l’entrée.'],
  pickRoom: ['Click a room to select it.', 'Cliquez sur une pièce pour la sélectionner.'],
  room: ['Click to assign a room use.', 'Cliquez pour affecter la fonction à la pièce.'],
  drawWall: ['Drag or click endpoints to draw a wall. Enter or Esc ends the run.', 'Faites glisser ou cliquez aux extrémités du mur. Entrée ou Échap termine le tracé.'],
  split: ['Draw a line through the room.', 'Tracez une ligne à travers la pièce.'],
  merge: ['Drag from one room into the next.', 'Faites glisser d’une pièce à l’autre.'],
  wall: ['Drag a partition to move it.', 'Faites glisser la cloison à déplacer.'],
  door: ['Click a wall to add a door.', 'Cliquez sur un mur pour ajouter une porte.'],
  window: ['Click a wall to add a window.', 'Cliquez sur un mur pour ajouter une fenêtre.'],
  furniture: ['Click to place furniture.', 'Cliquez pour placer un meuble.'],
  stairs: ['Drag from the foot to the top of the stairs.', 'Faites glisser du pied vers le haut de l’escalier.'],
  erase: ['Click an element to erase it.', 'Cliquez sur un élément à effacer.'],
  move: ['Drag an interior element to move it.', 'Faites glisser un élément pour le déplacer.'],
};

type Handle = { ring: number; index: number; at: Point };
type VolumeMove = { shape: Shape; from: Point; to: Point; valid: boolean };
type InteriorMove = NonNullable<ReturnType<ReturnType<typeof boardEditHints>['startMove']>>;
type DragBase = { id: number; pixel: Point; moved: boolean };
type Gesture = DragBase &
  (
    | { kind: 'pan'; centre: Point }
    | { kind: 'select'; hit?: Part; moving?: Part; handle?: Handle; from: Point; preview?: VolumeMove }
    | { kind: 'shape'; tool: 'rectangle' | 'circle'; from: Point; to: Point; preview?: Shape }
    | { kind: 'point'; tool: 'polygon' | 'entrance' }
    | { kind: 'roof'; idAt?: string }
    | { kind: 'edit'; tool: EditTool; from: Point; to: Point; previewMove?: InteriorMove }
  );
type Hover = { raw: Point; at: Point; snapped: boolean };

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const rounded = (p: Point, grid = 1 / BOOL_GRID): Point => ({ x: Math.round(Math.round(p.x / grid) * grid * BOOL_GRID) / BOOL_GRID || 0, y: Math.round(Math.round(p.y / grid) * grid * BOOL_GRID) / BOOL_GRID || 0 });
const rings = (shape: Shape): Point[][] => [shape.outer, ...shape.holes];
const vertices = (shape: Shape): Point[] => rings(shape).flat();
const bounded = (p: Point): boolean => Math.abs(p.x) <= 10_000 && Math.abs(p.y) <= 10_000;
const isDrawing = (tool: Tool): boolean => tool === 'rectangle' || tool === 'circle' || tool === 'polygon' || tool === 'entrance';

function bounds(points: Point[]): { min: Point; max: Point } {
  const min = { x: Infinity, y: Infinity };
  const max = { x: -Infinity, y: -Infinity };
  for (const p of points) {
    min.x = Math.min(min.x, p.x);
    min.y = Math.min(min.y, p.y);
    max.x = Math.max(max.x, p.x);
    max.y = Math.max(max.y, p.y);
  }
  return { min, max };
}

function trace(ctx: CanvasRenderingContext2D, ring: Point[], project: (p: Point) => Point, close = true): void {
  ring.forEach((point, i) => {
    const { x, y } = project(point);
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  if (close && ring.length) ctx.closePath();
}

function metricStep(atLeast: number): number {
  const power = 10 ** Math.floor(Math.log10(atLeast));
  const factor = atLeast / power;
  return power * (factor <= 1 ? 1 : factor <= 2 ? 2 : factor <= 5 ? 5 : 10);
}

function activePlan(state: BoardState | undefined): { plan: InteriorPlan; index: number } | undefined {
  if (!state) return;
  if (state.plan?.storeys[state.level]) return { plan: state.plan, index: state.level };
  const level = state.design.levels[state.level];
  const fixed = level?.fixed ?? level?.layout;
  if (fixed) return { plan: { storeys: [fixed], recipe: 'house', attic: false, fallback: 0, faults: [], culture: state.design.culture }, index: 0 };
}

export function createBoard(canvas: HTMLCanvasElement, events: BoardEvents, look: Pick<StoreyLook, 'bedroomDoorSwing'> = {}): Board {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The drafting board needs a 2D canvas');
  const ctx: CanvasRenderingContext2D = context;
  const view = canvas.ownerDocument.defaultView ?? window;
  const abort = new AbortController();
  const oldTouchAction = canvas.style.touchAction;
  const oldCursor = canvas.style.cursor;
  const oldTabIndex = canvas.getAttribute('tabindex');
  canvas.style.touchAction = 'none';
  if (canvas.tabIndex < 0) canvas.tabIndex = 0;

  let state: BoardState | undefined;
  let width = 0;
  let height = 0;
  let scale = 1;
  let centre = { x: 0, y: 0 };
  let frame: number | undefined;
  let needsFit = true;
  let gesture: Gesture | undefined;
  let draft: Point[] = [];
  let wallStart: Point | undefined;
  let hover: Hover | undefined;
  let space = false;
  let lastHint = '';
  let access: AccessNode[] = [];
  let review = new Set<AccessNode>();
  let renderPlan: ReturnType<typeof activePlan>;
  let editHints: ReturnType<typeof boardEditHints> | undefined;
  let roomLabels: { text: string; privy: boolean; passage: boolean; at: Point; area: number; min: Point; max: Point }[] = [];
  let roofSurfaces: { part: Part; source: string }[] = [];
  let upperWalls: Wall[] = [];
  let wallSnapRings: Point[][] = [];
  let useTextures = false;

  const screen = (p: Point): Point => ({ x: width / 2 + (p.x - centre.x) * scale, y: height / 2 + (p.y - centre.y) * scale });
  const world = (p: Point): Point => ({ x: centre.x + (p.x - width / 2) / scale, y: centre.y + (p.y - height / 2) / scale });
  const parts = (): Part[] => state?.design.levels[state.level]?.parts ?? [];
  const selected = (): Part | undefined => parts().find(part => part.id === state?.selected);
  const localised = (en: string, fr: string): string => (state?.french ? fr : en);
  const metres = (value: number): string => `${value.toLocaleString(localised('en', 'fr'), { maximumFractionDigits: 2 })} m`;
  const sendHint = (message?: string): void => {
    const current = state?.roofMode ? (['Click an exposed roof surface. Shift-click to add or remove it.', 'Cliquez sur une surface de toit exposée. Maj-clic pour ajouter ou retirer une surface.'] as const) : state && HINTS[state.tool];
    const next = message ?? (current ? localised(...current) : '');
    if (next === lastHint) return;
    lastHint = next;
    events.hint(next);
  };
  const invalidHint = (): void => sendHint(localised('Make a closed outline without crossings.', 'Tracez un contour fermé sans croisement.'));

  // Geometry identity is stable between board updates. Leaving the same
  // room, piece or roof highlighted needs no new paint of the storey.
  let hoverTarget: string | Point | Part | Point[] | null | undefined;
  function schedule(): void {
    hoverTarget = undefined;
    if (frame !== undefined || abort.signal.aborted) return;
    frame = view.requestAnimationFrame(paint);
  }

  function fitCamera(outline?: Point[]): void {
    const all = outline ?? state?.design.levels.flatMap(level => level.parts.flatMap(part => part.outer)) ?? [];
    if (!all.length && renderPlan) {
      for (const room of renderPlan.plan.storeys[renderPlan.index].rooms) all.push(...room.outline);
    }
    if (!outline && state?.plot) all.push(...cells(state.plot).flatMap(cell => cell.outer));
    const entrance = state?.design.entrance;
    if (!outline && entrance) all.push(entrance);
    if (!all.length) {
      scale = width / 32;
      centre = { x: 0, y: 0 };
    } else {
      const { min, max } = bounds(all);
      const padding = Math.min(64, width * 0.15, height * 0.15);
      scale = Math.min((width - padding * 2) / Math.max(4, max.x - min.x), (height - padding * 2) / Math.max(4, max.y - min.y), 320);
      centre = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 };
    }
    needsFit = false;
  }

  function grid(): void {
    const from = world({ x: 0, y: 0 });
    const to = world({ x: width, y: height });
    const step = Math.max(0.1, metricStep(13 / scale));
    const major = step * 5;
    const pass = (spacing: number, colour: string): void => {
      ctx.beginPath();
      for (let x = Math.ceil(from.x / spacing) * spacing; x < to.x; x += spacing) {
        const at = Math.round(screen({ x, y: 0 }).x) + 0.5;
        ctx.moveTo(at, 0);
        ctx.lineTo(at, height);
      }
      for (let y = Math.ceil(from.y / spacing) * spacing; y < to.y; y += spacing) {
        const at = Math.round(screen({ x: 0, y }).y) + 0.5;
        ctx.moveTo(0, at);
        ctx.lineTo(width, at);
      }
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1;
      ctx.stroke();
    };
    pass(step, '#77634814');
    pass(major, '#77634824');
  }

  function outline(shape: Shape, stroke: string, weight: number, fill?: string, dash: number[] = []): void {
    ctx.beginPath();
    for (const ring of rings(shape)) trace(ctx, ring, screen);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill('evenodd');
    }
    ctx.lineWidth = weight;
    ctx.strokeStyle = stroke;
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function segment(a: Point, b: Point, colour: string, weight = 1): void {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = colour;
    ctx.lineWidth = weight;
    ctx.stroke();
  }

  function markGeometry(mark: BoardMark, colour: string, fill?: string, dash: number[] = []): void {
    if ('shape' in mark) {
      outline(mark.shape, HALO, 4.5);
      outline(mark.shape, colour, 2.3, fill, dash);
    } else {
      const [a, b] = mark.line.map(screen);
      segment(a, b, HALO, 6);
      ctx.setLineDash(dash);
      segment(a, b, colour, 3);
      ctx.setLineDash([]);
    }
  }

  function movement(from: Point, to: Point, allowed: boolean): void {
    const colour = allowed ? TEAL : INVALID;
    const a = screen(from);
    const b = screen(to);
    const length = distance(a, b);
    ctx.beginPath();
    ctx.arc(a.x, a.y, 4, 0, 2 * Math.PI);
    ctx.fillStyle = HALO;
    ctx.fill();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (length >= 5) {
      const axis = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
      const wing = (side: number) => ({ x: b.x - axis.x * 7 - axis.y * side * 4, y: b.y - axis.y * 7 + axis.x * side * 4 });
      segment(a, b, HALO, 4.5);
      segment(a, b, colour, 1.8);
      segment(wing(-1), b, colour, 2);
      segment(wing(1), b, colour, 2);
    }
    const measure = metres(distance(from, to));
    const label = allowed ? measure : `${localised('Blocked', 'Bloqué')} · ${measure}`;
    const inset = allowed ? 29 : 57;
    const at = length >= 100 ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 13 } : { x: b.x + inset, y: b.y - 15 };
    annotation(label, { x: Math.max(inset, Math.min(width - inset, at.x)), y: Math.max(10, Math.min(height - 10, at.y)) }, colour);
  }

  function annotation(text: string, at: Point, colour = INK): void {
    ctx.font = '500 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PAPER;
    const textWidth = ctx.measureText(text).width;
    ctx.fillRect(at.x - textWidth / 2 - 4, at.y - 7, textWidth + 8, 14);
    ctx.fillStyle = colour;
    ctx.fillText(text, at.x, at.y);
  }

  function dimension(a: Point, b: Point, offset: Point): void {
    const length = distance(a, b);
    if (length * scale < 25) return;
    const start = add(screen(a), offset);
    const end = add(screen(b), offset);
    const tick = { x: 3, y: -4 };
    segment(start, end, FADED);
    segment(subtract(start, tick), add(start, tick), FADED);
    segment(subtract(end, tick), add(end, tick), FADED);
    annotation(metres(length), { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 });
  }

  function dimensions(shape: Shape): void {
    const { min, max } = bounds(shape.outer);
    dimension(min, { x: max.x, y: min.y }, { x: 0, y: -16 });
    dimension({ x: max.x, y: min.y }, max, { x: 21, y: 0 });
  }

  function scaleBar(): void {
    if (width < 125 || height < 55) return;
    const length = metricStep(45 / scale);
    const a = { x: 18, y: height - 19 };
    const b = { x: a.x + length * scale, y: a.y };
    segment(a, b, FADED, 1.5);
    for (const p of [a, b]) segment({ x: p.x, y: p.y - 4 }, { x: p.x, y: p.y + 2 }, FADED);
    annotation(metres(length), { x: (a.x + b.x) / 2, y: a.y - 11 });
  }

  function floorPlan(): void {
    if (!renderPlan) return;
    ctx.save();
    ctx.translate(width / 2 - centre.x * scale, height / 2 - centre.y * scale);
    ctx.scale(scale, scale);
    const detailed = scale >= 12 && useTextures;
    paintStorey(ctx, renderPlan.plan, renderPlan.index, { ...look, floors: detailed || import.meta.env.VITE_ATELIER_PILOT === '1', repeatFloors: !detailed });
    ctx.restore();
  }

  function drawRoomLabels(): void {
    const short: Record<string, string> = state?.french
      ? { 'Salle de classe': 'Classe', 'Salle d’étude': 'Étude', 'Salle commune': 'Salon', Laboratoire: 'Labo', Bibliothèque: 'Biblio.', Réfectoire: 'Réfect.', Infirmerie: 'Inf.', Chambre: 'Ch.', Réserve: 'Rés.' }
      : { Classroom: 'Class', 'Study room': 'Study', 'Common room': 'Lounge', Laboratory: 'Lab', Library: 'Lib.', Refectory: 'Dining', Infirmary: 'Ward', Bedroom: 'Bed' };
    const overview = roomLabels.length >= 12 && scale < 10;
    const occupied: { x: number; y: number; w: number; h: number }[] = [];
    // Give small rooms priority over redundant labels in adjoining galleries.
    for (const label of roomLabels) {
      if (overview && label.passage) continue;
      const at = screen(label.at);
      if (at.x < 0 || at.x > width || at.y < 0 || at.y > height || (!label.privy && label.area * scale * scale < 450)) continue;
      const fontSize = overview ? 9 : Math.min(14, Math.max(10, scale * 0.43));
      ctx.font = `600 ${fontSize}px Georgia, serif`;
      const w = (label.max.x - label.min.x) * scale,
        h = (label.max.y - label.min.y) * scale;
      const available = Math.min(Math.max(w, h), Math.sqrt(label.area) * scale * 1.5) - 5;
      const text = ctx.measureText(label.text).width > available ? (label.privy ? 'WC' : (short[label.text] ?? label.text)) : label.text;
      const span = ctx.measureText(text).width;
      if (!label.privy && (span > available || Math.min(w, h) < fontSize + 2)) continue;
      const vertical = !label.privy && span > w - 5;
      const halfW = (vertical ? fontSize : span) / 2 + 2;
      const halfH = (vertical ? span : fontSize) / 2 + 2;
      if (occupied.some(b => Math.abs(b.x - at.x) < b.w + halfW && Math.abs(b.y - at.y) < b.h + halfH)) continue;
      occupied.push({ ...at, w: halfW, h: halfH });
      ctx.save();
      ctx.translate(at.x, at.y);
      if (vertical) ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#fff6e3d9';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeText(text, 0, 0);
      ctx.fillStyle = INK;
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
  }

  function drawUpperFloor(): void {
    if (!state?.ghostAbove) return;
    const above = state.design.levels[state.level + 1];
    for (const part of above?.parts ?? []) outline(part, UPPER_FLOOR, 1.8, '#4285d412', [7, 5]);
    ctx.setLineDash([5, 5]);
    for (const wall of upperWalls) {
      if (!wall.outer || !above?.parts.length) segment(screen(wall.a), screen(wall.b), UPPER_FLOOR, 1.5);
    }
    ctx.setLineDash([]);
  }

  function drawRoofs(): void {
    const chosen = new Set(state?.roofSelection);
    const pointed = !space && !gesture && hover ? hitRoof(hover.raw) : undefined;
    for (const { part, source } of roofSurfaces) {
      if (!chosen.has(source)) outline(part, '#756550', 1.25, '#bb936632');
    }
    for (const { part, source } of roofSurfaces) {
      if (chosen.has(source)) outline(part, TEAL, 2.5, '#16776f3b');
      if (pointed === source) markGeometry({ shape: part }, chosen.has(source) ? TEAL : HOVER, '#476b9f25', [5, 3]);
    }
  }

  function handles(shape: Shape): void {
    for (const at of vertices(shape)) {
      const p = screen(at);
      ctx.fillStyle = PAPER;
      ctx.strokeStyle = TEAL;
      ctx.lineWidth = 1.25;
      ctx.fillRect(p.x - 3.5, p.y - 3.5, 7, 7);
      ctx.strokeRect(p.x - 3.5, p.y - 3.5, 7, 7);
    }
  }

  function entranceMark(at: Point, preview = false): void {
    const p = screen(at);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = preview ? PAPER : INVALID;
    ctx.strokeStyle = INVALID;
    ctx.lineWidth = 1.5;
    ctx.fillRect(-4, -4, 8, 8);
    ctx.strokeRect(-4, -4, 8, 8);
    ctx.restore();
  }

  function wallPreview(from: Point, to?: Point): void {
    const a = screen(from);
    if (to && distance(from, to) > 0) {
      ctx.setLineDash([6, 4]);
      segment(a, screen(to), TEAL, 2);
      ctx.setLineDash([]);
      dimension(from, to, { x: 0, y: -10 });
    }
    ctx.fillStyle = TEAL;
    ctx.fillRect(a.x - 3, a.y - 3, 6, 6);
  }

  function drawPreview(): void {
    if (gesture?.kind === 'shape' && gesture.preview) {
      const blocked = state?.plot && !insidePlot([gesture.preview], state.plot);
      outline(gesture.preview, blocked ? INVALID : TEAL, 1.6, blocked ? '#a3453430' : '#16776f19', [5, 3]);
      if (gesture.tool === 'rectangle') dimensions(gesture.preview);
      else dimension(gesture.from, gesture.to, { x: 0, y: -8 });
    }
    if (gesture?.kind === 'edit' && gesture.moved) {
      const { tool, from, to } = gesture;
      if (tool === 'drawWall') wallPreview(from, to);
      else if (tool === 'room' && from.x !== to.x && from.y !== to.y && bounded(from) && bounded(to)) {
        const shape = shapeFrom('rectangle', from, to);
        if (shape) outline(shape, TEAL, 1.6, '#16776f19', [5, 3]);
      } else if (tool === 'wall' || tool === 'move') {
        const change = gesture.previewMove?.(to);
        if (change) {
          markGeometry(change.origin.mark, FADED, undefined, [4, 4]);
          markGeometry(change.destination.mark, change.valid ? TEAL : INVALID, change.valid ? '#16776f35' : '#a3453430', change.valid ? [] : [5, 3]);
          movement(change.origin.anchor, change.destination.anchor, change.valid);
        } else movement(from, to, false);
      } else if (tool === 'split' || tool === 'merge' || tool === 'stairs') {
        ctx.setLineDash([6, 4]);
        segment(screen(from), screen(to), TEAL, 1.6);
        ctx.setLineDash([]);
        dimension(from, to, { x: 0, y: -9 });
      }
    } else if (state?.tool === 'drawWall' && wallStart) wallPreview(wallStart, hover?.at);
    if (state?.tool === 'polygon' && draft.length) {
      ctx.beginPath();
      trace(ctx, draft, screen, false);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = TEAL;
      ctx.stroke();
      handles({ outer: draft, holes: [] });
      if (hover) {
        const to = distance(draft[0], hover.at) * scale < HIT_RADIUS && draft.length >= 3 ? draft[0] : hover.at;
        ctx.setLineDash([5, 3]);
        segment(screen(draft[draft.length - 1]), screen(to), TEAL, 1.4);
        ctx.setLineDash([]);
        dimension(draft[draft.length - 1], to, { x: 0, y: -8 });
      }
    }
    if (state?.tool === 'entrance' && hover) entranceMark(hover.at, true);
    if (hover?.snapped && state?.tool !== 'select' && state?.tool !== 'entrance') {
      const p = screen(hover.at);
      segment({ x: p.x - 5, y: p.y }, { x: p.x + 5, y: p.y }, TEAL);
      segment({ x: p.x, y: p.y - 5 }, { x: p.x, y: p.y + 5 }, TEAL);
    }
  }

  function drawHover(): void {
    if (!state || !hover || space || gesture?.kind === 'pan' || gesture?.moved) return;
    if (state.tool === 'select') {
      const current = selected();
      const handle = handleAt(hover.raw, current);
      if (handle) {
        const p = screen(handle.at);
        ctx.fillStyle = TEAL;
        ctx.strokeStyle = HALO;
        ctx.lineWidth = 2;
        ctx.fillRect(p.x - 6, p.y - 6, 12, 12);
        ctx.strokeRect(p.x - 6, p.y - 6, 12, 12);
      } else {
        const hit = hitAt(hover.raw);
        if (hit && hit !== current) markGeometry({ shape: hit }, HOVER, '#476b9f22', [5, 3]);
      }
    } else if (state.tool !== 'rectangle' && state.tool !== 'circle' && state.tool !== 'polygon' && state.tool !== 'entrance') {
      const mark = editHints?.hover(state.tool, hover.raw, state.doorWidth);
      if (mark && 'line' in mark && mark.threshold !== undefined) {
        const [a, b] = mark.line.map(screen);
        segment(a, b, PAPER, 10);
        segment(a, b, mark.threshold ? TEAL : INVALID, 6);
      } else if (mark) markGeometry(mark, state.tool === 'erase' ? INVALID : HOVER, state.tool === 'erase' ? '#a3453422' : '#476b9f16', [5, 3]);
    }
  }

  function paint(): void {
    frame = undefined;
    const box = canvas.getBoundingClientRect();
    if (box.width > 0 && box.height > 0 && (box.width < width * 0.8 || box.height < height * 0.8)) needsFit = true;
    width = box.width;
    height = box.height;
    if (!width || !height) return;
    if (needsFit) fitCamera();
    const dpr = view.devicePixelRatio || 1;
    const pixelsWide = Math.max(1, Math.round(width * dpr));
    const pixelsHigh = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
    if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
    ctx.setTransform(pixelsWide / width, 0, 0, pixelsHigh / height, 0, 0);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, width, height);
    grid();
    if (state?.plot) {
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      for (const cell of cells(state.plot)) for (const ring of rings(cell)) trace(ctx, ring, screen);
      ctx.fillStyle = '#58432c36';
      ctx.fill('evenodd');
      for (const cell of cells(state.plot)) outline(cell, TEAL, 2, undefined, [8, 4]);
    }

    if (state?.roofMode) {
      for (const part of parts()) outline(part, '#84785f85', 1, '#84785f14', [5, 4]);
      drawUpperFloor();
      drawRoofs();
      scaleBar();
      return;
    }

    const below = (state?.level ?? 0) - 1;
    for (const part of state?.design.levels[below]?.parts ?? []) outline(part, '#84785f73', 1, undefined, [4, 5]);
    const moving = gesture?.kind === 'select' ? gesture : undefined;
    const current = moving?.moved && moving.moving ? moving.moving : state?.journey ? undefined : selected();
    floorPlan();
    for (const part of parts()) {
      if (part !== current) outline(part, '#706254', 1.25, renderPlan ? undefined : '#fffaf253');
    }
    drawUpperFloor();
    if (current) {
      const preview = moving?.preview;
      if (preview) {
        let placed: Shape[] = [];
        try {
          if (preview.valid)
            placed = freeSurface(
              preview.shape,
              parts().filter(part => part.id !== current.id),
            );
          if (state?.plot && !insidePlot(placed, state.plot)) placed = [];
        } catch {
          // A contour that cannot be clipped is shown as blocked.
        }
        markGeometry({ shape: current }, FADED, undefined, [4, 4]);
        if (placed.length) {
          for (const shape of placed) markGeometry({ shape }, TEAL, '#16776f30');
        } else {
          markGeometry({ shape: preview.shape }, INVALID, '#a3453430', [5, 3]);
        }
        movement(preview.from, preview.to, placed.length > 0);
      } else {
        markGeometry({ shape: current }, TEAL, renderPlan ? '#16776f0d' : '#16776f22');
        if (state?.tool === 'select') {
          dimensions(current);
          handles(current);
        }
      }
    }
    const room = renderPlan && state?.selectedRoom !== undefined ? renderPlan.plan.storeys[renderPlan.index].rooms[state.selectedRoom] : undefined;
    if (room) outline(shapeOf(room.outline), TEAL, 2.75, '#16776f33');
    if (renderPlan && access.length) {
      const s = renderPlan.plan.storeys[renderPlan.index];
      const pilot = import.meta.env.VITE_ATELIER_PILOT === '1' && s.pilotAccess;
      const route = new Set<AccessNode>(state?.journey?.rooms);
      if (!state?.journey) for (let n = access[state?.selectedRoom ?? -1]; n; n = n.parent!) route.add(n);
      for (const n of access) {
        if (pilot && review.has(n)) {
          outline(shapeOf(n.room.outline), INVALID, 2.5, '#d9543778', [5, 3]);
          continue;
        }
        if (pilot && route.has(n)) {
          outline(shapeOf(n.room.outline), TEAL, 2.5, '#00857588');
          continue;
        }
        if (!circulationRoom(n.room) && !(pilot && n.shared)) continue;
        const connected = Number.isFinite(n.depth);
        outline(shapeOf(n.room.outline), connected ? TEAL : INVALID, 1, connected ? (route.has(n) ? '#008575a6' : pilot && route.size ? '#1f9f8720' : '#1f9f8760') : '#e5533994');
      }
      for (const d of s.doors) {
        if (d.front) {
          entranceMark(d.at);
          continue;
        }
        const [a, b] = d.rooms;
        if (!pilot && (b === null || ![a, b].some(i => circulationRoom(access[i].room)))) continue;
        if (b === null && !d.pilotCourt && !state?.journey?.doors.has(d)) continue;
        const p = screen(d.at);
        const focus = state?.journey ? state.journey.doors.has(d) : route.has(access[a]) && (b === null ? access[a].entry === d : route.has(access[b]));
        const clear = pilot ? !review.has(access[a]) && (b === null || !review.has(access[b])) : b !== null && Number.isFinite(access[a].depth) && Number.isFinite(access[b].depth);
        ctx.beginPath();
        ctx.arc(p.x, p.y, focus ? 5 : 3, 0, 2 * Math.PI);
        ctx.fillStyle = focus ? '#ffbc42' : clear ? TEAL : INVALID;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = PAPER;
        ctx.stroke();
      }
    }
    drawRoomLabels();
    for (const shape of state?.blockedAddition ?? []) outline(shape, INVALID, 2.5, '#d954373d', [7, 4]);
    if (state?.freeThreshold) {
      const { at, along, width } = state.freeThreshold;
      const start = screen(step(at, along, -width / 2));
      const end = screen(step(at, along, width / 2));
      segment(start, end, PAPER, 10);
      segment(start, end, TEAL, 6);
    }
    for (const d of state?.changedDoors ?? []) {
      const p = screen(d.at);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, 2 * Math.PI);
      ctx.fillStyle = '#ffcb62';
      ctx.fill();
      ctx.strokeStyle = '#493820';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    const item = room && renderPlan && state?.selectedItem !== undefined ? renderPlan.plan.storeys[renderPlan.index].furniture?.[state.selectedItem] : undefined;
    if (item) outline(shapeOf(item.outline), '#aa4b14', 2.5, '#ffc45c55');
    if (state?.design.entrance && state.level === (state.design.basements ?? 0)) {
      const door = renderPlan?.plan.storeys[state.level]?.doors.find(d => d.front);
      entranceMark(door?.at ?? state.design.entrance);
    }
    drawHover();
    drawPreview();
    scaleBar();
  }

  function pixel(event: MouseEvent): Point {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  function snapped(at: Point, bypass: boolean, ignored?: Part): Point {
    if (bypass || !state) return rounded(at);
    let best: Point | undefined;
    let closest = HIT_RADIUS / scale;
    const consider = (candidate: Point): void => {
      const d = distance(at, candidate);
      if (d >= closest) return;
      closest = d;
      best = candidate;
    };
    if (draft.length) consider(draft[0]);
    for (const part of parts())
      if (part !== ignored) {
        for (const p of vertices(part)) consider(p);
      }
    if (best) return rounded(best);
    return rounded(at, state.snap || 1 / BOOL_GRID);
  }

  function snappedWall(at: Point, bypass: boolean): Point {
    if (bypass || !state) return rounded(at);
    let bestVertex: Point | undefined;
    let vertexDistance = Math.min(7 / scale, 0.4);
    let bestEdge: Point | undefined;
    let edgeDistance = Math.min(HIT_RADIUS / scale, 0.5);
    for (const ring of wallSnapRings) {
      for (const vertex of ring) {
        const d = distance(at, vertex);
        if (d >= vertexDistance) continue;
        bestVertex = vertex;
        vertexDistance = d;
      }
      const { edge, t, d } = locate(ring, at);
      if (edge < 0 || d >= edgeDistance) continue;
      const a = ring[edge];
      bestEdge = step(a, delta(ring[(edge + 1) % ring.length], a), t);
      edgeDistance = d;
    }
    return bestVertex ?? bestEdge ?? rounded(at, state.snap || 1 / BOOL_GRID);
  }

  function handleAt(at: Point, part?: Part): Handle | undefined {
    if (!part) return;
    let best: Handle | undefined;
    let closest = HIT_RADIUS / scale;
    rings(part).forEach((ring, ringIndex) =>
      ring.forEach((p, index) => {
        const d = distance(at, p);
        if (d >= closest) return;
        best = { ring: ringIndex, index, at: p };
        closest = d;
      }),
    );
    return best;
  }

  function hitAt(at: Point): Part | undefined {
    const currentParts = parts();
    for (let i = currentParts.length - 1; i >= 0; i--) {
      if (has(currentParts[i], at)) return currentParts[i];
    }
    let closest = 5 / scale;
    let hit: Part | undefined;
    for (const part of currentParts) {
      for (const ring of rings(part)) {
        const { d } = locate(ring, at);
        if (d < closest || (d === closest && part.id === state?.selected)) {
          hit = part;
          closest = d;
        }
      }
    }
    return hit;
  }

  function hitRoof(at: Point): string | undefined {
    for (let i = roofSurfaces.length - 1; i >= 0; i--) {
      const { part, source } = roofSurfaces[i];
      if (has(part, at)) return source;
    }
  }

  function shapeFrom(tool: 'rectangle' | 'circle', from: Point, to: Point): Shape | undefined {
    try {
      return tool === 'rectangle' ? rectangle(from, to) : circle(from, distance(from, to));
    } catch {
      return undefined;
    }
  }

  function moveSelection(drag: Extract<Gesture, { kind: 'select' }>, to: Point, bypass: boolean): VolumeMove | undefined {
    const part = drag.moving;
    if (!part) return;
    const delta = subtract(to, drag.from);
    if (!drag.handle) {
      const anchor = part.outer.reduce((best, p) => (distance(p, drag.from) < distance(best, drag.from) ? p : best));
      const destination = snapped(add(anchor, delta), bypass, part);
      try {
        return { shape: transform(part, subtract(destination, anchor)), from: anchor, to: destination, valid: true };
      } catch {
        const by = subtract(destination, anchor);
        const translate = (ring: Point[]) => ring.map(point => add(point, by));
        return { shape: { outer: translate(part.outer), holes: part.holes.map(translate) }, from: anchor, to: destination, valid: false };
      }
    }
    const handle = drag.handle;
    const at = snapped(add(handle.at, delta), bypass, part);
    const next = rings(part).map((ring, i) => ring.map((p, j) => (i === handle.ring && j === handle.index ? at : p)));
    const shape = { outer: next[0], holes: next.slice(1) };
    return { shape, from: handle.at, to: at, valid: valid(shape) };
  }

  function setCursor(raw?: Point): void {
    if (gesture?.kind === 'pan' || (gesture?.kind === 'select' && gesture.moved && gesture.moving) || (gesture?.kind === 'edit' && gesture.previewMove && gesture.moved)) canvas.style.cursor = 'grabbing';
    else if (space) canvas.style.cursor = 'grab';
    else if (state?.roofMode) canvas.style.cursor = raw && hitRoof(raw) ? 'pointer' : 'default';
    else if (state?.tool === 'pickRoom') canvas.style.cursor = raw && renderPlan && roomAt(renderPlan.plan.storeys[renderPlan.index].rooms, raw) >= 0 ? 'pointer' : 'default';
    else if (state?.tool === 'select') canvas.style.cursor = raw && handleAt(raw, selected()) ? 'move' : raw && hitAt(raw) ? 'pointer' : 'default';
    else if (state?.tool === 'move' || state?.tool === 'wall') canvas.style.cursor = raw && editHints?.hover(state.tool, raw) ? 'grab' : 'crosshair';
    else canvas.style.cursor = 'crosshair';
  }

  function down(event: PointerEvent): void {
    if (!state || gesture || event.button > 2 || !width || !height) return;
    const at = pixel(event);
    const raw = world(at);
    const base = { id: event.pointerId, pixel: at, moved: false };
    const tool = state.tool;
    if (space || event.button !== 0) {
      gesture = { ...base, kind: 'pan', centre };
    } else if (state.roofMode) {
      gesture = { ...base, kind: 'roof', idAt: hitRoof(raw) };
    } else if (tool === 'select') {
      const current = selected();
      const handle = handleAt(raw, current);
      const hit = handle ? current : hitAt(raw);
      gesture = { ...base, kind: 'select', hit, moving: hit, handle, from: raw };
    } else if (tool === 'rectangle' || tool === 'circle') {
      const start = snapped(raw, event.altKey);
      gesture = { ...base, kind: 'shape', tool, from: start, to: start };
    } else if (tool === 'polygon' || tool === 'entrance') {
      gesture = { ...base, kind: 'point', tool };
    } else {
      const start = tool === 'drawWall' ? snappedWall(raw, event.altKey) : raw;
      const previewMove = tool === 'move' || tool === 'wall' ? editHints?.startMove(tool, raw) : undefined;
      gesture = { ...base, kind: 'edit', tool, from: start, to: start, previewMove };
    }
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    sendHint();
    setCursor(raw);
    schedule();
  }

  function advance(event: PointerEvent): Hover {
    const p = pixel(event);
    const drag = gesture?.id === event.pointerId ? gesture : undefined;
    if (drag) {
      drag.moved ||= distance(p, drag.pixel) >= DRAG_THRESHOLD;
      if (drag.kind === 'pan') {
        const delta = subtract(p, drag.pixel);
        centre = { x: drag.centre.x - delta.x / scale, y: drag.centre.y - delta.y / scale };
      }
    }
    const raw = world(p);
    let at = raw;
    if (state && !state.roofMode && drag?.kind !== 'pan') {
      if (state.tool === 'drawWall') at = snappedWall(raw, event.altKey);
      else if (isDrawing(state.tool)) at = snapped(raw, event.altKey);
    }
    if (drag?.kind === 'shape') {
      drag.to = at;
      drag.preview = drag.moved ? shapeFrom(drag.tool, drag.from, at) : undefined;
    }
    if (drag?.kind === 'select' && drag.moved) drag.preview = moveSelection(drag, raw, event.altKey);
    if (drag?.kind === 'edit') drag.to = drag.tool === 'drawWall' ? at : raw;
    return { raw, at, snapped: !event.altKey && distance(raw, at) * scale >= 0.5 && distance(raw, at) * scale <= HIT_RADIUS };
  }

  function closePolygon(): void {
    if (draft.length < 3) return;
    let shape: Shape;
    try {
      shape = polygon(draft);
    } catch {
      invalidHint();
      return;
    }
    draft = [];
    events.draw(shape);
    sendHint();
    schedule();
  }

  function move(event: PointerEvent): void {
    if (!state || (gesture && gesture.id !== event.pointerId)) return;
    hover = advance(event);
    if (!gesture) sendHint();
    if (!gesture && !space && !draft.length && !wallStart && (state.roofMode || state.tool === 'select' || state.tool === 'pickRoom')) {
      const raw = hover.raw;
      let target: typeof hoverTarget;
      if (state.roofMode) {
        target = hitRoof(raw) ?? null;
        canvas.style.cursor = target ? 'pointer' : 'default';
      } else if (state.tool === 'select') {
        const handle = handleAt(raw, selected());
        target = handle?.at ?? hitAt(raw) ?? null;
        canvas.style.cursor = handle ? 'move' : target ? 'pointer' : 'default';
      } else {
        const mark = editHints?.hover('pickRoom', raw);
        target = mark && 'shape' in mark ? mark.shape.outer : null;
        setCursor(raw);
      }
      if (target === hoverTarget) return;
      schedule();
      hoverTarget = target;
    } else {
      setCursor(hover.raw);
      schedule();
    }
  }

  function release(event: PointerEvent): void {
    const drag = gesture;
    if (!drag || drag.id !== event.pointerId) return;
    const at = advance(event);
    gesture = undefined;
    if (canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
    hover = event.pointerType === 'touch' ? undefined : at;
    setCursor(hover?.raw);
    if (drag.kind === 'roof') {
      if (!drag.moved) events.select(drag.idAt, event.shiftKey || event.ctrlKey || event.metaKey);
    } else if (drag.kind === 'select') {
      if (!drag.moved) events.select(drag.hit?.id);
      else if (drag.moving && drag.preview?.valid) events.change(drag.moving.id, drag.preview.shape);
      else if (drag.moving) invalidHint();
    } else if (drag.kind === 'shape' && drag.moved) {
      if (drag.preview) events.draw(drag.preview);
      else invalidHint();
    } else if (drag.kind === 'point' && !drag.moved && bounded(at.at)) {
      if (drag.tool === 'entrance') events.entrance(at.at);
      else if (draft.length >= 3 && distance(at.raw, draft[0]) * scale <= HIT_RADIUS) closePolygon();
      else if (!draft.length || distance(draft[draft.length - 1], at.at) * scale >= DRAG_THRESHOLD) draft.push(at.at);
    } else if (drag.kind === 'edit') {
      if (drag.tool === 'drawWall') {
        const from = drag.moved ? drag.from : wallStart;
        if (!from) wallStart = drag.to;
        else if (distance(from, drag.to) > 0 && events.edit(drag.tool, from, drag.to) !== false) wallStart = drag.to;
      } else if (drag.tool !== 'pickRoom' || !drag.moved) events.edit(drag.tool, drag.from, drag.to);
    }
    schedule();
  }

  function cancel(): void {
    const drag = gesture;
    gesture = undefined;
    if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
    draft = [];
    wallStart = undefined;
    hover = undefined;
    setCursor();
    sendHint();
    schedule();
  }

  function wheel(event: WheelEvent): void {
    if (!state || gesture || !width || !height) return;
    const at = pixel(event);
    const anchor = world(at);
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
    scale = Math.min(320, Math.max(0.01, scale * Math.exp(-event.deltaY * units * 0.0014)));
    centre = add(centre, subtract(anchor, world(at)));
    hover = undefined;
    event.preventDefault();
    schedule();
  }

  function keyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      const active = gesture || draft.length || wallStart;
      cancel();
      if (active) {
        event.preventDefault();
        event.stopPropagation();
      }
    } else if (event.key === 'Enter' && state?.tool === 'polygon' && draft.length >= 3) {
      event.preventDefault();
      event.stopPropagation();
      closePolygon();
    } else if (event.key === 'Enter' && state?.tool === 'drawWall' && wallStart) {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    } else if (event.code === 'Space') {
      space = true;
      setCursor();
      schedule();
      event.preventDefault();
    }
  }

  const signal = abort.signal;
  canvas.addEventListener('pointerdown', down, { signal });
  canvas.addEventListener('pointermove', move, { signal });
  canvas.addEventListener('pointerup', release, { signal });
  canvas.addEventListener(
    'pointercancel',
    e => {
      if (gesture?.id === e.pointerId) cancel();
    },
    { signal },
  );
  canvas.addEventListener(
    'lostpointercapture',
    e => {
      if (gesture?.id === e.pointerId) cancel();
    },
    { signal },
  );
  canvas.addEventListener(
    'pointerleave',
    () => {
      if (gesture) return;
      hover = undefined;
      setCursor();
      schedule();
    },
    { signal },
  );
  canvas.addEventListener(
    'dblclick',
    event => {
      if (state?.tool !== 'polygon' || !draft.length) return;
      event.preventDefault();
      closePolygon();
    },
    { signal },
  );
  canvas.addEventListener('contextmenu', event => event.preventDefault(), { signal });
  canvas.addEventListener('wheel', wheel, { signal, passive: false });
  canvas.addEventListener('keydown', keyDown, { signal });
  canvas.addEventListener(
    'keyup',
    event => {
      if (event.code !== 'Space') return;
      space = false;
      setCursor(hover?.raw);
      schedule();
      event.preventDefault();
    },
    { signal },
  );
  canvas.addEventListener(
    'blur',
    () => {
      space = false;
      setCursor();
      schedule();
    },
    { signal },
  );
  view.addEventListener('resize', schedule, { signal });
  const resize = new ResizeObserver(schedule);
  resize.observe(canvas);
  schedule();

  return {
    update(next) {
      if (!state) needsFit = true;
      const interrupted = state && (state.level !== next.level || state.tool !== next.tool || state.selected !== next.selected || state.roofMode !== next.roofMode);
      if (state?.plan !== next.plan || state?.level !== next.level) {
        editHints = next.plan?.storeys[next.level] ? boardEditHints(next.plan, next.level) : undefined;
      }
      state = next;
      if (interrupted) cancel();
      renderPlan = activePlan(next);
      const routes = renderPlan && next.access ? displayRoutes(renderPlan.plan, next.design.basements) : undefined;
      access = routes && renderPlan ? routes.floors[renderPlan.index] : [];
      review = routes?.review ?? new Set();
      roomLabels = [];
      useTextures = false;
      const currentLevel = next.design.levels[next.level];
      const upperLevel = next.design.levels[next.level + 1];
      const upperPlan = next.plan?.storeys[next.level + 1] ?? upperLevel?.fixed ?? upperLevel?.layout;
      upperWalls = upperPlan && next.ghostAbove ? wallsOf(upperPlan) : [];
      roofSurfaces = [];
      if (currentLevel && next.roofMode) {
        roofSurfaces = roofsAt(next.design, next.level).map(part => ({ part, source: part.id }));
      }
      wallSnapRings = (currentLevel?.looseWalls ?? []).map(({ a, b }) => [a, b]);
      if (renderPlan) {
        const { plan, index } = renderPlan;
        const storey = plan.storeys[index];
        wallSnapRings.push(...storey.rooms.map(room => room.outline));
        let textureArea = 0;
        for (const room of storey.rooms) {
          const { min, max } = bounds(room.outline);
          // Rotated floor textures can fill the diagonal of the room's bounding box.
          textureArea += (max.x - min.x) ** 2 + (max.y - min.y) ** 2;
        }
        useTextures = textureArea < 1500;
        if (next.labels)
          roomLabels = named(storey)
            .map(room => ({ text: roomLabel(plan, room, next.french), privy: room.kind === 'privy', passage: room.kind === 'passage', at: heart(room.outline), area: room.area, ...bounds(room.outline) }))
            .sort((a, b) => Number(b.privy) - Number(a.privy) || Number(a.passage) - Number(b.passage) || a.area - b.area);
      }
      sendHint();
      setCursor(hover?.raw);
      schedule();
    },
    fit(outline) {
      if (outline?.length) fitCamera(outline);
      else needsFit = true;
      schedule();
    },
    cancel,
    destroy() {
      abort.abort();
      resize.disconnect();
      if (frame !== undefined) view.cancelAnimationFrame(frame);
      if (gesture && canvas.hasPointerCapture(gesture.id)) canvas.releasePointerCapture(gesture.id);
      canvas.style.touchAction = oldTouchAction;
      canvas.style.cursor = oldCursor;
      if (oldTabIndex === null) canvas.removeAttribute('tabindex');
      else canvas.setAttribute('tabindex', oldTabIndex);
    },
  };
}
