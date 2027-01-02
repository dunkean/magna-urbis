import type { CityPalette } from '../city/model/contract';
import { YARD_TREE_SCALE } from './defaults';
import { atlasTown, atlasTownQuarters } from './styles/atlas';
import { city as cadastre } from './styles/cadastre';
import { city as blueprint } from './styles/blueprint';
import { city as copperplate } from './styles/engraving';
import { city as poster } from './styles/minimal';
import { city as survey } from './styles/topographic';
import { city as paintedMap } from './styles/painted-map';
import { parchmentTownHatch, parchmentTownInk, parchmentTownSnow, parchmentWallTones } from './styles/parchment';
export { nightTownInk } from './styles/parchment-night';

export type TownInk = typeof parchmentTownInk;
export const defaultTownInk = parchmentTownInk;
export const defaultTownHatch = parchmentTownHatch;

export interface CityPaletteLook {
  engravedPlan?: { ink: TownInk; snow: Readonly<Record<keyof typeof parchmentTownSnow, number>>; wall: typeof parchmentWallTones; /** Flat washes: no ink hatching of the blocks. */ plain?: true };
  /** Flat footprints coloured by role family (planLook.ts roleFamily); a family left out takes `dwelling`. */
  footprints?: Readonly<{ dwelling: string } & Partial<Record<string, string>>>;
  flatInk?: { wall: typeof parchmentWallTones; block: string; parcel: string };
  stoneWall?: typeof parchmentWallTones & { plainCap?: true; curtainWidth?: number; fineCrenels?: true };
  /** `grain`: amplitude of a faint world-fixed mottle on the street bed. */
  street?: Readonly<{
    fill: string;
    casing: string;
    casingAlpha: number;
    casingPx?: number;
    casingFeatherPx?: number;
    grain?: number;
    /** Paths and farm tracks; absent: the plan's earth ink. */ track?: string;
    /** Regional roads take these inks inside the town. */ townRoads?: true;
    /** Crossings that stay apart from the streets: piers and boardwalks, fords, bridges; absent: the street's inks. */
    crossings?: Readonly<Record<'timber' | 'ford' | 'bridge', Readonly<{ fill: string; casing: string }>>>;
  }>;
  planRoofsAtOverview?: true;
  /** The plan's outlines stay one-pixel lines: no widened stroke is prepared or drawn for them. */
  hairlineOutlines?: true;
  /** The plan's edges all carry one weight: no width or dash of their own, no feathered wash. */
  uniformPlanEdges?: true;
  /** Land-use categories in tones of the sheet's own ink (semanticLayer.ts). */
  semanticTones?: readonly [string, string];
  /** Blocks and lots keep the flat fills of the plan's own ink: no translucent earth or sepia over the sheet. */
  opaquePlan?: true;
  /** No wash under the yards of the lots. */
  bareYards?: true;
  /** The blocks keep their ground wash at the far level: they are the town's floor. */
  farBlockWash?: true;
  /** The town asks for no top-view canopy mask of its own (live/groundLayer.ts `townCanopy`). */
  noCanopyMask?: true;
  moat: { water: string; edge: string; dam: string; earth?: string };
  glacis: { fill: string; fillAlpha: number; edge: string; edgeAlpha: number };
  monochrome?: true;
  naturalMaterials?: true;
  quarterColors?: readonly string[];
  /** `hue`: how much of its own colour a house keeps under the wash. */
  roofSepia?: { strength: number; paperMix: number; hue?: number };
  roofWash?: number;
  roofRelief?: number;
  roofShadeFloor?: number;
  /** Roofs painted from their culture's material colour (cityBuildingPalette.ts paintedRoof): its saturation raised by
   * `saturation`, a share of `glaze` laid over it, each lot's value and hue varied within `jitter`. */
  roofPaint?: Readonly<{ saturation: number; glaze: string; glazeShare: number; jitter: number }>;
  roofGrain?: number;
  roofInk?: Readonly<{ color: string; alpha: number; widthPx: number; innerWidthPx?: number; outerWidthPx?: number }>;
  /** The roof ink also outlines living surfaces in the volume views: the crowns and trunks of tree dwellings (roofEdges.ts). */
  organicInk?: true;
  buildingValue?: number;
  houseInset?: number;
  houseShadows?: Readonly<{ opacity: number; lengthScale: number }>;
  /** Roof fittings drawn as their roof's paint times these values, outlined by the roof ink. */
  roofFittings?: Readonly<{ chimney: number; skylight: number }>;
  /** Town trees drawn as painted brushes (render/paintedTrees.ts, render/city/live/treeStamps.ts): yard crowns grow
   * `yardScale` times larger; the brush ink is laid `inkWeight` times heavier in `ink`, over a cast shadow of `shadowAlpha`
   * reaching `shadowLength` metres per metre of tree height. `value`: display value of the brush tints (default: the buildings'). */
  townTrees?: Readonly<{
    yardScale: number;
    value?: number;
    ink: string;
    inkWeight: number;
    shadowAlpha: number;
    shadowLength: number;
    /** The colours of the woods' marks, for the trees of a drawn sheet. */ sheet?: Readonly<{ fill: string; ink: string; paper: string; engraved: boolean }>;
  }>;
  snowBreakup?: number;
  /** Sunlit roof snow (0..1 rgb) when the style's ground snow is not Satellite's: the same softened white as its land snow
   * (cityBuildingPalette.ts roofSnowGrade). */
  roofSnow?: readonly [number, number, number];
  streetPalette?: CityPalette;
  nightStreet: string;
}

const DEFAULT: CityPaletteLook = { nightStreet: '#242e3b', moat: { water: '#93b8c6', edge: '#5a544a', dam: '#8f8778' }, glacis: { fill: '#d8ccb0', fillAlpha: 0.35, edge: '#8f8268', edgeAlpha: 0.35 } };
const inkWall = { edge: '#3c3024', fill: '#e3d1b5', tower: '#6b5640', gate: '#5c4a37', dark: '#3c3024' };
const CITY_PALETTES: Readonly<Record<CityPalette, CityPaletteLook>> = {
  parchment: {
    engravedPlan: { ink: parchmentTownInk, snow: parchmentTownSnow, wall: parchmentWallTones },
    moat: { water: '#bccbc8', edge: parchmentWallTones.edge, dam: parchmentWallTones.tower, earth: '#d8c79a' },
    glacis: { fill: '#efe4c4', fillAlpha: 0.6, edge: parchmentWallTones.edge, edgeAlpha: 0.3 },
    farBlockWash: true,
    monochrome: true,
    roofSepia: { strength: 0.86, paperMix: 0.12 },
    snowBreakup: 0.65,
    // paperGround.glsl paperWinter's wash on the parchment sheet, also the Painted satellite's softened snow (materialLight.ts).
    roofSnow: [0.951, 0.936, 0.893],
    // The gardens, squares and parks keep their trees, drawn as the sheet's brushed woods in its own ink.
    townTrees: { yardScale: YARD_TREE_SCALE, value: 0.92, ink: '#4e3b28', inkWeight: 0.9, shadowAlpha: 0.26, shadowLength: 0.4 },
    nightStreet: '#647b95',
  },
  ink: {
    ...DEFAULT,
    flatInk: { wall: inkWall, block: inkWall.fill, parcel: '#eee0c9' },
    moat: { water: '#c9d3cc', edge: inkWall.edge, dam: inkWall.edge, earth: '#c9b48f' },
    glacis: { fill: inkWall.fill, fillAlpha: 0.4, edge: inkWall.edge, edgeAlpha: 0.3 },
    monochrome: true,
    roofSepia: { strength: 0.82, paperMix: 0.5, hue: 0.05 },
    roofRelief: 0.85,
  },
  // The town trees take the woods' greens (forestPalette) and stand as the woods' modelled trees near the camera.
  terrain: { ...DEFAULT, townTrees: { yardScale: YARD_TREE_SCALE, value: 0.6, ink: '#22301c', inkWeight: 0.3, shadowAlpha: 0.32, shadowLength: 0.4 }, naturalMaterials: true, snowBreakup: 1, streetPalette: 'parchment' },
  atlas: { ...DEFAULT, ...atlasTown, quarterColors: atlasTownQuarters, roofInk: paintedMap.roofInk },
  growth: { ...DEFAULT, roofWash: 0.06 },
  'painted-map': paintedMap,
  cadastre,
  survey,
  poster,
  copperplate,
  blueprint,
};

/** The two tones doors, windows and shutters take in a drawn style (its ink, then its paper), and how far they go to them:
 * none where the materials keep their natural colours, most of the way in a drawing of one ink. */
export function joineryTones(palette: string | undefined): { ink: string; paper: string; share: number } {
  const look = cityPaletteLook(palette);
  if (!palette || look.naturalMaterials) return { ink: '#000000', paper: '#ffffff', share: 0 };
  const wall = look.engravedPlan?.wall ?? look.flatInk?.wall;
  if (wall) return { ink: wall.dark, paper: look.street?.fill ?? wall.fill, share: look.street ? 0.75 : 0.5 };
  return look.roofInk ? { ink: look.roofInk.color, paper: look.street?.fill ?? '#f4ecd8', share: 0.3 } : { ink: '#3c3024', paper: '#f0e4ca', share: 0.2 };
}
export const cityPaletteLook = (palette: string | undefined): CityPaletteLook => (palette && CITY_PALETTES[palette as CityPalette]) || DEFAULT;
