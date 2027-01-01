/** State of the editor beside the document: what is selected, which tool and view are active, what is being computed. */
import type { RoofMode } from '../../../render/roofMode';
import { fr } from '../catalogue';
import type { explainBlocked } from '../joinAccess';
import type { JoinReview, Journey } from '../joinReview';
import type { createScene } from '../scene';
import type { Drawing } from '../surfaces';
import type { EditOptions, Tool } from '../tools';
import type { AnnexUse, Design, InteriorPlan, Point } from '../types';

export type WorkshopDetail = RoofMode | 'editing';

interface EditorState {
  /** Changes with the document: a computation started on an older one is dropped. */
  revision: number;
  planRevision: number;
  plan?: InteriorPlan;
  busy: boolean;
  proposing: boolean;
  joining: boolean;
  lastJoin?: JoinReview;
  /** An addition that blocks an access, until the user decides. */
  pendingJoin?: { report: JoinReview; keep: () => void; advice: ReturnType<typeof explainBlocked> };
  /** The version last saved, applied to the map or opened untouched. None after a reload with unsaved work. */
  savedDesign?: Design;

  tool: Tool;
  options: EditOptions;
  operation: Drawing;
  annexTool: boolean;
  annexUse: AnnexUse;
  facadeCount: number;
  wholeFacade: boolean;
  snap: number;

  layout: boolean;
  roofMode: boolean;
  roofSelection: string[];
  selectedRoom?: number;
  selectedItem?: number;
  routeStart: string;
  inspectedJourney?: Journey;

  detail: WorkshopDetail;
  cut: boolean;
  labels: boolean;
  showAccess: boolean;
  ghostAbove: boolean;
  scene?: ReturnType<typeof createScene>;
  projectRoom?: (p: Point, height: number) => [number, number];
  pickStart?: PointerEvent;
}

export const state: EditorState = {
  revision: 0,
  planRevision: 0,
  busy: false,
  proposing: false,
  joining: false,
  tool: 'select',
  options: { room: 'hall', furniture: 'table', width: 1, angle: 0, french: fr },
  operation: 'add',
  annexTool: false,
  annexUse: 'workshop',
  facadeCount: 3,
  wholeFacade: false,
  snap: 0.5,
  layout: false,
  roofMode: false,
  roofSelection: [],
  routeStart: '',
  detail: 'crafted',
  cut: false,
  labels: true,
  showAccess: false,
  ghostAbove: true,
};
