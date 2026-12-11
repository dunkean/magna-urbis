//! Data tables of the land-use stage (docs/LANDUSE_BY_BIOME_CULTURE_DESIGN.md): what a biome and climate let the land
//! carry (`biomes.json`), how each culture works it (`urban/catalogue.json` `cultures.*.landuse`, with the models,
//! grazing modes and field systems of `farming.json`) and the class contract sent to the web (`classes.json`).
use super::*;
use std::{collections::BTreeMap, sync::OnceLock};

fn inf() -> f64 {
    f64::INFINITY
}
fn class_code<'de, D: serde::Deserializer<'de>>(d: D) -> Result<u8, D::Error> {
    let name = String::deserialize(d)?;
    code(&name).ok_or_else(|| serde::de::Error::custom(format!("unknown land-use class {name}")))
}
/// Raster code of a class id (`KINDS`); a close is a field.
pub(crate) fn code(kind: &str) -> Option<u8> {
    KINDS.iter().position(|&k| k == kind && !kind.is_empty()).map(|k| k as u8)
}

/// What a climate family lets the class pass do (`biomes.json` `climates`).
#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Climate {
    /// Weight of a southerly exposure on crop preference (positive: sought, negative: avoided).
    pub aspect: f64,
    pub crop_preference: f64,
    /// Class of ground too steep for pasture.
    #[serde(deserialize_with = "class_code")]
    pub steep_class: u8,
    /// Wooded fertile slopes above the field limit stay wood.
    pub slope_wood: bool,
    /// Fields may open compact woods.
    pub open_woods: bool,
    pub rainfed_orchards: bool,
    pub close_bias: f64,
    /// Crops only on irrigated land (`suitability::fresh_supply`).
    pub irrigated_only: bool,
    /// Dry open ground: pasture above this soil, rough commons below.
    #[serde(default)]
    pub dry_pasture_soil: Option<f64>,
}
/// Natural woods without settlements: wood where `slope <= maxSlope`, `water distance < withinWater` and either the
/// slope exceeds `steepAbove` or the cover noise exceeds `noiseAbove`.
#[derive(Deserialize, Debug, Clone, Copy)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NaturalWood {
    #[serde(default = "inf")]
    pub max_slope: f64,
    #[serde(default = "inf")]
    pub steep_above: f64,
    #[serde(default = "inf")]
    pub noise_above: f64,
    #[serde(default = "inf")]
    pub within_water: f64,
}
/// Underground: fungal beds within this reach of the settlements, on gentle dry floor; the rest is cave floor.
#[derive(Deserialize, Debug, Clone, Copy)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CaveGarden {
    pub reach: f64,
    pub reach_share: f64,
    pub max_slope: f64,
    pub max_water: f64,
}
#[derive(Deserialize, Debug, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
struct BiomeEntry {
    like: Option<String>,
    climate: Option<String>,
    holding_ha: Option<f64>,
    verge: Option<String>,
    verge_far: Option<String>,
    wild_wood: bool,
    meadow_river_width: f64,
    natural_wood: Option<NaturalWood>,
    underground: bool,
    cave_garden: Option<CaveGarden>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ShortSeason {
    holding_ha: f64,
    words: Vec<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BiomeTable {
    #[allow(dead_code)]
    about: String,
    default: String,
    holding_ha: f64,
    short_season: ShortSeason,
    climate_order: Vec<String>,
    climate_names: BTreeMap<String, String>,
    climates: BTreeMap<String, Climate>,
    biomes: BTreeMap<String, BiomeEntry>,
    zones: BTreeMap<String, BTreeMap<String, f64>>,
}
fn biomes() -> &'static BiomeTable {
    static T: OnceLock<BiomeTable> = OnceLock::new();
    T.get_or_init(|| serde_json::from_str(include_str!("biomes.json")).expect("landuse/biomes.json"))
}

/// The land-use profile of a biome under a climate (`options.climate`).
pub(crate) struct Biome {
    pub climate: &'static Climate,
    pub underground: bool,
    pub holding_ha: f64,
    pub verge: u8,
    /// Verge class beyond 0.6 of the field reach (forest biomes), else `verge`.
    pub verge_far: u8,
    /// Land beyond the working reach is wood.
    pub wild_wood: bool,
    pub meadow_river_width: f64,
    pub natural_wood: Option<NaturalWood>,
    pub cave_garden: Option<CaveGarden>,
    zone: &'static BTreeMap<String, f64>,
}
impl Biome {
    pub fn of(biome: &str, climate: &str) -> Self {
        let t = biomes();
        let mut entry: &'static BiomeEntry = t.biomes.get(biome).unwrap_or(&t.biomes[&t.default]);
        let mut name = biome;
        while let Some(like) = entry.like.as_deref() {
            entry = &t.biomes[like];
            name = like;
        }
        let rank = |c: &str| t.climate_order.iter().position(|o| o == c).unwrap_or(usize::MAX);
        let family = [entry.climate.as_deref(), t.climate_names.get(climate).map(String::as_str)]
            .into_iter()
            .flatten()
            .min_by_key(|c| rank(c))
            .unwrap_or("temperate");
        let short = |s: &str| t.short_season.words.iter().any(|w| s.contains(w.as_str()));
        let holding_ha = entry.holding_ha.unwrap_or(if short(biome) || short(climate) { t.short_season.holding_ha } else { t.holding_ha });
        let verge = entry.verge.as_deref().and_then(code).unwrap_or(2);
        let zone = if entry.underground { t.zones.get(name) } else { t.zones.get(climate).or_else(|| t.zones.get(name)) };
        Self {
            climate: &t.climates[family],
            underground: entry.underground,
            holding_ha,
            verge,
            verge_far: entry.verge_far.as_deref().and_then(code).unwrap_or(verge),
            wild_wood: entry.wild_wood,
            meadow_river_width: entry.meadow_river_width,
            natural_wood: entry.natural_wood,
            cave_garden: entry.cave_garden,
            zone: zone.unwrap_or(&t.zones[&t.default]),
        }
    }
    /// How much the climate zone allows a special class (0: not at all).
    pub fn allows(&self, class: &str) -> f64 {
        self.zone.get(class).copied().unwrap_or(0.0)
    }
}

/// How a culture works the land (`catalogue.json` `cultures.*.landuse`).
#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Farming {
    /// Agrarian family the entry was filled from (grouping of the catalogue data).
    #[allow(dead_code)]
    pub family: String,
    pub model: String,
    /// Field systems and their shares, mixed by region (`farming.json` `fieldSystems`).
    pub field_systems: BTreeMap<String, f64>,
    pub strip: Strip,
    /// Field boundary: hedge, wall, fence or none.
    pub enclosure: String,
    pub orientation: Orientation,
    /// Grazing mode (`farming.json` `grazingModes`).
    pub grazing: String,
    /// Weights of the special classes (`classes.json` ids), times what the climate zone allows.
    pub special: BTreeMap<String, f64>,
}
#[derive(Deserialize, Debug, Clone, Copy)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Strip {
    /// Strip width range (m).
    pub width: [f64; 2],
    /// Furlong length range (m) of open strips.
    pub length: [f64; 2],
}
/// Which way fields run: along the roads (and the contours on slopes), along the contours, on the cardinal axes, or
/// away from the nearest river (river-front lots).
#[derive(Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Orientation {
    Road,
    Slope,
    Cardinal,
    River,
}
#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Model {
    /// Share of the food-crop budget kept as crops; the rest is grazed.
    pub crop_share: f64,
    /// Weight of the grazing classes.
    pub grazing: f64,
    /// Share of the meadow mown for hay, times the grazing mode's.
    pub hay_meadow: f64,
}
#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Grazing {
    /// Pasture within this distance (m) of a farm is a fenced paddock.
    pub paddock_reach: f64,
    /// Share of the outer pasture grazed in common.
    pub common_fringe: f64,
    /// Share of the high pasture used as summer pasture.
    pub summer: f64,
    /// Share of the meadow mown for hay before grazing.
    pub hay_meadow: f64,
}
#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct System {
    /// Partitioned as closes (irregular enclosed plots) rather than furlongs.
    pub closed: bool,
    /// Size of the parcels relative to the default.
    pub scale: f64,
    /// Regular (planned) parcels.
    #[serde(default)]
    pub regular: bool,
    /// Furlongs cut into strips; the other systems keep whole parcels.
    #[serde(default)]
    pub strips: bool,
    /// Boundary, instead of the culture's.
    #[serde(default)]
    pub enclosure: Option<String>,
    /// Orientation, instead of the culture's.
    #[serde(default)]
    pub orientation: Option<Orientation>,
    /// Class of the parcels, instead of field (`pasture`: the land is grazed, not partitioned).
    #[serde(default)]
    pub class: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Jitter {
    /// Wavelength (m) of the regional variation of the shares.
    pub scale: f64,
    /// Its amplitude (log scale).
    pub amount: f64,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct FarmingTable {
    #[allow(dead_code)]
    about: String,
    default: String,
    pub models: BTreeMap<String, Model>,
    pub grazing_modes: BTreeMap<String, Grazing>,
    pub field_systems: BTreeMap<String, System>,
    pub jitter: Jitter,
}
pub(crate) fn farming() -> &'static FarmingTable {
    static T: OnceLock<FarmingTable> = OnceLock::new();
    T.get_or_init(|| serde_json::from_str(include_str!("farming.json")).expect("landuse/farming.json"))
}
pub(crate) fn cultures() -> &'static BTreeMap<String, Farming> {
    #[derive(Deserialize)]
    struct Entry {
        landuse: Farming,
    }
    #[derive(Deserialize)]
    struct Catalogue {
        cultures: BTreeMap<String, Entry>,
    }
    static T: OnceLock<BTreeMap<String, Farming>> = OnceLock::new();
    T.get_or_init(|| {
        let c: Catalogue = serde_json::from_str(include_str!("../urban/catalogue.json")).expect("catalogue cultures landuse");
        c.cultures.into_iter().map(|(k, e)| (k, e.landuse)).collect()
    })
}
/// A culture's farming with its model and grazing mode resolved.
pub(crate) struct Culture {
    pub farming: &'static Farming,
    pub model: &'static Model,
    pub grazing: &'static Grazing,
}
impl Culture {
    pub fn of(name: &str) -> Self {
        let (c, t) = (cultures(), farming());
        let farming = c.get(name).unwrap_or(&c[&t.default]);
        Self { farming, model: &t.models[&farming.model], grazing: &t.grazing_modes[&farming.grazing] }
    }
    /// Weight of a special class here: the culture's weight times what the climate zone allows.
    pub fn special(&self, biome: &Biome, class: &str) -> f64 {
        self.farming.special.get(class).copied().unwrap_or(0.0) * biome.allows(class)
    }
    /// Field system of a region around `at`: the culture's shares, jittered by a regional noise so neighbouring
    /// regions tend to share a system, and drawn with `draw` (uniform in [0, 1)). A system that makes a special class
    /// (terraces, paddies) counts only as far as the climate zone allows that class.
    pub fn system(&self, biome: &Biome, at: Point, jitter: &Noise, draw: f64) -> (&'static str, &'static System) {
        let t = farming();
        let weights: Vec<(&'static str, &'static System, f64)> = self
            .farming
            .field_systems
            .iter()
            .enumerate()
            .map(|(k, (name, &w))| {
                let system = &t.field_systems[name];
                let allowed = match system.class.as_deref() {
                    None | Some("pasture") => 1.0,
                    Some(class) => biome.allows(class),
                };
                let j = (t.jitter.amount * jitter.noise(at.x / t.jitter.scale + 17.0 * k as f64, at.y / t.jitter.scale - 5.0 * k as f64)).exp();
                (name.as_str(), system, w * allowed * j)
            })
            .collect();
        let total: f64 = weights.iter().map(|w| w.2).sum();
        let mut left = draw * total;
        for &(name, system, w) in &weights {
            if left < w {
                return (name, system);
            }
            left -= w;
        }
        // Every system of the culture needs a class this climate refuses: the neutral irregular blocks.
        ("irregular-blocks", &t.field_systems["irregular-blocks"])
    }
}
/// The culture of each place of the map: the settlement nearest in units of its ring scale (`rural_farms::culture_at`),
/// the map's culture without settlements.
pub(crate) struct CultureMap {
    places: Vec<(Point, f64, usize)>,
    pub cultures: Vec<Culture>,
    default: usize,
}
impl CultureMap {
    pub fn new(input: &Input) -> Self {
        let mut names: Vec<String> = vec![s(&input.options["culture"]).to_string()];
        let mut places = vec![];
        for st in arr(&input.geometry["settlements"]).iter().filter(|st| s(&st["detail"]) != "farmstead") {
            let name = s(&st["culture"]);
            let k = names.iter().position(|n| n == name).unwrap_or_else(|| {
                names.push(name.to_string());
                names.len() - 1
            });
            places.push((serde_json::from_value(st["center"].clone()).unwrap_or_default(), super::rural::ring_scale(num(&st["population"])), k));
        }
        Self { places, cultures: names.iter().map(|n| Culture::of(n)).collect(), default: 0 }
    }
    pub fn index(&self, p: Point) -> usize {
        let mut best = (f64::INFINITY, self.default);
        for &(c, scale, k) in &self.places {
            let d = geom::dist(p, c) / scale;
            if d < best.0 {
                best = (d, k);
            }
        }
        best.1
    }
    pub fn at(&self, p: Point) -> &Culture {
        &self.cultures[self.index(p)]
    }
    /// Culture index on a coarse lattice of `stride` cells over the `n`×`n` raster, for per-cell lookups.
    pub fn lattice(&self, n: usize, cell: f64, stride: usize) -> (Vec<u8>, usize) {
        let m = n.div_ceil(stride);
        let mut out = vec![0_u8; m * m];
        par::for_each(&mut out, |i, k| {
            let (x, y) = ((i % m) * stride, (i / m) * stride);
            *k = self.index(geom::p((x as f64 + 0.5 * stride as f64) * cell, (y as f64 + 0.5 * stride as f64) * cell)) as u8;
        });
        (out, m)
    }
}

/// The class contract (`classes.json`): every class id with its parent (none for a base class). The web reads it; here
/// the tests check the raster kinds and the tables against it.
#[cfg(test)]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ClassEntry {
    #[serde(default)]
    pub parent: Option<String>,
    #[allow(dead_code)]
    pub group: String,
}
#[cfg(test)]
pub(crate) fn classes() -> &'static BTreeMap<String, ClassEntry> {
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Contract {
        #[allow(dead_code)]
        about: String,
        classes: BTreeMap<String, ClassEntry>,
    }
    static T: OnceLock<BTreeMap<String, ClassEntry>> = OnceLock::new();
    T.get_or_init(|| serde_json::from_str::<Contract>(include_str!("classes.json")).expect("landuse/classes.json").classes)
}
