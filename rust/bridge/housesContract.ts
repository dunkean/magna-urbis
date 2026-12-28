export type { ArchitectureCulture, ArchitectureFunction, ArchitectureTerrain, ArchitectureTypology, ArchitectureVolume, PlacedBuilding, PlacementBatch, PlacementBatchSettings, PlacementRefusal, PlacementRequest } from './urbanArchitecture';
export const HOUSE_SCHEMA = '2';
export type HouseRole = 'dwelling' | 'residential_ensemble' | 'communal_dwelling' | 'mixed_residential' | 'domestic_annex' | 'spatial_component' | 'non_domestic' | 'landscape';
export type HistoricalMode = 'historical_strict' | 'historical_inspired' | 'fantasy_mix';
export interface HouseOverrides {
  variant?: string | null;
  footprint: string | null;
  roof: string | null;
  frame: string | null;
  infill: string | null;
  coating: string | null;
  cladding: string | null;
  floors: number | null;
  bodies: number | null;
  courtyard_ratio: number | null;
  overhang_m: number | null;
  roof_pitch_deg: number | null;
  site_slope_deg: number | null;
}
export interface HouseConfig {
  schema_version: string;
  seed: string;
  pack: string;
  recipe: string | null;
  mode: HistoricalMode;
  era: string;
  allow_late: boolean;
  count: number;
  size: number;
  variation: number;
  wealth: number;
  orientation_deg: number;
  overrides: HouseOverrides;
  workshop?: WorkshopRequest;
}
export interface WorkshopRequest {
  preset_id: string;
  footprint: string | null;
  roof: string | null;
  width_m: number | null;
  depth_m: number | null;
  roof_frame: string | null;
  base: string | null;
  support: Support | null;
}
export interface Point {
  x: number;
  y: number;
}
export interface Polygon {
  outer: Point[];
  holes: Point[][];
}
export type Surface = Polygon[];
export interface Vertex3 extends Point {
  z: number;
}
export interface MaterialSlots {
  frame: string;
  infill: string;
  coating: string;
  cladding: string;
  base: string;
  roof_frame: string;
}
export type IntermediateCover = 'none' | 'terrace' | 'shed' | 'skirt';
export interface RoofSlab {
  surface: Surface;
  z_m: number;
  walkable: boolean;
  access_node: string | null;
}
export interface Level {
  index: number;
  z_m: number;
  height_m: number;
  footprint: Surface;
  floor: Surface;
  intermediate_cover: IntermediateCover;
  roof_slab: RoofSlab | null;
  materials: MaterialSlots;
}
export interface UnitLevel {
  index: number;
  z_min: number;
  z_max: number;
}
export type RoomUsage = 'living' | 'kitchen' | 'storage' | 'workshop' | 'shop' | 'byre' | 'barn' | 'communal' | 'guest' | 'service' | 'ritual' | 'hall' | 'gallery' | 'office';
export interface Room {
  id: string;
  body_id: string;
  level: number;
  z_m: number;
  floor: Surface;
  usage: RoomUsage;
  access_node: string;
  household_id: string | null;
}
export interface CorbelSpec {
  profile: 'dome' | 'barrel';
  courses: number;
  rise_m: number;
  cap_span_m: number;
  cap_thickness_m: number;
  min_bearing_m: number;
  material: string;
}
export interface VaultSpec {
  open_ends: ('start' | 'end')[];
  bearing_ratio: number;
}
export interface RoofShellSpec {
  profile: 'round' | 'ogival';
  rib_width_m: number;
  rib_depth_m: number;
  rib_spacing_m: number;
  material: string;
}
export interface RoofSpec {
  axis: 'longitudinal' | 'transverse';
  tiers: number;
  tier_inset_ratio: number;
  tier_rise_m: number;
  drum_height_m: number;
  gambrel_break_ratio: number;
  gambrel_lower_pitch_deg: number;
  saddle_rise_ratio: number;
  step_count: number;
  shell_sections: number;
  parapet_height_m: number;
  drainage_side: number;
  dome_rise_ratio: number;
  oculus_ratio: number;
  curve_lift_ratio: number;
  tent_crown_ratio: number;
  shell_cross_rise_ratio: number;
  shell_long_rise_ratio: number;
  round_segments: number;
  curve_sections: number;
  corbel?: CorbelSpec | null;
  vault?: VaultSpec | null;
  drainage?: 'inward' | null;
  shell?: RoofShellSpec | null;
  triangulation?: 'boundary' | null;
  horns?: HornRoofSpec | null;
}
export interface HornRoofSpec {
  layout: 'serial_tiers';
  count: 'four';
  central_span_ratio: number;
  rise_ratio: number;
  outer_rise_scale: number;
  confidence: 'stylized';
}
export interface RoofArm {
  source_component?: number | null;
  origin: Point;
  axis: [number, number];
  length_m: number;
  width_m: number;
  domain: Surface;
}
export type EnvelopeKind = 'walled' | 'open' | 'shell' | 'rockcut' | 'membrane';
export type VerticalAccess = 'none' | 'internal_stair' | 'exterior_stair' | 'ladder' | 'roof_hatch' | 'intramural_stair';
export type Layout =
  | 'single'
  | 'strip'
  | 'courtyard'
  | 'peristyle'
  | 'atrium'
  | 'iwan_court'
  | 'siheyuan'
  | 'kancha'
  | 'hut_compound'
  | 'kraal'
  | 'multiyard'
  | 'pueblo'
  | 'great_house'
  | 'ring'
  | 'cliff'
  | 'excavated'
  | 'platform'
  | 'parallel'
  | 'bridge'
  | 'additive'
  | 'broch'
  | 'shinden'
  | 'high_hall';
export type EnclosureFamily = 'none' | 'earth_wall' | 'stone_wall' | 'timber_palisade' | 'thorn_fence';
export type Placement = 'main' | 'north' | 'south' | 'east' | 'west' | 'peripheral' | 'adjacent' | 'central' | 'courtyard' | 'rear' | 'facing_main' | 'along_front';
export interface Support {
  kind: 'ground' | 'posts' | 'piers' | 'raft' | 'rock';
  material: string | null;
  height_m: [number, number];
}
export interface LevelMaterial {
  from_level: number;
  to_level: number;
  materials: MaterialSlots;
}
export interface VerticalRoute {
  kind: VerticalAccess;
  from_level: number;
  to_level: number;
  placement: Placement;
  min_width_m: number;
}
export interface EnclosureSpec {
  family: EnclosureFamily;
  placement: Placement;
  gate_width_m: number;
}
export interface ShellSpec {
  outer_wall_m: number;
  gallery_m: number;
  inner_wall_m: number;
  inner_diameter_m: number;
}
export interface GalleryCover {
  enabled: boolean;
  rf: string;
  spec: RoofSpec;
  height_m: number;
  width_m: number;
  pitch_deg: number;
  max_span_m: number;
  support_spacing_m: number;
  facade_mode?: 'residential' | 'wall_bearing';
}
export interface DetailSpec {
  confidence: string;
  floor_material: string;
  floor_thickness_m: number;
  flue_material: string;
  flue_width_m: number;
  flue_depth_m: number;
  rope_material: string | null;
  rope_diameter_m: number;
  rope_anchor_extension_ratio: number;
  diagonal_lean_ratio: number;
  window_sill_m: number;
  window_height_m: number;
  window_width_m: number;
  narrow_window_width_m: number;
}
export interface CourtSpec {
  rank: number;
  ratio: number;
  aspect: number;
}
export interface ThresholdSpec {
  width_m: number;
  wall_m: number;
  height_m: number;
  material: string;
}
export interface IwanSpec {
  count: number;
  min_open_ratio: number;
  bearing_ratio: number;
}
export interface PorticoSpec {
  span_m: number;
  post_m: number;
}
export interface HallSpec {
  height_m: number;
  depth_m: number;
}
export interface CourtProgram {
  courts: CourtSpec[];
  topology: 'axial' | 'grid';
  threshold: ThresholdSpec;
  iwans: IwanSpec | null;
  compartments: number;
  portico: PorticoSpec | null;
  north_hall: HallSpec | null;
  body_footprint: string | null;
  confidence: string;
}
export type PortalShape = 'rect' | 'trapezoid';
export interface PortalSpec {
  id: string;
  shape: PortalShape;
  width_m: number;
  top_width_m: number;
  head_m: number;
  sill_m: number;
  min_clear_height_m: number;
}
export interface PortalProfile {
  entries: PortalSpec[];
  count: [number, number];
  placement: 'axial' | 'court' | 'distributed' | 'differentiated';
  confidence: string;
}
export interface WallProfile {
  role: 'exterior' | 'enclosure' | 'shell' | 'base';
  min_thickness_m: number;
  min_height_m: number;
  material: string | null;
  from_level: number;
  to_level: number;
}
export interface LightwellSpec {
  count: number;
  width_m: number;
  depth_m: number;
  border_m: number;
  material: string;
}
export interface BankSpec {
  width_m: number;
  height_m: number;
  base_depth_m: number;
  gate_width_m: number;
  material: string;
}
export interface InnerTentSpec {
  width_ratio: number;
  depth_ratio: number;
  wall_height_m: number;
  roof_rise_m: number;
  membrane_material: string;
  frame_material: string;
  door_width_m: number;
  door_height_m: number;
  membrane_thickness_m: number;
  post_width_m: number;
  post_spacing_m: number;
}
export interface MooringSpec {
  count: number;
  material: string;
  diameter_m: number;
  anchor_offset_m: number;
  anchor_depth_m: number;
  anchor_material: string;
  anchor_width_m: number;
  anchor_height_m: number;
}
export interface IslandSpec {
  height_m: number;
  margin_m: number;
  pile_spacing_m: number;
  canal_width_m: number;
  garden_ratio: number;
  material: string;
  pile_material: string;
  water_depth_m: number;
  pile_depth_m: number;
}
export interface RetainingSpec {
  thickness_m: number;
  material: string;
  terrain_slope_deg: number;
  terrace_rise_m: number;
  base_depth_m: number;
}
export interface HighHallSpec {
  core_level_height_m: number;
  wing_order: Placement[];
  passage_width_m: number;
  joint_overhang_m: number;
  terrace_core_door: 'forbid' | 'declared';
  confidence: string;
}
export interface LatticeSpec {
  bay_width_m: number;
  rows: number;
  batten_width_m: number;
  batten_depth_m: number;
  material: string;
  max_pieces: number;
}
export interface LogJointSpec {
  courses: number;
  course_spacing_m: number;
  diameter_m: number;
  extension_m: number;
  material: string;
}
export interface StructuralSpec {
  confidence: string;
  walls: WallProfile[];
  lightwell: LightwellSpec | null;
  bank: BankSpec | null;
  inner_tent: InnerTentSpec | null;
  mooring: MooringSpec | null;
  island: IslandSpec | null;
  retaining: RetainingSpec | null;
  high_hall?: HighHallSpec | null;
  lattice?: LatticeSpec | null;
  log_joints?: LogJointSpec | null;
}
export interface Component {
  id: string;
  role: HouseRole;
  count: [number, number];
  footprint_family: string;
  roof_system: string;
  roof_spec: RoofSpec;
  roof_pitch_deg: [number, number];
  overhang_m: [number, number];
  materials: MaterialSlots;
  structure_system: string;
  envelope: EnvelopeKind;
  placement: Placement;
  width_ratio: [number, number];
  depth_ratio: [number, number];
  floors: [number, number];
  level_height_m: number;
  rooms_per_body: [number, number];
  vertical_access: VerticalAccess;
  vertical_routes: VerticalRoute[];
  support: Support;
  level_materials: LevelMaterial[];
  wall_thickness_m: [number, number];
  courtyard_ratio: [number, number];
}
export interface StructuralCell {
  id: string;
  footprint: Surface;
  floors: number;
  household_id: string | null;
}
export interface Body {
  id: string;
  footprint: Surface;
  voids?: Surface[];
  levels: Level[];
  roof_system: string;
  roof_pitch_deg: number;
  overhang_m: number;
  details: string[];
  role: HouseRole;
  envelope: EnvelopeKind;
  vertical_access: VerticalAccess;
  vertical_routes?: VerticalRoute[];
  wall_thickness_m: number;
  component_id: string | null;
  roof_spec: RoofSpec;
  roof_arms: RoofArm[];
  cells: StructuralCell[];
}
export type FeatureKind =
  | 'terrace'
  | 'party_wall'
  | 'rock_shelter'
  | 'gallery'
  | 'arctic_tunnel'
  | 'post'
  | 'pier'
  | 'raft'
  | 'water'
  | 'site_slope'
  | 'rock_face'
  | 'neighbor'
  | 'street'
  | 'enclosure'
  | 'stair'
  | 'ladder'
  | 'landing'
  | 'hatch'
  | 'portal_lintel'
  | 'hearth'
  | 'well'
  | 'drain'
  | 'flue'
  | 'scupper'
  | 'parapet'
  | 'balcony'
  | 'arcade'
  | 'frame'
  | 'bay'
  | 'storage_bin'
  | 'impluvium'
  | 'windcatcher'
  | 'window'
  | 'decorative_wall'
  | 'platform'
  | 'deck'
  | 'mooring'
  | 'anchor'
  | 'wall_footing'
  | 'floor_slab'
  | 'excavation'
  | 'retaining'
  | 'roof_drum'
  | 'stepped_gable'
  | 'roof_riser'
  | 'roof_pavilion'
  | 'roof_drain'
  | 'roof_skirt'
  | 'roof_gable'
  | 'roof_tympanum'
  | 'tent_crown'
  | 'roof_arc'
  | 'decorative_panel'
  | 'fence'
  | 'ritual_court'
  | 'livestock_pen'
  | 'drying_rack'
  | 'beam'
  | 'inner_membrane'
  | 'courtyard'
  | 'threshold'
  | 'garden';
export interface RoofAttachment {
  owner_body_id: string | null;
  level: number;
  domain: Surface;
  rf: string;
  spec: RoofSpec;
  arms: RoofArm[];
  support_z_m: number;
  pitch_deg: number;
  overhang_m: number;
  material: string;
  frame_material: string;
  supports: string[];
  max_span_m: number;
  nested?: boolean;
}
export interface Feature {
  id: string;
  kind: FeatureKind;
  surface: Surface;
  z_m: number;
  height_m: number;
  material: string;
  vertices3d: Vertex3[];
  roof?: RoofAttachment | null;
}
export type WallKind = 'exterior' | 'interior' | 'enclosure' | 'party' | 'shell' | 'retaining' | 'rock';
export interface WallSolid {
  vertices: Vertex3[];
  faces: number[][];
}
export interface Wall {
  id: string;
  kind: WallKind;
  body_id: string | null;
  level: number;
  z_m: number;
  height_m: number;
  footprint: Surface;
  centerline: Point[];
  material: string;
  party: boolean;
  opening_ids: string[];
  solid?: WallSolid | null;
  plan_section?: Surface | null;
  shell_reference?: boolean;
}
export type AccessKind = 'exterior' | 'courtyard' | 'circulation' | 'room' | 'stair_landing' | 'terrace' | 'gallery' | 'platform' | 'tunnel';
export type PortalKind = 'door' | 'gate' | 'passage' | 'stair' | 'ladder' | 'hatch' | 'tunnel' | 'bridge';
export interface AccessNode {
  id: string;
  kind: AccessKind;
  floor: Surface;
  z_m: number;
  household_id?: string | null;
}
export interface Portal {
  id: string;
  kind: PortalKind;
  from: string;
  to: string;
  opening: [Point, Point];
  wall_id: string | null;
  opening_surface: Surface;
  passage: Surface;
  width_m: number;
  from_z_m: number;
  to_z_m: number;
  head_z_m?: number;
  feature_ids: string[];
  shape?: PortalShape;
  top_width_m?: number | null;
  sill_z_m?: number | null;
  profile_id?: string | null;
}
export interface AccessGraph {
  root: string;
  nodes: AccessNode[];
  portals: Portal[];
}
export type RoofFaceKind = 'pan' | 'slab' | 'gable' | 'tympanum' | 'step_wall' | 'drum' | 'parapet' | 'skirt' | 'stepped_gable' | 'corbel_soffit' | 'corbel_riser' | 'shell_outer' | 'shell_inner' | 'shell_rib' | 'shell_rib_end' | 'shell_jamb' | 'shell_lintel';
export type RoofEdgeKind = 'eave' | 'ridge' | 'hip' | 'valley' | 'crease' | 'junction' | 'step' | 'verge' | 'oculus';
export interface RoofFace {
  body_id: string;
  feature_id?: string | null;
  level: number;
  kind: RoofFaceKind;
  rf: string;
  roof_group: string;
  component_id: string | null;
  vertices: number[];
  material: string;
  normal: [number, number, number];
}
export interface RoofEdge {
  kind: RoofEdgeKind;
  vertices: [number, number];
  faces: [number | null, number | null];
}
export interface RoofGroup {
  id: string;
  rf: string;
  body_id: string;
  feature_id?: string | null;
  room_id?: string | null;
  level: number;
  domain: Surface;
}
export interface RoofMesh {
  vertices: Vertex3[];
  faces: RoofFace[];
  edges: RoofEdge[];
  groups: RoofGroup[];
}
/** Native exterior only. It deliberately has no rooms, wall interiors or access graph. */
export interface HouseExterior {
  roofs: { vertices: Vertex3[]; faces: (Pick<RoofFace, 'vertices' | 'normal' | 'material' | 'kind'> & Partial<Omit<RoofFace, 'vertices' | 'normal' | 'material' | 'kind'>>)[]; edges?: RoofEdge[]; groups?: RoofGroup[] };
  features: Feature[];
}
export interface Partition {
  occupied: Surface;
  courtyards: Surface;
  circulation: Surface;
  service: Surface;
  residual: Surface;
}
export interface LevelPartition {
  level: number;
  z_m: number;
  domain: Surface;
  partition: Partition;
}
export interface HouseUnit {
  id: string;
  recipe_id: string;
  variant_id: string;
  label: string;
  role: HouseRole;
  transform: { origin: Point; orientation_deg: number };
  lot: Surface;
  partition: Partition;
  level_partitions: LevelPartition[];
  levels: UnitLevel[];
  bodies: Body[];
  rooms: Room[];
  features: Feature[];
  walls: Wall[];
  site_context: Feature[];
  access: AccessGraph;
  roofs: RoofMesh;
  diagnostics: string[];
}
export interface HouseBatch {
  schema_version: string;
  catalogue_version: string;
  generator_version: string;
  settings: HouseConfig;
  units: HouseUnit[];
  diagnostics: string[];
}
export type MaterialPattern = 'tile' | 'thatch' | 'wood' | 'stone' | 'earth' | 'fabric' | 'snow' | 'plain';
export interface HouseMaterial {
  id: string;
  label: string;
  roles: string[];
  pattern: MaterialPattern;
  origin: string;
  source_ref: string | null;
}
export interface Pack {
  id: string;
  label: string;
  source_line: number;
  eras: string[];
  confidence: string;
  sources: string[];
}
export interface Parameters {
  variant_id: string;
  layout: Layout;
  footprint_family: string;
  roof_system: string;
  roof_spec: RoofSpec;
  gallery_cover: GalleryCover;
  detail_spec?: DetailSpec | null;
  court_program?: CourtProgram | null;
  portal_profile?: PortalProfile | null;
  site_gate_profile?: PortalProfile | null;
  structural_spec?: StructuralSpec | null;
  structure_system: string;
  materials: MaterialSlots;
  width_m: [number, number];
  depth_m: [number, number];
  floors: [number, number];
  level_height_m: number;
  bodies: [number, number];
  cells: [number, number];
  rooms_per_body: [number, number];
  elevation_family: string;
  details: string[];
  notes: string[];
  components: Component[];
  enclosure_family: EnclosureFamily;
  enclosures: EnclosureSpec[];
  level_materials: LevelMaterial[];
  support: Support;
  envelope: EnvelopeKind;
  vertical_access: VerticalAccess;
  vertical_routes: VerticalRoute[];
  shell: ShellSpec | null;
  roof_pitch_deg: [number, number];
  overhang_m: [number, number];
  wall_thickness_m: [number, number];
  courtyard_ratio: [number, number];
  allowed_roofs: string[];
  allowed_footprints: string[];
}
export interface Recipe {
  id: string;
  pack_id: string;
  tradition_id?: string;
  inspired_only?: boolean;
  label: string;
  priority: string;
  role: HouseRole;
  profile: string;
  parameters: Parameters;
  variants: { id: string; label: string; parameters: Parameters; confidence: string }[];
  component_kind: string | null;
  temporal: { eras: string[]; tradition_long: boolean; late_only: boolean; from_year: number | null; to_year: number | null };
  confidence: string;
  roof_confidence: string;
  sources: { path: string; line: number }[];
  source_description: string[];
  settlement_pattern: string;
  settlement_archetype: string;
  subtradition: string;
  context_note: string;
  chronology_note: string;
  chronology_confidence: string;
  compound_pattern: string;
  surface_language: string;
  weight: number;
}
export interface WorkshopPreset {
  id: string;
  label: string;
  description: string;
  confidence: 'stylized';
  parameters: Parameters;
}
export interface CoverageEntry {
  id: string;
  role: HouseRole;
  reason: string;
  profile: string | null;
  status: string;
}
export interface SourceEntry {
  id: string;
  label: string;
  priority: string;
  pack_id: string | null;
  section: string;
  columns: string[];
  source_line: number;
  source_text: string;
}
export interface SourceDigest {
  path: string;
  sha256: string;
}
export interface HouseCatalogue {
  schema_version: string;
  catalogue_version: string;
  sources: SourceDigest[];
  packs: Pack[];
  materials: HouseMaterial[];
  recipes: Recipe[];
  workshop_presets: WorkshopPreset[];
  coverage: CoverageEntry[];
  geometry_traits: { id: string; operator: string; status: string }[];
  functional_mappings: { label: string; source_line: number; kind: string; recipe_ids: string[]; traits: string[]; usage: string; status: string }[];
}
export interface CatalogueBundle {
  catalogue: HouseCatalogue;
  inventory: { schema_version: string; sources: SourceDigest[]; entries: SourceEntry[]; functional_forms: { label: string; description: string; section: string; source_line: number }[] };
}
