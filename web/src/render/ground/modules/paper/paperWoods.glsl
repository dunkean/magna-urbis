// symbols.rs WoodSymbols: parameters, the wood wash and the Mark shared by the plain and scalloped drawings.

uniform vec4 uPaperWash; // wash rgb, wash opacity
uniform vec3 uPaperFill;
uniform vec3 uPaperInk;
uniform float uPaperDensity;
uniform vec4 uPaperSeason; // leaf, autumn, snow, spring
uniform vec3 uPaperTrees; // conifer, palm, larch
uniform float uPaperCover; // mean share of a wood covered by marks (paper.ts paperMarkCover)

const float PAPER_SPACING = 6.0;

// symbols.rs Crown kinds of a Mark.
const int PAPER_BROADLEAF = 0;
const int PAPER_NEEDLE = 1;
const int PAPER_BARE = 2;
const int PAPER_PALM = 3;

struct PaperMark {
  bool alive;
  vec2 centre;
  float radius;
  int kind;
  vec3 fill;
  float variant;
};

PaperMark paperNoMark() {
  return PaperMark(false, vec2(0.0), 1.0, PAPER_BROADLEAF, vec3(0.0), 0.0);
}

// WoodSymbols::paint early exit: outside the woods, orchards and clearings get neither wash nor marks.
bool paperWooded(Occupation o, float fp) {
  return !(o.woods <= -0.5 * fp || o.cls == 4 || o.clearing);
}

// crowns.glsl forestCrown's cliff draw on a wood mark (paperMarks.glsl paperMark, paperScallops.glsl paperScallopMark; the 3D
// marks of paintedTrees3d.ts, paintedPlacement.ts woodsCliffShare): `rock`, a draw of the mark's cell in [0, 1), against the
// rock share of the slope (from 0.9, all past 1.5 m/m). No mark on a cliff face, in plan as in the tilted view.
const uint PAPER_ROCK_DRAW = 1237u;
bool paperMarkRooted(float rock, vec2 centre) {
  return rock >= sm(0.9, 1.5, length(mHeightSurface(centre, 0).yz));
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

// The marks' mean over the wash, where the sheet does not paint them: under modelled trees and past their footprint. A wood
// keeps one mean tone whatever draws its crowns.
vec3 paperWoodMean(vec3 washed, float woods, float share) {
  float leafy = mix(uPaperSeason.x, 1.0, uPaperTrees.x); // bare winter marks are ink lines only
  vec3 crown = paperTreeWash(paperMix(uPaperFill, uPaperInk, 0.46), uPaperColor);
  return paperMix(washed, crown, uPaperCover * mix(0.35, 1.0, leafy) * sm(0.0, 12.0, woods) * share);
}

// Plain marks fade out over the last quarter before PAPER_MARK_FOOTPRINT.
float paperMarkVisibility(float fp) {
  return 1.0 - sm(0.75 * PAPER_MARK_FOOTPRINT, PAPER_MARK_FOOTPRINT, fp);
}

// Scalloped marks fade out between 3.125 and 4 m per pixel (symbols.rs).
float paperScallopVisibility(float fp) {
  return 1.0 - sm(3.125, PAPER_SCALLOP_FOOTPRINT, fp);
}
