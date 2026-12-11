//! Seeded variety inside each biome × culture recipe (docs/LANDUSE_BY_BIOME_CULTURE_DESIGN.md), by the culture of the
//! place (`CultureMap`), what the climate zone allows (`Biome::allows`) and the site; shares vary by region through
//! low-frequency noise. After the crop budget, `refine` turns raster cells of the grazed classes into paddock, common
//! grazing, summer pasture and hay meadow. The special crops are chosen per parcel (`Specials`), never per cell, so they
//! keep the shape of the orchard and field parcels: vineyards and olive groves among the orchards, a few vineyards on
//! sunny field slopes, market gardens on the fields by the town and the water, beside the town's own gardens.
use super::{
    profile::{Biome, Culture, CultureMap},
    *,
};
use std::collections::BTreeMap;

pub(super) struct Site<'a> {
    pub input: &'a Input,
    pub biome: &'a Biome,
    pub cultures: &'a CultureMap,
    /// Distance (m) to the nearest farm.
    pub d_farm: &'a [f32],
    /// Travel cost from the settlements (m).
    pub u_dist: &'a [f32],
    /// Smoothed slope (m/m).
    pub slope: &'a [f32],
    /// Irrigation of arid land (`suitability::fresh_supply`: 1 river lift, 2 spring or oasis); empty elsewhere.
    pub supply: &'a [u8],
    pub field_max: f64,
    pub pasture_max: f64,
    pub u2: f64,
    pub u3: f64,
    pub u4: f64,
}

/// Uniform-like value in [0, 1] of a noise field at a metric scale.
pub(super) fn share_noise(noise: &Noise, x: f64, y: f64, scale: f64, offset: f64) -> f64 {
    0.5 + 0.5 * (4.0 * noise.fbm(x / scale + offset, y / scale - 0.7 * offset, 2)).tanh()
}
/// Share of a grazing class: the grazing mode's share, the weight of grazing in the agricultural model, what the zone
/// allows and the culture's own weight for the class when it names one.
fn grazing_share(c: &Culture, biome: &Biome, class: &str, mode: f64) -> f64 {
    (mode * c.model.grazing * biome.allows(class) * c.farming.special.get(class).map_or(1.0, |w| 0.5 + w)).min(1.0)
}

pub(super) fn refine(site: &Site, cls: &mut [u8], rr: &Rng, stats: &mut BTreeMap<String, f64>) {
    let input = site.input;
    let (n, cell) = (input.w, input.cell);
    let stride = ((400.0 / cell).round() as usize).max(1);
    let (lattice, m) = site.cultures.lattice(n, cell, stride);
    // High ground for summer pasture: the upper quarter of the land, at least 200 m above the lowlands.
    let mut heights: Vec<f32> = (0..cls.len()).step_by(7).filter(|&i| input.water[i] == 0).map(|i| input.height[i]).collect();
    heights.sort_by(f32::total_cmp);
    let q = |p: f64| heights.get((heights.len() as f64 * p) as usize).copied().unwrap_or(f32::INFINITY) as f64;
    let high = q(0.75).max(q(0.1) + 200.0);
    let noise = Noise::new(rr.fork("diversity"));
    par::for_each(cls, |i, k| {
        if ![2, 3, 8].contains(k) {
            return;
        }
        let (x, y) = (i % n, i / n);
        let c = &site.cultures.cultures[lattice[(y / stride) * m + x / stride] as usize];
        let (wx, wy) = ((x as f64 + 0.5) * cell, (y as f64 + 0.5) * cell);
        let t = |scale: f64, offset: f64| share_noise(&noise, wx, wy, scale, offset);
        let u = site.u_dist[i] as f64;
        let biome = site.biome;
        let summer = || grazing_share(c, biome, "summer-pasture", c.grazing.summer);
        *k = match *k {
            // Mown meadow near the farms and villages: the mode's hay share times the model's (no hay in a pastoral or
            // foraging economy), in patches of about a kilometre; the rest stays grazed riverside meadow.
            2 => {
                let hay = c.grazing.hay_meadow * c.model.hay_meadow * biome.allows("hay-meadow");
                if u < site.u3 && t(900.0, 41.0) < hay { 10 } else { 2 }
            }
            3 => {
                let reach = c.grazing.paddock_reach * c.model.grazing * (0.75 + 0.5 * t(150.0, 53.0));
                if biome.allows("paddock") > 0.0 && (site.d_farm[i] as f64) < reach {
                    11
                } else if input.height[i] as f64 > high && u > site.u2 && t(600.0, 67.0) < summer() {
                    13
                } else if u > site.u2 * (1.0 + 0.3 * noise.noise(wx / 700.0, wy / 700.0)) && t(520.0, 79.0) < grazing_share(c, biome, "common-grazing", c.grazing.common_fringe) {
                    12
                } else {
                    3
                }
            }
            8 => {
                if input.height[i] as f64 > high && (input.slope[i] as f64) < 1.5 * site.pasture_max && t(600.0, 67.0) < summer() { 13 } else { 8 }
            }
            k => k,
        };
    });
    let ha = cell * cell / 1e4;
    let mut counts = [0_usize; KINDS.len()];
    for &k in cls.iter() {
        counts[k as usize] += 1;
    }
    for k in 10..KINDS.len() {
        if counts[k] > 0 {
            stats.insert(format!("diversity.{}Ha", KINDS[k]), (counts[k] as f64 * ha).round());
        }
    }
}

/// Special crops chosen per parcel, at its centroid: the culture's weight times what the zone allows, clustered by a
/// regional noise (about a kilometre) so the vineyards of a district stand together.
pub(super) struct Specials {
    noise: Noise,
}
/// Site of a parcel for its special crop.
pub(super) struct Spot {
    pub at: Point,
    /// Exposure in [-1, 1] (`suitability::aspect` with weight 1: positive faces south).
    pub sun: f64,
    pub slope: f64,
    /// By the town (garden belt) or by water within the field reach: market gardens.
    pub market: bool,
}
impl Specials {
    pub fn new(rr: &Rng) -> Self {
        Self { noise: Noise::new(rr.fork("specials")) }
    }
    fn t(&self, at: Point, scale: f64, offset: f64) -> f64 {
        share_noise(&self.noise, at.x, at.y, scale, offset)
    }
    /// An orchard parcel: vineyard (sunny ground preferred), olive grove, palm garden or orchard.
    pub fn orchard(&self, c: &Culture, biome: &Biome, spot: &Spot) -> &'static str {
        let vine = c.special(biome, "vineyard") * (0.6 + spot.sun.max(0.0));
        let olive = c.special(biome, "olive");
        let palm = c.special(biome, "palm-garden");
        let pick = self.t(spot.at, 900.0, 23.0) * (1.0 + vine + olive + palm);
        if pick < vine {
            "vineyard"
        } else if pick < vine + olive {
            "olive"
        } else if pick < vine + olive + palm {
            "palm-garden"
        } else {
            "orchard"
        }
    }
    /// A field parcel: a vineyard on a sunny slope, a market garden by the town or the water, else a field.
    pub fn field(&self, c: &Culture, biome: &Biome, spot: &Spot, field_max: f64) -> &'static str {
        let vine = c.special(biome, "vineyard");
        if vine > 0.0 && spot.slope > 0.03 && spot.slope < 1.3 * field_max && spot.sun > 0.2 && self.t(spot.at, 700.0, 11.0) < 0.5 * vine {
            "vineyard"
        } else if spot.market && self.t(spot.at, 600.0, 37.0) < 0.6 * c.special(biome, "market-garden") {
            "market-garden"
        } else {
            "field"
        }
    }
}
