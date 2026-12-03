// symbols.rs WoodSymbols: parameters, the wood wash and the Mark shared by the plain and scalloped drawings.

uniform vec4 uPaperWash; // wash rgb, wash opacity
uniform vec3 uPaperFill;
uniform vec3 uPaperInk;
uniform float uPaperDensity;
uniform vec4 uPaperSeason; // leaf, autumn, snow, spring
uniform vec3 uPaperTrees; // conifer, palm, larch

const float PAPER_SPACING = 6.0;

// symbols.rs Crown kinds of a Mark.
const int PAPER_BROADLEAF = 0;
const int PAPER_NEEDLE = 1;
const int PAPER_BARE = 2;
const int PAPER_PALM = 3;

// radius: the mark's footprint (its woods test); size (0..1) and scale (LOD) draw it at its family's real size; retained: the
// foliage share its season leaves (vegRetained); fill: its leaf colour (vegLeaf).
struct PaperMark {
  bool alive;
  vec2 centre;
  float radius;
  int kind;
  vec3 fill;
  float variant;
  float size;
  float scale;
  float retained;
};

PaperMark paperNoMark() {
  return PaperMark(false, vec2(0.0), 1.0, PAPER_BROADLEAF, vec3(0.0), 0.0, 0.0, 1.0, 1.0);
}

// WoodSymbols::paint early exit: outside the woods, orchards and clearings get neither wash nor marks.
bool paperWooded(Occupation o, float fp) {
  return !(o.woods <= -0.5 * fp || o.cls == 4 || o.clearing);
}

// Occupation classes that never carry a wood mark: orchard, garden, building, lane, farmstead clearing, hard.
bool paperMarkless(int cls) {
  return cls == 4 || cls == 5 || cls == 8 || cls == 9 || cls == 11 || cls == 12;
}

// One wash layer: channel *= mix(1, wash, inside * depth * opacity * wash_opacity).
vec3 paperWashLayer(vec3 color, float inside, float depth, float opacity) {
  float weight = inside * depth * opacity * uPaperWash.w;
  return color * (1.0 + (uPaperWash.rgb - 1.0) * weight);
}

// WoodSymbols::paint, the five deepening wash layers.
vec3 paperWash(vec3 color, Occupation o, float fp) {
  float woods = o.woods;
  float inside = clamp(0.5 + woods / fp, 0.0, 1.0);
  float ds = min(7.5 * o.cell / 84.0, 1.0);
  color = paperWashLayer(color, inside, 1.0, 0.18);
  color = paperWashLayer(color, inside, sm(4.0 * ds, 12.0 * ds, woods), 0.2);
  color = paperWashLayer(color, inside, sm(10.0 * ds, 30.0 * ds, woods), 0.24);
  color = paperWashLayer(color, inside, sm(18.0 * ds, 54.0 * ds, woods), 0.32);
  return paperWashLayer(color, inside, sm(28.0 * ds, 84.0 * ds, woods), 0.46);
}

// Plain marks fade out over the last quarter before PAPER_MARK_FOOTPRINT.
float paperMarkVisibility(float fp) {
  return 1.0 - sm(0.75 * PAPER_MARK_FOOTPRINT, PAPER_MARK_FOOTPRINT, fp);
}

// Scalloped marks fade out between 3.125 and 4 m per pixel (symbols.rs).
float paperScallopVisibility(float fp) {
  return 1.0 - sm(3.125, PAPER_SCALLOP_FOOTPRINT, fp);
}
