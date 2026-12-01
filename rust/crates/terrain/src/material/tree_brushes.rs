//! Painted tree brushes: the runtime atlas shared with the web town stamps, and the family each crown draws from.
//!
//! The atlas (web/src/render/assets/painted-trees/pack_runtime.py) holds one brush per cell on a 16-column grid in
//! manifest order: R = neutral shade (straight, bled under zero coverage), G = ink coverage, A = crown coverage. The
//! PNG bytes are embedded so native and WASM tiles sample the same brushes, decoded once per process.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde::Deserialize;

use super::{Color, Point, smooth};
use crate::forest::forest_hash;

const ATLAS_JSON: &str =
    include_str!("../../../../../web/src/render/assets/painted-trees/runtime/atlas.json");
const ATLAS_PNGS: [(usize, &[u8]); 2] = [
    (
        32,
        include_bytes!("../../../../../web/src/render/assets/painted-trees/runtime/trees-32.png"),
    ),
    (
        64,
        include_bytes!("../../../../../web/src/render/assets/painted-trees/runtime/trees-64.png"),
    ),
];
/// Distant crowns are only a few pixels wide: sampling a 32 px cell for them would alias, so the load adds 16, 8 and
/// 4 px levels box-filtered from the 32 px cell.
const SMALLEST_CELL: usize = 4;

#[derive(Deserialize)]
struct AtlasJson {
    cells: Vec<usize>,
    columns: usize,
    brushes: usize,
    families: HashMap<String, FamilyJson>,
}

#[derive(Deserialize)]
struct FamilyJson {
    first: u16,
    count: u16,
    radius: f32,
    tint: String,
}

struct Level {
    cell: usize,
    width: usize,
    texels: Vec<[u8; 4]>,
}

pub(super) struct Atlas {
    /// Ascending cell sizes, each half the next.
    levels: Vec<Level>,
    columns: usize,
    families: HashMap<String, FamilyJson>,
}

pub(super) fn atlas() -> &'static Atlas {
    static ATLAS: OnceLock<Atlas> = OnceLock::new();
    ATLAS.get_or_init(Atlas::load)
}

fn decode(bytes: &[u8]) -> (usize, usize, Vec<[u8; 4]>) {
    let mut reader = png::Decoder::new(bytes)
        .read_info()
        .expect("embedded tree atlas header");
    let mut buffer = vec![0; reader.output_buffer_size()];
    let info = reader
        .next_frame(&mut buffer)
        .expect("embedded tree atlas pixels");
    assert!(
        info.color_type == png::ColorType::Rgba && info.bit_depth == png::BitDepth::Eight,
        "tree atlas must be RGBA8"
    );
    let texels = buffer[..info.buffer_size()]
        .chunks_exact(4)
        .map(|p| [p[0], p[1], p[2], p[3]])
        .collect();
    (info.width as usize, info.height as usize, texels)
}

/// Halves a level: coverage and ink average, shade averages under its coverage so the bled surround does not tint
/// the rim.
fn halve(level: &Level) -> Level {
    let [width, height] = [level.width / 2, level.texels.len() / level.width / 2];
    let texels = (0..width * height)
        .map(|i| {
            let [x, y] = [2 * (i % width), 2 * (i / width)];
            let quad = [(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)]
                .map(|(x, y)| level.texels[y * level.width + x].map(f32::from));
            let cover: f32 = quad.iter().map(|t| t[3]).sum();
            let shade = if cover > 0.0 {
                quad.iter().map(|t| t[0] * t[3]).sum::<f32>() / cover
            } else {
                quad.iter().map(|t| t[0]).sum::<f32>() / 4.0
            };
            let ink: f32 = quad.iter().map(|t| t[1]).sum();
            [shade, ink / 4.0, 0.0, cover / 4.0].map(|v| v.round().clamp(0.0, 255.0) as u8)
        })
        .collect();
    Level {
        cell: level.cell / 2,
        width,
        texels,
    }
}

impl Atlas {
    fn load() -> Self {
        let json: AtlasJson = serde_json::from_str(ATLAS_JSON).expect("tree atlas metadata");
        assert_eq!(
            json.cells,
            ATLAS_PNGS.map(|(cell, _)| cell),
            "tree atlas cells"
        );
        let rows = json.brushes.div_ceil(json.columns);
        let mut levels: Vec<Level> = ATLAS_PNGS
            .iter()
            .map(|&(cell, bytes)| {
                let (width, height, texels) = decode(bytes);
                assert_eq!(
                    [width, height],
                    [json.columns * cell, rows * cell],
                    "tree atlas {cell} px size"
                );
                Level {
                    cell,
                    width,
                    texels,
                }
            })
            .collect();
        while levels[0].cell > SMALLEST_CELL {
            let half = halve(&levels[0]);
            levels.insert(0, half);
        }
        Self {
            levels,
            columns: json.columns,
            families: json.families,
        }
    }

    fn family(&self, name: &str) -> &FamilyJson {
        self.families
            .get(name)
            .unwrap_or_else(|| panic!("tree atlas has no {name} family"))
    }

    /// The level whose cell is closest, in octaves, to the pixels a crown of `radius` metres covers.
    pub(super) fn level(&self, brush: &Brush, radius: f32, footprint: f32) -> usize {
        let cell = radius / (footprint * brush.scale);
        let octaves = (cell / SMALLEST_CELL as f32).log2().round();
        (octaves.max(0.0) as usize).min(self.levels.len() - 1)
    }

    /// Bilinear shade, ink, unused, coverage at `local` crown radii from the root, in 0..1, held within the cell.
    pub(super) fn sample(&self, level: usize, brush: &Brush, local: Point) -> [f32; 4] {
        let [u, v] = brush.uv(local);
        if !(0.0..1.0).contains(&u) || !(0.0..1.0).contains(&v) {
            return [0.0; 4];
        }
        let level = &self.levels[level];
        let cell = level.cell;
        let index = usize::from(brush.index);
        let origin = [index % self.columns * cell, index / self.columns * cell];
        let [fx, fy] = [u, v].map(|t| t * cell as f32 - 0.5);
        let [x0, y0] = [fx.floor(), fy.floor()];
        let [tx, ty] = [fx - x0, fy - y0];
        let at = |i: f32, axis: usize| origin[axis] + (i as i32).clamp(0, cell as i32 - 1) as usize;
        let texel = |x: usize, y: usize| level.texels[y * level.width + x];
        let [xa, xb, ya, yb] = [at(x0, 0), at(x0 + 1.0, 0), at(y0, 1), at(y0 + 1.0, 1)];
        let [a, b, c, d] = [texel(xa, ya), texel(xb, ya), texel(xa, yb), texel(xb, yb)];
        std::array::from_fn(|i| {
            let top = f32::from(a[i]) + (f32::from(b[i]) - f32::from(a[i])) * tx;
            let bottom = f32::from(c[i]) + (f32::from(d[i]) - f32::from(c[i])) * tx;
            (top + (bottom - top) * ty) / 255.0
        })
    }
}

/// One crown's brush: its atlas cell, a small seeded turn, a mirror across the northwest–southeast diagonal and the
/// family tint. Brushes are painted lit from the northwest; a free rotation would turn that light, so the turn stays
/// small and the mirror keeps the lit side.
#[derive(Clone, Copy)]
pub(super) struct Brush {
    index: u16,
    turn: Point,
    mirror: bool,
    /// Crown radius as a share of the cell width.
    scale: f32,
    pub tint: Color,
}

impl Brush {
    fn uv(&self, [x, y]: Point) -> Point {
        let [c, s] = self.turn;
        let turned = [x * c + y * s, y * c - x * s];
        let [x, y] = if self.mirror {
            [turned[1], turned[0]]
        } else {
            turned
        };
        [0.5 + x * self.scale, 0.5 + y * self.scale]
    }
}

/// Where a crown grows, which sets the families it may draw from.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) enum Setting {
    Woods,
    Scrub,
    Marsh,
    Orchard,
    Hedge,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Biome {
    Temperate,
    Boreal,
    Mediterranean,
    Steppe,
    Savanna,
    Desert,
    Tropical,
}

/// Every setting, in declaration order.
const SETTINGS: [Setting; 5] = [
    Setting::Woods,
    Setting::Scrub,
    Setting::Marsh,
    Setting::Orchard,
    Setting::Hedge,
];
const BIOMES: [Biome; 7] = [
    Biome::Temperate,
    Biome::Boreal,
    Biome::Mediterranean,
    Biome::Steppe,
    Biome::Savanna,
    Biome::Desert,
    Biome::Tropical,
];

type Table = &'static [(&'static str, f32)];

/// Family weights per biome and setting, after the manifest's biome and land-use assignments. Temperate woods favour
/// the round silhouettes of the owner's reference (large and medium broadleaf, fruit-orchard crowns).
fn table(biome: Biome, setting: Setting, needle: bool) -> Table {
    use Biome::*;
    use Setting::*;
    match (biome, setting, needle) {
        (Temperate | Boreal | Steppe, Woods, true) => &[("spruce", 1.0)],
        (Mediterranean, Woods, true) => &[("umbrella-pine", 3.0), ("narrow-cypress-poplar", 1.0)],
        (Savanna | Desert, Woods, true) => &[("acacia", 1.0)],
        (Tropical, Woods, true) => &[("jungle-broadleaf", 1.0)],
        (Temperate, Woods, _) => &[
            ("broadleaf-large", 4.0),
            ("broadleaf-medium", 4.0),
            ("fruit-orchard", 1.5),
            ("birch", 0.5),
        ],
        (Boreal, Woods, _) => &[("birch", 3.0), ("broadleaf-medium", 1.0)],
        (Mediterranean, Woods, _) => &[
            ("broadleaf-medium", 3.0),
            ("olive", 2.0),
            ("umbrella-pine", 1.0),
        ],
        (Steppe, Woods, _) => &[
            ("broadleaf-medium", 2.0),
            ("birch", 1.0),
            ("shrub-bush", 1.0),
        ],
        (Savanna, Woods, _) => &[("acacia", 4.0), ("baobab", 1.0)],
        (Desert, Woods, _) => &[("acacia", 2.0), ("doum-palm", 1.0), ("date-palm", 1.0)],
        (Tropical, Woods, _) => &[
            ("jungle-broadleaf", 5.0),
            ("coconut-palm", 1.0),
            ("bamboo", 0.5),
            ("banana-clump", 0.5),
        ],
        (Temperate, Scrub, _) => &[("shrub-bush", 3.0), ("broadleaf-medium", 1.0)],
        (Boreal, Scrub, _) => &[("shrub-bush", 2.0), ("birch", 1.0)],
        (Mediterranean, Scrub, _) => &[("shrub-bush", 2.0), ("olive", 1.0)],
        (Steppe, Scrub, _) => &[("shrub-bush", 2.0), ("desert-scrub", 1.0)],
        (Savanna, Scrub, _) => &[("desert-scrub", 2.0), ("acacia", 1.0)],
        (Desert, Scrub, _) => &[("desert-scrub", 3.0), ("cactus-succulent", 1.0)],
        (Tropical, Scrub, _) => &[
            ("fern-thicket", 1.0),
            ("shrub-bush", 1.0),
            ("banana-clump", 0.5),
        ],
        (Temperate, Marsh, _) => &[("willow", 3.0), ("shrub-bush", 1.0)],
        (Boreal | Steppe, Marsh, _) => &[("willow", 1.0)],
        (Mediterranean, Marsh, _) => &[("willow", 1.0), ("narrow-cypress-poplar", 1.0)],
        (Savanna, Marsh, _) => &[("doum-palm", 1.0), ("mangrove", 1.0)],
        (Desert, Marsh, _) => &[("doum-palm", 2.0), ("date-palm", 1.0)],
        (Tropical, Marsh, _) => &[("mangrove", 1.0)],
        (Temperate | Boreal, Orchard, _) => &[("fruit-orchard", 1.0)],
        (Mediterranean, Orchard, _) => &[("olive", 2.0), ("fruit-orchard", 1.0)],
        (Steppe, Orchard, _) => &[("fruit-orchard", 2.0), ("olive", 1.0)],
        (Savanna, Orchard, _) => &[("date-palm", 1.0), ("fruit-orchard", 1.0)],
        (Desert, Orchard, _) => &[("date-palm", 1.0)],
        (Tropical, Orchard, _) => &[
            ("banana-clump", 1.0),
            ("coconut-palm", 1.0),
            ("fruit-orchard", 1.0),
        ],
        (Desert, Hedge, _) => &[("desert-scrub", 1.0)],
        (Tropical, Hedge, _) => &[("hedge-clump", 2.0), ("bamboo", 1.0)],
        (_, Hedge, _) => &[("hedge-clump", 1.0)],
    }
}

/// Families that lose their leaves: in a cold-season biome they turn to bare-winter brushes as the foliage falls.
/// Ground tints that replace the manifest's where its crowns stood apart from the owner's reference woods: the
/// manifest spruce turned navy and the birch grey under the shared shade, while the reference's dark crowns are a deep
/// green-teal and its light ones a clear green. Shade times tint lands on those reference greens.
const GROUND_TINTS: [(&str, &str); 2] = [("spruce", "#539667"), ("birch", "#A0EB91")];

const DECIDUOUS: [&str; 5] = [
    "broadleaf-large",
    "broadleaf-medium",
    "birch",
    "willow",
    "fruit-orchard",
];

#[derive(Clone, Copy)]
struct Family {
    first: u16,
    count: u16,
    scale: f32,
    tint: Color,
    deciduous: bool,
}

/// The brush families of one material revision: biome shares from its climate, and the seasonal swaps.
pub(super) struct Flora {
    /// Cumulative biome shares.
    biomes: [f32; 7],
    /// Weighted families by biome, setting and needle-leaved woods, in `SETTINGS` order.
    families: Vec<Vec<(Family, f32)>>,
    bare: Family,
    blossom: Family,
    /// Share of temperate orchard trees in flower, highest in mid-spring.
    flowering: f32,
}

fn hex(text: &str) -> Color {
    let value = u32::from_str_radix(text.trim_start_matches('#'), 16).expect("tree atlas tint");
    [16, 8, 0].map(|shift| ((value >> shift) & 255) as f32 / 255.0)
}

impl Flora {
    /// `date` is the fraction of a temperate year, winter at 0 and summer at 0.5.
    pub(super) fn new(atlas: &Atlas, temperature: f32, rainfall: f32, date: f32) -> Self {
        let family = |name: &str| {
            let json = atlas.family(name);
            Family {
                first: json.first,
                count: json.count,
                scale: json.radius,
                tint: hex(GROUND_TINTS
                    .iter()
                    .find(|(family, _)| *family == name)
                    .map_or(json.tint.as_str(), |&(_, tint)| tint)),
                deciduous: DECIDUOUS.contains(&name),
            }
        };
        // The same moisture index as the stand climate: rainfall against the evaporation a temperature brings.
        let humid = rainfall / (20.0 * temperature + 280.0).max(120.0);
        let arid = 1.0 - smooth(0.30, 0.75, humid);
        let dry = 1.0 - smooth(0.75, 1.6, humid);
        let hot = smooth(18.0, 24.0, temperature);
        let cold = 1.0 - smooth(0.0, 6.0, temperature);
        let warm = smooth(11.0, 15.0, temperature);
        let semi = dry - arid;
        let shares = [
            (1.0 - hot) * (1.0 - dry) * (1.0 - cold),
            (1.0 - hot) * (1.0 - dry) * cold,
            (1.0 - hot) * semi * warm,
            (1.0 - hot) * semi * (1.0 - warm),
            hot * semi,
            arid,
            hot * (1.0 - dry),
        ];
        let total: f32 = shares.iter().sum();
        let mut running = 0.0;
        let biomes = shares.map(|share| {
            running += share / total;
            running
        });
        let families = BIOMES
            .iter()
            .flat_map(|&biome| {
                SETTINGS.iter().flat_map(move |&setting| {
                    [false, true].map(|needle| table(biome, setting, needle))
                })
            })
            .map(|entries| {
                entries
                    .iter()
                    .map(|&(name, weight)| (family(name), weight))
                    .collect()
            })
            .collect();
        let date = date.rem_euclid(1.0);
        Self {
            biomes,
            families,
            bare: family("bare-winter"),
            blossom: family("flowering-garden"),
            flowering: smooth(0.12, 0.19, date) * (1.0 - smooth(0.30, 0.37, date)),
        }
    }

    /// The brush for one crown. `needle` is the stand's needle share and `leaf` its foliage (0 bare, 1 in full leaf);
    /// `hash` seeds every choice, so a crown keeps its brush across tiles.
    pub(super) fn pick(&self, setting: Setting, needle: f32, leaf: f32, hash: u32) -> Brush {
        let more = forest_hash(hash as i32, 7, 0, 0x7ee5);
        let fraction = |bits: u32, shift: u32| ((bits >> shift) & 255) as f32 / 256.0;
        let b = self
            .biomes
            .iter()
            .position(|&edge| fraction(hash, 0) < edge)
            .unwrap_or(BIOMES.len() - 1);
        let biome = BIOMES[b];
        let needles = setting == Setting::Woods && fraction(hash, 8) < needle;
        let entries =
            &self.families[(b * SETTINGS.len() + setting as usize) * 2 + usize::from(needles)];
        let total: f32 = entries.iter().map(|(_, weight)| weight).sum();
        let mut choice = fraction(hash, 16) * total;
        let mut family = entries[entries.len() - 1].0;
        for &(candidate, weight) in entries {
            if choice < weight {
                family = candidate;
                break;
            }
            choice -= weight;
        }
        if family.deciduous && matches!(biome, Biome::Temperate | Biome::Boreal | Biome::Steppe) {
            if fraction(hash, 24) >= leaf {
                family = self.bare;
            } else if setting == Setting::Orchard
                && biome == Biome::Temperate
                && fraction(more, 24) < self.flowering
            {
                family = self.blossom;
            }
        }
        let angle = (fraction(more, 8) - 0.5) * 0.6;
        Brush {
            index: family.first + (more % u32::from(family.count)) as u16,
            turn: [angle.cos(), angle.sin()],
            mirror: more & (1 << 16) != 0,
            scale: family.scale,
            tint: family.tint,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn family_of(brush: &Brush) -> String {
        let index = brush.index;
        atlas()
            .families
            .iter()
            .find(|(_, f)| (f.first..f.first + f.count).contains(&index))
            .map(|(name, _)| name.clone())
            .unwrap()
    }

    #[test]
    fn tree_atlas_decodes_every_level_and_brushes_are_centred_crowns() {
        let atlas = atlas();
        assert_eq!(
            atlas.levels.iter().map(|l| l.cell).collect::<Vec<_>>(),
            [4, 8, 16, 32, 64]
        );
        let large = atlas.family("broadleaf-large");
        let brush = Brush {
            index: large.first,
            turn: [1.0, 0.0],
            mirror: false,
            scale: large.radius,
            tint: [0.5; 3],
        };
        for level in 0..atlas.levels.len() {
            assert!(
                atlas.sample(level, &brush, [0.0, 0.0])[3] > 0.6,
                "level {level}"
            );
            assert_eq!(atlas.sample(level, &brush, [1.3, 0.0])[3], 0.0);
        }
        // Most brushes are lighter on their northwest side, the shared sun's.
        let top = atlas.levels.len() - 1;
        let lit = (0..156_u16)
            .filter(|&index| {
                let brush = Brush { index, ..brush };
                let [lit, shaded] =
                    [[-0.55, -0.55], [0.55, 0.55]].map(|at| atlas.sample(top, &brush, at)[0]);
                lit > shaded
            })
            .count();
        assert!(lit > 125, "{lit}");
    }

    #[test]
    fn tree_families_follow_climate_land_use_and_season() {
        let atlas = atlas();
        let names = |flora: &Flora, setting, needle, leaf| {
            (0..400_u32)
                .map(|i| {
                    family_of(&flora.pick(setting, needle, leaf, forest_hash(i as i32, 3, 0, 1)))
                })
                .collect::<Vec<_>>()
        };
        let temperate = Flora::new(atlas, 11.0, 800.0, 0.5);
        let summer = names(&temperate, Setting::Woods, 0.0, 1.0);
        let round = summer
            .iter()
            .filter(|n| {
                ["broadleaf-large", "broadleaf-medium", "fruit-orchard"].contains(&n.as_str())
            })
            .count();
        assert!(round > 300, "{round}");
        assert!(
            names(&temperate, Setting::Woods, 1.0, 1.0)
                .iter()
                .all(|n| n == "spruce")
        );
        assert!(
            names(&temperate, Setting::Woods, 0.0, 0.0)
                .iter()
                .all(|n| n == "bare-winter")
        );
        assert!(
            names(&temperate, Setting::Hedge, 0.0, 1.0)
                .iter()
                .all(|n| n == "hedge-clump")
        );
        let spring = Flora::new(atlas, 11.0, 800.0, 0.25);
        assert!(
            names(&spring, Setting::Orchard, 0.0, 1.0)
                .iter()
                .any(|n| n == "flowering-garden")
        );
        let desert = names(
            &Flora::new(atlas, 26.0, 90.0, 0.0),
            Setting::Scrub,
            0.0,
            0.0,
        );
        assert!(
            desert
                .iter()
                .all(|n| n == "desert-scrub" || n == "cactus-succulent")
        );
        let tropical = names(
            &Flora::new(atlas, 27.0, 2400.0, 0.0),
            Setting::Woods,
            0.0,
            0.0,
        );
        assert!(tropical.iter().filter(|n| *n == "jungle-broadleaf").count() > 200);
        assert!(tropical.iter().all(|n| n != "bare-winter"));
    }
}
