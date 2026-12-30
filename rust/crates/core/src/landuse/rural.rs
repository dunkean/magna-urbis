use super::{
    boolean::{self as bo, Op},
    fields::{self, Context, Net},
    geom::*,
    raster::*,
    profile::{Biome, CultureMap, Orientation},
    suitability::{self, FORBIDDEN},
    *,
};
use std::{collections::BTreeMap, f64::consts::PI};
#[derive(Clone, Default, Deserialize)]
pub(crate) struct Road {
    pub path: Polygon,
    pub width: f64,
    #[serde(default)]
    pub kind: String,
}
pub(crate) fn roads(input: &Input) -> Vec<Road> {
    serde::Deserialize::deserialize(&input.geometry["roads"]).unwrap_or_default()
}
pub(crate) fn plan(input: &Input) -> &Value {
    input.plan.as_ref().unwrap_or(&Value::Null)
}
pub(crate) fn ring_scale(pop: f64) -> f64 {
    if pop < 15.0 {
        450.0
    } else {
        1200.0 * (pop.max(15.0) / 100.0).powf(0.23)
    }
}
fn cultivation_scale(pop: f64) -> f64 {
    ring_scale(pop).max((pop.max(1.0) * 1800.0 / PI).sqrt() / 0.42)
}
/// Share (0.05–1) of the fields a full map would give the town that this map holds: plan `farmlandShare`, 1 when
/// absent. A map cropped from a larger countryside lowers it so the window keeps the full map's field density.
pub(crate) fn farmland_share(plan: &Value) -> f64 {
    plan["farmlandShare"].as_f64().filter(|v| v.is_finite()).map_or(1.0, |v| v.clamp(0.05, 1.0))
}

/// Leave the narrowest scraps open for access, and use the larger uncultivated corners as copses in wooded climates.
fn field_margin_kind(region: &Region, wooded_climate: bool) -> &'static str {
    let bounds = bbox(&region.outer);
    let area = region_area(region);
    let span = (bounds.x1 - bounds.x0).hypot(bounds.y1 - bounds.y0);
    if wooded_climate && area >= 100.0 && area >= 4.0 * span {
        "forest"
    } else {
        "pasture"
    }
}
/// Trace one cell under a surveyed town, as for river banks. The exact
/// footprint is cut from every parcel below. Only use original neighbours
/// outside the footprint: a field must never propagate across a village.
fn trace_crop_edges(classes: &mut [u8], built: &[u8], n: usize, blocked: impl Fn(usize) -> bool) {
    for (i, &inside) in built.iter().enumerate() {
        if inside == 0 || classes[i] != 0 || blocked(i) {
            continue;
        }
        for j in allocation::adjacent(i, n) {
            if built[j] == 0 && cultivated(base(classes[j]))
            {
                classes[i] = classes[j];
                break;
            }
        }
    }
}

/// Twice area / perimeter tends to the usable width of a long ribbon,
/// including bends and courtyards that fool a bounding rectangle.
fn field_breadth(r: &Region) -> f64 {
    let boundary: f64 = std::iter::once(&r.outer).chain(&r.holes)
        .map(|ring| ring.iter().zip(ring.iter().cycle().skip(1)).map(|(&a, &b)| dist(a, b)).sum::<f64>())
        .sum();
    2.0 * region_area(r) / boundary.max(1.0)
}

pub(crate) struct Soil<'a> {
    input: &'a Input,
    noise: &'a Noise,
    grid: (usize, usize, f64, f64, f64),
    normalized: bool,
}
impl<'a> Soil<'a> {
    pub(crate) fn new(input: &'a Input, noise: &'a Noise) -> Self {
        Self {
            input,
            noise,
            normalized: yes(&input.soil_context["normalized"]),
            grid: (
                num(&input.soil_context["w"]) as usize,
                num(&input.soil_context["h"]) as usize,
                num(&input.soil_context["cell"]),
                num(&input.soil_context["x0"]),
                num(&input.soil_context["y0"]),
            ),
        }
    }
    pub(crate) fn at(&self, x: f64, y: f64) -> f64 {
        let i = self.input;

        if i.soil.is_empty() {
            return self.noise.fbm(x / 380.0, y / 380.0, 3);
        }
        let (w, h, cell, origin_x, origin_y) = self.grid;
        if w == 0 || h == 0 || w.checked_mul(h) != Some(i.soil.len()) || cell <= 0.0 {
            return f64::NAN;
        }
        let gx = ((x - origin_x) / cell - 0.5).clamp(0.0, w as f64 - 1.0);
        let gy = ((y - origin_y) / cell - 0.5).clamp(0.0, h as f64 - 1.0);
        let (x0, y0) = (gx.floor() as usize, gy.floor() as usize);
        let (x1, y1) = ((x0 + 1).min(w - 1), (y0 + 1).min(h - 1));
        let (tx, ty) = (gx - x0 as f64, gy - y0 as f64);
        let fertility = (i.soil[y0 * w + x0] as f64 * (1.0 - tx) + i.soil[y0 * w + x1] as f64 * tx) * (1.0 - ty)
            + (i.soil[y1 * w + x0] as f64 * (1.0 - tx) + i.soil[y1 * w + x1] as f64 * tx) * ty;
        if self.normalized { 2.0 * fertility - 1.0 } else { fertility }
    }

    fn drainage_at(&self, x: f64, y: f64) -> Option<f64> {
        let drainage = &self.input.soil_drainage;
        if drainage.is_empty() {
            return None;
        }
        let (w, h, cell, origin_x, origin_y) = self.grid;
        if w == 0 || h == 0 || w.checked_mul(h) != Some(drainage.len()) || cell <= 0.0 {
            return Some(f64::NAN);
        }
        let gx = ((x - origin_x) / cell).floor().clamp(0.0, w as f64 - 1.0) as usize;
        let gy = ((y - origin_y) / cell).floor().clamp(0.0, h as f64 - 1.0) as usize;
        Some(drainage[gy * w + gx] as f64)
    }
}
fn component(c: &[u8], seen: &mut [bool], seed: usize, n: usize) -> Vec<usize> {
    let k = c[seed];
    let mut comp = vec![];
    let mut stack = vec![seed];
    seen[seed] = true;
    while let Some(i) = stack.pop() {
        comp.push(i);
        let (x, y) = ((i % n) as isize, (i / n) as isize);
        for d in (0..8).step_by(2) {
            let (xx, yy) = (x + D8[d].0, y + D8[d].1);
            if xx < 0 || yy < 0 || xx >= n as isize || yy >= n as isize {
                continue;
            }
            let j = yy as usize * n + xx as usize;
            if !seen[j] && c[j] == k {
                seen[j] = true;
                stack.push(j);
            }
        }
    }
    comp
}
/// Smoothed stand score from which dense wood claims cultivated land (natural classes turn to wood from 0.22).
pub(crate) const DENSE_WOOD: f32 = 0.45;
/// Cultivated classes (fields, orchards, gardens, enclosed fields) that dense wood takes back.
pub(crate) fn cultivated(k: u8) -> bool {
    [1, 5, 6, 9].contains(&k)
}
/// Cells where the wood wins over cultivation: the smoothed stand score and all its 8 neighbours are at least
/// DENSE_WOOD, so a field is never riddled with single forest cells and only the inside of a dense wood converts.
pub(crate) fn dense_wood(stands: &[f32], n: usize) -> Vec<bool> {
    (0..stands.len())
        .map(|i| stands[i] >= DENSE_WOOD && neighbours(i, n).all(|j| stands[j] >= DENSE_WOOD))
        .collect()
}
/// Cultivated cells the wood takes back: whole connected holdings of one class (4-connected components of the class
/// raster) whose cells are mostly dense wood. A holding is kept or given up entire, so the rule never carves a parcel
/// border cell by cell; the fields and parcels drawn later keep their own geometry.
pub(crate) fn wood_claims(cls: &[u8], dense: &[bool], n: usize) -> Vec<bool> {
    let mut claimed = vec![false; cls.len()];
    let mut seen = vec![false; cls.len()];
    for i in 0..cls.len() {
        if seen[i] || !cultivated(cls[i]) {
            continue;
        }
        let comp = component(cls, &mut seen, i, n);
        if 2 * comp.iter().filter(|&&j| dense[j]).count() > comp.len() {
            for j in comp {
                claimed[j] = true;
            }
        }
    }
    claimed
}
fn neighbours(i: usize, n: usize) -> impl Iterator<Item = usize> {
    let (x, y) = ((i % n) as isize, (i / n) as isize);
    D8.into_iter().filter_map(move |(dx, dy)| {
        let (xx, yy) = (x + dx, y + dy);
        (xx >= 0 && yy >= 0 && xx < n as isize && yy < n as isize)
            .then_some((yy * n as isize + xx) as usize)
    })
}
pub fn generate_rural(input: &Input) -> Result<RuralOutput, String> {
    input.validate(true)?;
    let clock = timing::Clock::new();
    let mut lap = timing::Lap::new("rural");
    let (n, cell) = (input.w, input.cell);
    let total = n * n;
    let s_map = input.map_size;
    let g = &input.geometry;
    let pl = plan(input);
    let planned = input.plan.is_some();
    let root = Rng::new(&input.seed);
    let rr = root.fork("rural");
    let intensity = pl["farmingIntensity"]
        .as_f64()
        .map_or_else(|| smooth(rr.fork("farming-intensity").float(), 0.20, 0.80), |v| v.clamp(0.0, 100.0) / 100.0);
    let opening = smooth(intensity, 0.30, 1.0);
    let noise = Noise::new(rr.fork("noise"));
    let soil = Soil::new(input, &noise);
    let roads = roads(input);
    let b = input.biome.as_str();
    let biome = Biome::of(b, s(&input.options["climate"]));
    let surface = !biome.underground;
    let climate = biome.climate;
    // Field-margin copses invent no woodland: retained forest controls (Render3D) without any stand give none.
    let margin_copses = climate.slope_wood && (input.natural_forest.is_empty() || input.natural_forest.iter().any(|&v| v >= 0.22));
    // Seeded variety inside each biome × culture recipe (field systems, grazing, special classes); off, the classes are
    // those of the biome tables alone.
    let diversity = input.options["landuseDiversity"].as_bool().unwrap_or(true) && surface;
    let cultures = CultureMap::new(input);
    let mut stats = BTreeMap::new();
    let mut road_m = vec![0; total];
    let mut road_ang_c = vec![0_f32; total];
    let mut excl = vec![0; total];
    for rd in &roads {
        for a in rd.path.windows(2) {
            let ang = (a[1].y - a[0].y).atan2(a[1].x - a[0].x).rem_euclid(PI);
            near_line(a, n, n, cell, cell * 0.7, |i| {
                road_m[i] = 1;
                road_ang_c[i] = ang as f32;
            });
        }
        near_line(
            &rd.path,
            n,
            n,
            cell,
            rd.width / 2.0 + 0.75 * cell + 3.0,
            |i| excl[i] = 1,
        );
    }
    let (d_road, road_ang) = distance_field(&road_m, n, n, cell, Some(&road_ang_c));
    // The drawn water is the one water authority (ground::water_regions): no class is decided on a cell whose centre
    // lies in it or in the water raster (sea, lake and river cells alike), and every traced region is cut by it below.
    let water_geo = ground::water_regions(input);
    let mut drawn = vec![0_u8; total];
    raster_regions(&water_geo, n, n, cell, &mut drawn);
    // A river cell of the raster is water only without drawn water: the coarse raster channel strays from the drawn
    // river, and the drawn one decides. Sea, lake and cave-rock cells always stay out.
    let geo = !water_geo.is_empty();
    let wet: Vec<u8> = (0..total)
        .map(|i| u8::from(drawn[i] != 0 || (input.water[i] != 0 && (input.water[i] != 3 || !geo))))
        .collect();
    lap.lap("roads");
    let secondary: Vec<_> = arr(&g["settlements"])
        .iter()
        .filter(|v| !yes(&v["main"]))
        .collect();
    let urban = &g["urban"];
    let lm = if input.options["mapSize"].is_null() {
        s_map
    } else {
        (s_map * 2.0).min(if planned {
            cultivation_scale(num(&pl["population"]))
        } else {
            ring_scale(urban["population"].as_f64().unwrap_or(100.0))
        })
    };
    let reserve_cost = 1.25 * num(&g["site"]["reserveRadius"]);
    let cost = &input.cost;
    let mut reserve = vec![0; total];
    let open_town = planned
        || s(&urban["archetype"]) == "town"
            && !yes(&urban["renderHints"]["openGround"])
            && !yes(&urban["renderHints"]["stilts"])
            && !arr(&urban["walls"])
                .iter()
                .any(|w| s(&w["role"]).is_empty() || ["town", "outer"].contains(&s(&w["role"])))
            && !arr(&urban["phases"]).iter().any(|p| yes(&p["walled"]))
            && !arr(&urban["lines"])
                .iter()
                .any(|l| s(&l["kind"]) == "hedge");
    let mut cover_reserve: Option<Vec<u8>> = None;
    let mut u_dist = vec![0_f32; total];
    let empty_main = if planned {
        arr(&pl["footprint"]).is_empty()
    } else {
        urban.is_object() && !urban["macro"].is_object() && arr(&urban["buildings"]).is_empty()
    };
    let built = if planned {
        regions(&pl["footprint"])
    } else if empty_main {
        vec![]
    } else {
        regions(&urban["footprintH"])
    };
    let rural_res = regions(&urban["ruralReserve"]);
    let foot = if !empty_main && !rural_res.is_empty() {
        bo::safe(&built, &rural_res, Op::Union)
    } else {
        built
    };
    // Crops can meet the surveyed boundary. Keep the larger setback for
    // siting farm buildings, and for unsurveyed places and fortifications.
    let mut crop_limit = None;
    if !foot.is_empty() {
        let rings = foot
            .iter()
            .flat_map(|r| std::iter::once(r.outer.clone()).chain(r.holes.clone()))
            .collect::<Vec<_>>();
        rasterize(&rings, n, n, cell, &mut reserve);
        if surface && planned && arr(&urban["walls"]).is_empty() {
            crop_limit = Some(reserve.clone());
        }
        if open_town {
            cover_reserve = Some(reserve.clone());
        }
        let margin = if arr(&urban["walls"]).is_empty() {
            5.0
        } else {
            14.0
        } + 0.5 * cell;
        let (d_res, val) = distance_field(&reserve, n, n, cell, Some(cost));
        for i in 0..total {
            if (d_res[i] as f64) <= margin {
                reserve[i] = 1;
            }
            if let Some(cr) = &mut cover_reserve {
                if (d_res[i] as f64) <= margin {
                    let wx = (i % n) as f64 * cell + 0.5 * cell;
                    let wy = (i / n) as f64 * cell + 0.5 * cell;
                    let cm = 0.5 * cell + 2.0 + noise.noise(wx / 40.0, wy / 40.0);
                    if (d_res[i] as f64) <= cm {
                        cr[i] = 1;
                    }
                }
            }
            u_dist[i] = (0.0_f64
                .max((cost[i] as f64).min(1e5) - if val[i].is_nan() { 0.0 } else { val[i] as f64 }))
                as f32;
        }
    } else if !empty_main {
        for i in 0..total {
            if (cost[i] as f64) <= reserve_cost {
                reserve[i] = 1;
            }
            u_dist[i] = ((cost[i] as f64).min(1e5) - reserve_cost) as f32;
        }
    } else {
        u_dist.fill(1e5);
    }
    lap.lap("reserve");
    let mut cover_footprints = foot.clone();
    // Cells of farmstead settlements: their households farm the land around them.
    let mut farm_src = vec![0_u8; total];
    if !secondary.is_empty() {
        let mut src = vec![0; total];
        let mut res_sec = vec![0; total];
        let mut scale = vec![0_f32; total];
        let mut own = vec![0; total];
        for st in &secondary {
            let k = lm
                / if planned {
                    cultivation_scale(num(&st["population"]))
                } else {
                    ring_scale(num(&st["population"]))
                };
            let su = &st["urban"];
            let empty =
                su.is_object() && !su["macro"].is_object() && arr(&su["buildings"]).is_empty();
            let key = s(&st["key"]);
            let own_plan = pl["settlementFootprints"].get(key);
            let mut own_foot = if let Some(v) = own_plan {
                regions(v)
            } else if s(&st["detail"]) == "farmstead" {
                vec![piece(circle(
                    serde_json::from_value(st["center"].clone()).unwrap_or_default(),
                    20.0,
                    12,
                ))]
            } else if empty {
                vec![]
            } else {
                let foot = regions(&su["footprintH"]);
                if !foot.is_empty() {
                    foot
                } else {
                    let e = poly(&st["extent"]);
                    if e.len() >= 3 { vec![piece(e)] } else { vec![] }
                }
            };
            let rr_ = regions(&su["ruralReserve"]);
            if !empty && !rr_.is_empty() {
                own_foot = bo::safe(&own_foot, &rr_, Op::Union);
            }
            cover_footprints.extend(own_foot.clone());
            let rings: Vec<_> = own_foot
                .iter()
                .flat_map(|r| std::iter::once(r.outer.clone()).chain(r.holes.clone()))
                .collect();
            if rings.is_empty() {
                continue;
            }
            rasterize(&rings, n, n, cell, &mut own);
            let bb = bbox(&rings.iter().flatten().copied().collect::<Vec<_>>());
            let x0 = ((bb.x0 / cell).floor() - 1.0).max(0.0) as isize;
            let x1 = ((bb.x1 / cell).ceil() + 1.0).min(n as f64 - 1.0) as isize;
            let y0 = ((bb.y0 / cell).floor() - 1.0).max(0.0) as isize;
            let y1 = ((bb.y1 / cell).ceil() + 1.0).min(n as f64 - 1.0) as isize;
            for y in y0..=y1 {
                for x in x0..=x1 {
                    let i = y as usize * n + x as usize;
                    if own[i] == 0 {
                        continue;
                    }
                    own[i] = 0;
                    src[i] = 1;
                    scale[i] = k as f32;
                    if s(&st["detail"]) != "farmstead" {
                        res_sec[i] = 1;
                        if let Some(limit) = &mut crop_limit {
                            limit[i] = 1;
                        }
                    } else {
                        farm_src[i] = 1;
                    }
                }
            }
        }
        let (d_res, _) = distance_field(&res_sec, n, n, cell, None);
        let (d_sec, val) = distance_field(&src, n, n, cell, Some(&scale));
        let warp = Noise::new(rr.fork("clearing"));
        for i in 0..total {
            if (d_res[i] as f64) <= 5.0 + 0.5 * cell {
                reserve[i] = 1;
                if let Some(cr) = &mut cover_reserve {
                    cr[i] = 1;
                }
            }
            let wx = (i % n) as f64 * cell + 0.5 * cell;
            let wy = (i / n) as f64 * cell + 0.5 * cell;
            let u2 = d_sec[i] as f64
                * val[i] as f64
                * (1.0 + 0.38 * warp.fbm(wx / 650.0, wy / 650.0, 3));
            if u2 < (u_dist[i] as f64) {
                u_dist[i] = u2 as f32;
            }
        }
    }
    lap.lap("secondary");
    let mut farm_reserve = reserve.clone();
    let activity_reserve = if surface { regions(&pl["activityReserve"]) } else { Vec::new() };
    let activity_mask = if activity_reserve.is_empty() {
        Vec::new()
    } else {
        let mut mask = vec![0; total];
        raster_regions(&activity_reserve, n, n, cell, &mut mask);
        for (requirement, &active) in farm_reserve.iter_mut().zip(&mask) {
            *requirement |= active;
        }
        mask
    };
    for u in ground::layers(input) {
        if u["macro"].is_object()
            && arr(&u["macro"]["quarters"]).iter().any(|q| {
                s(&q["kind"]) == "quarter" && arr(&q["lab"]).iter().any(|l| num(l) == -1.0)
            })
        {
            for ph in regions(&u["footprintH"]) {
                for ring in std::iter::once(&ph.outer).chain(&ph.holes) {
                    if ring.len() >= 3 {
                        near_line(
                            &closed(ring),
                            n,
                            n,
                            cell,
                            21.0 + std::f64::consts::SQRT_2 * cell,
                            |i| farm_reserve[i] = 1,
                        );
                    }
                }
            }
        }
    }
    let slope_l = blur(
        &input.slope,
        n,
        n,
        ((45.0 / cell + 0.5).floor() as usize).max(1),
        1,
    );
    let mut near_sl = vec![];
    for i in (0..total).step_by(3) {
        if input.water[i] == 0 && (cost[i] as f64) < 0.5 * lm {
            near_sl.push(slope_l[i] as f64);
        }
    }
    near_sl.sort_by(f64::total_cmp);
    let qs = |p: f64| {
        if near_sl.is_empty() {
            0.05
        } else {
            near_sl[(near_sl.len() as f64 * p).floor() as usize]
        }
    };
    let mountain = s(&input.options["relief"]) == "mountains";
    let field_cap = if mountain { 0.26_f64 } else { 0.15 };
    let field_max = 0.06_f64.max(field_cap.min(qs(0.42)));
    let pasture_max = (field_max + 0.03).max(if mountain { 0.5_f64 } else { 0.3 }.min(qs(0.82)));
    stats.insert(
        "fieldMaxSlope".into(),
        (field_max * 1000.0 + 0.5).floor() / 1000.0,
    );
    let farm_clock = timing::Clock::new();
    let (mut farmsteads, farm_mask) = super::rural_farms::generate(
        input,
        &rr,
        &soil,
        &roads,
        &slope_l,
        &farm_reserve,
        &u_dist,
        lm,
        pasture_max,
        &mut stats,
    );
    stats.insert("ms.lu.pre".into(), clock.ms());
    stats.insert("ms.lu.farms".into(), farm_clock.ms());
    lap.lap("slope+farms");
    let class_clock = timing::Clock::new();
    let mut d_farm = vec![1e9_f32; total];
    for fm in &farmsteads {
        let p: Point = serde_json::from_value(fm["pos"].clone()).unwrap_or_default();
        let (cx, cy) = ((p.x / cell).floor() as isize, (p.y / cell).floor() as isize);
        let r = (200.0 / cell).ceil() as isize + 1;
        for y in (cy - r).max(0)..=(cy + r).min(n as isize - 1) {
            for x in (cx - r).max(0)..=(cx + r).min(n as isize - 1) {
                let d = ((x as f64 + 0.5) * cell - p.x).hypot((y as f64 + 0.5) * cell - p.y);
                let i = y as usize * n + x as usize;
                if d < d_farm[i] as f64 {
                    d_farm[i] = d as f32;
                }
            }
        }
    }
    let boc_noise = Noise::new(rr.fork("bocage"));
    let bocage = |wx: f64, wy: f64, dw: f64| {
        let base = 0.35 * (1.0 - (dw / 450.0).min(1.0)) + 0.45 * (0.5 - wx / s_map)
            - if mountain { 0.2 } else { 0.0 };
        if base + 0.5 <= 0.4 {
            -1.0
        } else {
            base + 0.5 * boc_noise.fbm(wx / 900.0, wy / 900.0, 2)
        }
    };
    let mut cls = vec![0_u8; total];
    let hb = blur(
        &input.height,
        n,
        n,
        ((300.0 / cell + 0.5).floor() as usize).max(2),
        2,
    );
    let mut prom_vals = vec![];
    for i in (0..total).step_by(5) {
        let p = input.height[i] as f64 - hb[i] as f64;
        if p > 0.0 && input.water[i] == 0 {
            prom_vals.push(p);
        }
    }
    prom_vals.sort_by(f64::total_cmp);
    let prom_hi = 4.0_f64.max(if prom_vals.is_empty() {
        8.0
    } else {
        prom_vals[(prom_vals.len() as f64 * 0.75).floor() as usize]
    });
    let sea = input.sea_fraction > 0.02;
    let multi = !secondary.is_empty();
    let stride = (380.0 / (4.0 * cell)).floor().clamp(1.0, 8.0) as usize;
    let sgw = ((n - 1) as f64 / stride as f64).ceil() as usize + 2;
    let mut soil_g = vec![0_f32; sgw * sgw];
    par::for_each(&mut soil_g, |i, out| {
        let (gx, gy) = (i % sgw, i / sgw);
        *out = soil.at(
            (gx * stride) as f64 * cell + 0.5 * cell,
            (gy * stride) as f64 * cell + 0.5 * cell,
        ) as f32;
    });
    let soil_at = |x: f64, y: f64| {
        let fx = x / stride as f64;
        let fy = y / stride as f64;
        let x0 = fx.floor();
        let y0 = fy.floor();
        let tx = fx - x0;
        let ty = fy - y0;
        let o = y0 as isize * sgw as isize + x0 as isize;
        let get = |i: isize| soil_g.get(i as usize).copied().unwrap_or(f32::NAN) as f64;
        (get(o) * (1.0 - tx) + get(o + 1) * tx) * (1.0 - ty)
            + (get(o + sgw as isize) * (1.0 - tx) + get(o + sgw as isize + 1) * tx) * ty
    };
    let u1 = if planned {
        140.0_f64.min(0.04 * lm + 30.0)
    } else {
        0.05 * lm + 30.0
    };
    let u2 = if planned {
        320.0_f64.min(0.11 * lm)
    } else {
        0.11 * lm
    };
    let u3 = 0.42 * lm;
    let u4 = 0.55 * lm;
    // Keep the nominal extent of the old field rings as an independent area ceiling.
    let field_envelope_cells = ((PI / (cell * cell))
        * (u3.powi(2) + secondary.iter().map(|st| {
            let pop = num(&st["population"]);
            let scale = if planned { cultivation_scale(pop) } else { ring_scale(pop) };
            (0.42 * scale).powi(2)
        }).sum::<f64>())).floor().min(total as f64) as usize;
    let farmland_share = farmland_share(pl);
    // A map cropped from a larger countryside (`farmlandShare` < 1) holds that share of the fields a full map would
    // give the town: the ceiling is taken from the field rings unclipped by this map, then scaled. The garden and
    // orchard belts (u1, u2) keep this map's rings.
    let field_envelope_cells = if farmland_share < 1.0 {
        let full = if input.options["mapSize"].is_null() {
            s_map
        } else if planned {
            cultivation_scale(num(&pl["population"]))
        } else {
            ring_scale(urban["population"].as_f64().unwrap_or(100.0))
        };
        ((PI / (cell * cell))
            * ((0.42 * full).powi(2) + secondary.iter().map(|st| {
                let pop = num(&st["population"]);
                let scale = if planned { cultivation_scale(pop) } else { ring_scale(pop) };
                (0.42 * scale).powi(2)
            }).sum::<f64>())
            * farmland_share).floor().min(total as f64) as usize
    } else {
        field_envelope_cells
    };
    let verge = |u: f64| if u > u3 * 0.6 { biome.verge_far } else { biome.verge };
    let cave = |k: u8, water: f64, slope: f64, u: f64| biome.cave_garden.as_ref().map_or(k, |g| cave_kind(k, g, water, slope, u, u3));
    // Riverside meadow: the floodplain of real rivers, sized by the river (floodplain_meadow), not a d_water buffer.
    let flood = floodplain_meadow(input, n, n, cell);
    // Working reach: rural classes are human use and exist only within the travel cost u4 (0.55 lm, the outer ring
    // of the settlements' land); beyond it the land is wild, unclassified unless it is wood.
    let beyond = |u: f64, soil: f64| u > u4 * (1.0 + 0.2 * soil);
    par::for_each(&mut cls, |i, class| {
        let (x, y) = (i % n, i / n);
        let dw = input.d_water[i] as f64;
        if wet[i] != 0
            || cover_reserve.as_ref().unwrap_or(&reserve)[i] != 0
            || farm_mask[i] == 1
        {
            return;
        }
        let (wx, wy) = ((x as f64 + 0.5) * cell, (y as f64 + 0.5) * cell);
        let sl = slope_l[i] as f64;
        let hab = input.hab[i] as f64;
        let u = u_dist[i] as f64;
        let soil = soil_at(x as f64, y as f64);
        let prom = input.height[i] as f64 - hb[i] as f64;
        let gb = || noise.fbm(wx / 110.0 + 40.0, wy / 110.0 - 17.0, 2);
        let gc = || noise.fbm(wx / 70.0 - 9.0, wy / 70.0 + 5.0, 2);
        if surface {
            *class = if flood[i] {
                2
            } else if let Some(dry) = climate.dry_pasture_soil {
                if soil > dry && sl < pasture_max { 3 } else { 8 }
            } else if sl > pasture_max || (prom > prom_hi * 1.15 && sl > field_max) {
                climate.steep_class
            } else if beyond(u, soil) {
                if !input.natural_forest.is_empty() || biome.wild_wood {
                    4
                } else {
                    0
                }
            } else if sl > field_max && soil > 0.15 && climate.slope_wood {
                4
            } else if soil < -0.15 || gb() > 0.35 {
                8
            } else {
                3
            };
            return;
        }
        let mut k = if hab < 1.4
            && sl < 0.02
            && dw < 150.0
            && gb()
                > -0.15
                    - if sea && input.d_sea[i] < 200.0 {
                        0.25
                    } else {
                        0.0
                    } {
            7
        } else if flood[i] && sl < 0.5 * field_max {
            2
        } else if sl > pasture_max || (prom > prom_hi * 1.15 && sl > field_max) {
            4
        } else if farm_mask[i] == 2 {
            if gc() > 0.0 { 5 } else { 6 }
        } else if planned && u < u1 && sl < field_max {
            if d_road[i] < 85.0 && soil > -0.35 {
                6
            } else if d_road[i] < 190.0 && soil > -0.15 {
                5
            } else {
                1
            }
        } else if u < u1 && sl < field_max {
            if d_road[i] < 80.0 && gc() > -0.05 {
                6
            } else {
                5
            }
        } else if planned && u < u2 && sl < field_max {
            if d_road[i] < 240.0 && soil > -0.05 {
                5
            } else if soil > -0.35 {
                1
            } else {
                2
            }
        } else if u < u2 && sl < field_max {
            if gc() > 0.05 {
                5
            } else if gc() > -0.35 {
                1
            } else {
                2
            }
        } else if beyond(u, soil) {
            // Wild land: wood where the soil carries it (the forest pass below refines it from the stand score).
            let wooded = if multi { soil > -0.45 } else { soil > 0.0 };
            if !input.natural_forest.is_empty() || wooded { 4 } else { 0 }
        } else if sl > field_max {
            if soil > 0.15 { 4 } else { 3 }
        } else if u < u3 * (1.0 + 0.28 * soil) && soil > -0.6 {
            1
        } else if u < u4 * (1.0 + 0.2 * soil) {
            if soil < -0.05 || gb() > 0.35 { 8 } else { 3 }
        } else if soil > 0.0 {
            4
        } else {
            3
        };
        if k != 0 {
            k = cave(k, dw, sl, u);
        }
        if k == 1 {
            let e = pl["fieldEnclosure"].as_f64();
            let g = e.map(|e| (e / 0.4).min(3.0)).unwrap_or(1.0);
            let close = if e.is_some_and(|e| e <= 0.02) {
                false
            } else {
                (d_farm[i] as f64) < 190.0 * g && (d_farm[i] as f64) < (115.0 + 75.0 * gc()) * g
                    || u < 0.17 * lm * g && gb() > -0.3
                    || bocage(wx, wy, dw) > e.map(|e| 0.4 + 1.5 * (0.4 - e)).unwrap_or(0.4)
            };
            if close {
                k = 9;
            }
        }
        if excl[i] != 0 && !natural(k) {
            k = verge(u);
        }
        *class = k;
    });
    lap.lap("classes");
    if !surface {
        let fm: Vec<_> = cls.iter().map(|&k| u8::from(k == 1 || k == 9)).collect();
        let (df, _) = distance_field(&fm, n, n, cell, None);
        for i in 0..total {
            if cls[i] != 4 || df[i] > 95.0 {
                continue;
            }
            let (wx, wy) = (((i % n) as f64 + 0.5) * cell, ((i / n) as f64 + 0.5) * cell);
            let a = noise.fbm(wx / 95.0 + 200.0, wy / 95.0 + 77.0, 2);
            if a > 0.05
                && (df[i] as f64) < 30.0 + 90.0 * a
                && (slope_l[i] as f64) < field_max * 1.15
                && input.hab[i] > 2.5
            {
                cls[i] = 9;
            }
        }
    }
    for _ in 0..2 {
        let mut tmp = cls.clone();
        for y in 1..n - 1 {
            for x in 1..n - 1 {
                let i = y * n + x;
                if cls[i] == 0 {
                    continue;
                }
                let mut counts = [0; 10];
                for j in neighbours(i, n) {
                    counts[cls[j] as usize] += 1;
                }
                let mut bk = cls[i];
                let mut bc = counts[bk as usize];
                for k in 1..10 {
                    if counts[k] > bc {
                        bc = counts[k];
                        bk = k as u8;
                    }
                }
                if bk != cls[i] && bc >= 5 {
                    tmp[i] = bk;
                }
            }
        }
        cls = tmp;
    }
    let mut seen = vec![false; total];
    let min_cells = 6_usize.max((1500.0 / (cell * cell) + 0.5).floor() as usize);
    for seed in 0..total {
        if cls[seed] == 0 || seen[seed] {
            continue;
        }
        let k = cls[seed];
        let comp = component(&cls, &mut seen, seed, n);
        if comp.len() >= min_cells || planned && [5, 6].contains(&k) && comp.len() >= 2 {
            continue;
        }
        let mut counts = [0; 10];
        for &i in &comp {
            for j in neighbours(i, n) {
                let v = cls[j];
                if v != k {
                    counts[v as usize] += 1;
                }
            }
        }
        let (mut bk, mut bc) = (0, 0);
        for v in 1..10 {
            if counts[v] > bc {
                bc = counts[v];
                bk = v as u8;
            }
        }
        for i in comp {
            cls[i] = bk;
        }
    }
    for i in 0..total {
        if excl[i] != 0 && cls[i] != 0 && !natural(cls[i]) {
            cls[i] = verge(u_dist[i] as f64);
        }
        if !surface && cls[i] == 6 {
            cls[i] = cave(6, input.d_water[i] as f64, slope_l[i] as f64, u_dist[i] as f64);
        }
    }
    lap.lap("smooth+components");
    let natural_ground = ground::urban_natural_ground(input);
    let landscape_ground = urban_landscape_ground(input, false);
    let mut cover_ground = natural_ground.clone();
    cover_ground.extend(landscape_cover_ground(input, &landscape_ground));
    lap.lap("ground");
    let mut urban_cover = Vec::new();
    if !cover_ground.is_empty() {
        if cover_reserve.is_none() {
            cover_reserve = Some(reserve.clone());
        }
        let mut mask = vec![0; total];
        raster_regions(&cover_ground, n, n, cell, &mut mask);
        let src: Vec<_> = cls.iter().map(|&k| u8::from(k != 0)).collect();
        let carry: Vec<_> = cls.iter().map(|&k| k as f32).collect();
        let (_, nearest) = distance_field(&src, n, n, cell, Some(&carry));
        for i in 0..total {
            let dw = input.d_water[i] as f64;
            if mask[i] == 0
                || cls[i] != 0
                || wet[i] != 0
                || excl[i] != 0
                || farm_mask[i] == 1
            {
                continue;
            }
            let near = nearest[i] as u8;
            if near == 0 {
                continue;
            }
            let sl = slope_l[i] as f64;
            let hab = input.hab[i] as f64;
            let prom = input.height[i] as f64 - hb[i] as f64;
            let mut k = if natural(near) { near } else { 3 };
            if sl > pasture_max || prom > prom_hi * 1.15 && sl > field_max {
                // As in the surface classes above: steep ground carries wood only in a temperate climate.
                k = if surface { climate.steep_class } else { 4 };
            } else if k == 7 && (hab >= 4.5 || dw >= 240.0) {
                k = 2;
            }
            if !surface {
                k = cave(k, dw, sl, u_dist[i] as f64);
            }
            if natural(k) {
                cls[i] = k;
            }
        }
        if surface {
            urban_cover = mask;
        }
    }
    lap.lap("cover");
    let mut compact_wood = Vec::new();
    if !input.natural_forest.is_empty() {
        let stands = blur(&input.natural_forest, n, n, 3, 2);
        let local = blur(
            &input.height,
            n,
            n,
            ((110.0 / cell + 0.5).floor() as usize).max(2),
            2,
        );
        let edge = Noise::new(rr.fork("stand-edge"));
        let (mut sum, mut count) = (0.0, 0);
        for i in (0..total).step_by(7) {
            if input.water[i] == 0 {
                sum += (input.height[i] as f64 - local[i] as f64).abs();
                count += 1;
            }
        }
        let relief = 0.5_f64.max(2.2 * sum / (count.max(1) as f64));
        let dense = dense_wood(&stands, n);
        let claimed = if surface {
            compact_wood = dense;
            Vec::new()
        } else {
            wood_claims(&cls, &dense, n)
        };
        par::for_each(&mut cls, |i, class| {
            let spur = ((input.height[i] as f64 - local[i] as f64) / relief).clamp(-1.0, 1.0);
            let score = (stands[i] as f64
                + 0.12
                    * edge.fbm(
                        ((i % n) as f64 + 0.5) * cell / 190.0,
                        ((i / n) as f64 + 0.5) * cell / 190.0,
                        4,
                    )
                - 0.17 * spur) as f32;
            let sl = input.slope[i] as f64;
            if surface {
                if wet[i] != 0 || farm_mask[i] == 1
                    || cover_reserve.as_ref().unwrap_or(&reserve)[i] != 0
                {
                    return;
                }
                if compact_wood[i] || (*class != 2 && score >= 0.22) {
                    *class = 4;
                } else if *class == 4 && sl < pasture_max {
                    *class = if u_dist[i] as f64 > u4 { 0 } else { 3 };
                }
                return;
            }
            if *class == 0 {
                return;
            }
            if !natural(*class) {
                if sl > field_cap || !cost[i].is_finite() && secondary.is_empty() {
                    *class = 3;
                } else {
                    // The wood wins: a holding lying mostly in dense wood is given up whole.
                    if claimed[i] {
                        *class = 4;
                    }
                    return;
                }
            }
            if *class == 4 && (score as f64) < 0.22 {
                // Thin stands beyond the working reach are wild open land, not commons or pasture.
                *class = if u_dist[i] as f64 > u4 { 0 } else if sl > pasture_max { 8 } else { 3 };
            } else if u_dist[i] as f64 > u4 && *class != 7 && score as f64 >= 0.22 {
                *class = 4;
            }
        });
    }
    let hsm = blur(&input.height, n, n, 2, 2);
    // Irrigated land of an arid climate (suitability::fresh_supply): crops, then oases and huertas (special::place).
    let supply = if surface && climate.irrigated_only { suitability::fresh_supply(input) } else { Vec::new() };
    let mut arable_quality = if surface { vec![FORBIDDEN; total] } else { Vec::new() };
    let mut uncultivated = Vec::new();
    if surface {
        let wet_ground = suitability::wet_ground(input, &slope_l, &hb, field_max);
        for i in 0..total {
            if wet[i] == 0 && cover_reserve.as_ref().unwrap_or(&reserve)[i] == 0 && farm_mask[i] != 1 {
                if wet_ground[i] != 0 {
                    cls[i] = wet_ground[i];
                } else if flood[i] {
                    cls[i] = 2;
                } else if cls[i] == 2 {
                    // A smoothed meadow edge does not make an otherwise dry terrace wet.
                    cls[i] = 3;
                }
            }
        }
        let mut seen = vec![false; total];
        for seed in 0..total {
            if cls[seed] != 7 || seen[seed] {
                continue;
            }
            let comp = component(&cls, &mut seen, seed, n);
            if (comp.len() as f64) * cell * cell < 12000.0 {
                for i in comp {
                    cls[i] = 2;
                }
            }
        }
        uncultivated = cls.clone();
        let score_clock = timing::Clock::new();
        let enclosure = pl["fieldEnclosure"].as_f64().unwrap_or(0.4).clamp(0.0, 1.0);
        let groves = Noise::new(rr.fork("retained-groves"));
        let horticulture = if yes(&pl["denserSmallholdings"]) { 0.05 } else { 0.0 };
        par::for_each2(&mut cls, &mut arable_quality, |i, class, score| {
            let irrigation = supply.get(i).copied().unwrap_or_default();
            // The broad riverside-meadow estimate reaches dry terraces, too. Exclude
            // low ground there and let soil and drainage decide on higher terraces.
            if wet[i] != 0 || crop_limit.as_ref().unwrap_or(&reserve)[i] != 0 || excl[i] != 0 || farm_mask[i] == 1
                || urban_cover.get(i).is_some_and(|&k| k != 0)
                || activity_mask.get(i).is_some_and(|&k| k != 0)
                || wet_ground[i] != 0 || flood[i] && input.hab[i] < 2.0
                || climate.irrigated_only && irrigation == 0
            {
                return;
            }
            let (x, y) = ((i % n) as f64, (i / n) as f64);
            let (wx, wy) = ((x + 0.5) * cell, (y + 0.5) * cell);
            let dw = input.d_water[i] as f64;
            let hab = input.hab[i] as f64;
            let prom = (input.height[i] - hb[i]) as f64;
            let sample = soil_at(x, y);
            let fertility = if input.soil.is_empty() {
                0.62 + 0.19 * sample - 0.18 * smooth(prom, 5.0, 45.0)
            } else {
                0.5 + 0.5 * sample
            };
            let drainage = soil.drainage_at(wx, wy).unwrap_or_else(|| suitability::drainage(dw, hab, prom));
            let q = suitability::quality(input.slope[i] as f64, slope_l[i] as f64, field_max, field_cap, fertility, drainage);
            if q < 0.0 {
                return;
            }
            let grade = slope_l[i] as f64;
            if compact_wood.get(i).copied().unwrap_or(false)
                && (opening == 0.0
                    || !climate.open_woods
                    || grade > 0.06
                    || q < (0.78 - 0.23 * opening) as f32
                    || groves.noise(wx / 240.0, wy / 240.0) > -0.7 + 1.18 * opening)
            {
                return;
            }
            let preference = q as f64 + suitability::aspect(climate.aspect, &hsm, i, n, cell);
            if preference < climate.crop_preference {
                return;
            }
            let farm_access = 1.0 - smooth(d_farm[i] as f64, 30.0, 175.0);
            let road_access = 1.0 - smooth(d_road[i] as f64, 20.0, 145.0);
            let fringe = if irrigation == 0 { 170.0 } else { 350.0 };
            let home_access = 1.0 - smooth(u_dist[i] as f64, 22.0, fringe);
            let direct = farm_access.max(road_access * 0.82).max(home_access * 0.78);
            let garden = noise.fbm(wx / 70.0 - 9.0, wy / 70.0 + 5.0, 2);
            let horticulture_quality = preference + 0.17 * direct + horticulture;
            // Good arable soil can still be too far from water to work as a kitchen garden. An orchard is rainfed
            // (drainage and aspect already rank it in `q`) except on the steppe, and stands by the farm or village
            // that tends it rather than along every road.
            let watered = dw < 250.0;
            let rainfed = watered || climate.rainfed_orchards;
            let homestead = farm_access.max(home_access * 0.78);
            *class = if irrigation != 0 {
                if grade > 0.055 || direct < 0.18 {
                    return;
                }
                let spring = if irrigation == 2 { 0.16 } else { 0.0 };
                if garden + 0.35 * farm_access + spring > 0.1 { 6 } else { 5 }
            } else if watered && direct > 0.40 && horticulture_quality + 0.13 * garden > 0.82 {
                6
            } else if rainfed && homestead > 0.20 && horticulture_quality - 0.13 * garden > 0.77 {
                5
            } else if enclosure > 0.02 && boc_noise.fbm(wx / 640.0, wy / 640.0, 2)
                + 0.55 * enclosure + 0.23 * farm_access + climate.close_bias > 0.49 + 0.15 * opening
            {
                9
            } else {
                1
            };
            *score = q;
        });
        stats.insert("ms.lu.suitability".into(), score_clock.ms());
    }
    lap.lap("forest+wet");
    let activity_cells = activity_mask.iter().filter(|&&k| k != 0).count();
    for (i, &k) in activity_mask.iter().enumerate() {
        if k != 0 {
            cls[i] = 0;
        }
    }
    stats.insert("activity.maskCells".into(), activity_cells as f64);
    stats.insert("activity.reserveHa".into(), activity_reserve.iter().map(region_area).sum::<f64>() / 1e4);
    if surface {
        let main_pop = if planned {
            num(&pl["population"])
        } else if empty_main {
            0.0
        } else {
            urban["population"].as_f64().unwrap_or(100.0)
        };
        allocation::Surface {
            input,
            quality: &arable_quality,
            fallback: &uncultivated,
            wet: &wet,
            road: &d_road,
            farm: &d_farm,
            farm_reserve: &farm_reserve,
            market: &u_dist,
            soils: &soil,
            roads: &roads,
            slope: &slope_l,
            ring: lm,
            envelope: field_envelope_cells,
            farmland_share,
            intensity,
            main_pop,
            secondary: &secondary,
            holding_ha: biome.holding_ha,
            crop_share: if diversity { cultures.cultures[0].model.crop_share } else { 1.0 },
        }
        .allocate(&mut cls, &rr, &mut farmsteads, &mut stats);
    } else {
        // The cave economy keeps the specialized fungal cultivation and holding rules.
        const FARM_REACH: f64 = 800.0;
        const BASE_HA_PER_HEAD: f64 = 0.7;
        let crop_surplus = pl["cropSurplus"].as_f64().unwrap_or(0.2).clamp(0.0, 3.0);
        let crop = |k: u8| [1, 5, 6, 9].contains(&k);
        let mut farm_m = farm_src;
        for i in 0..total {
            if farm_mask[i] == 1 {
                farm_m[i] = 1;
            }
        }
        let (d_village, _) = distance_field(&reserve, n, n, cell, None);
        let (d_farmer, _) = distance_field(&farm_m, n, n, cell, None);
        let main_pop = if planned {
            num(&pl["population"])
        } else if empty_main {
            0.0
        } else {
            urban["population"].as_f64().unwrap_or(100.0)
        };
        let people = main_pop + secondary.iter().map(|st| num(&st["population"])).sum::<f64>();
        let budget =
            (people * BASE_HA_PER_HEAD * (1.0 + crop_surplus) * farmland_share * 1e4 / (cell * cell)).ceil() as usize;
        // The places that work fields from their reserve (farmstead places farm from `farm_m`):
        // centre and walking reach by size. The nearest centre sets a cell's reach.
        let places: Vec<(Point, f64)> = arr(&g["settlements"])
            .iter()
            .filter(|st| s(&st["detail"]) != "farmstead")
            .filter_map(|st| {
                let c: Point = serde_json::from_value(st["center"].clone()).ok()?;
                let pop = if yes(&st["main"]) { main_pop } else { num(&st["population"]) };
                Some((c, working_reach(pop)))
            })
            .collect();
        let main_reach = working_reach(main_pop);
        let reach_at = |i: usize| -> f64 {
            let q = p(((i % n) as f64 + 0.5) * cell, ((i / n) as f64 + 0.5) * cell);
            places
                .iter()
                .min_by(|a, b| dist(a.0, q).total_cmp(&dist(b.0, q)))
                .map_or(main_reach, |&(_, r)| r)
        };
        // Farming households and the land they work: one holding each.
        let households = rural_households(
            arr(&g["settlements"])
                .iter()
                .map(|st| if yes(&st["main"]) { main_pop } else { num(&st["population"]) })
                .chain((arr(&g["settlements"]).iter().all(|st| !yes(&st["main"]))).then_some(main_pop)),
        );
        let holding = ((biome.holding_ha * 1e4 / (cell * cell)).round() as usize).max(1);
        let labour = (households * holding as f64).ceil() as usize;
        // Uncropped land of the settlements: pasture on the surface, the wild cave floor (8) in the Underdark, where
        // there is no pasture, meadow or forest.
        let under = !surface;
        let grazed = if under { 8 } else { 3 };
        let (mut worked, mut far) = (vec![], vec![]);
        for i in 0..total {
            if !crop(cls[i]) {
                continue;
            }
            let near = d_farmer[i] as f64 / FARM_REACH;
            let reach = if near <= 1.0 { near } else { near.min(d_village[i] as f64 / reach_at(i)) };
            if reach <= 1.0 {
                worked.push((reach as f32, i));
            } else {
                far.push(i);
            }
        }
        worked.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        // Food need and farming hands both bound the worked land.
        let keep = worked.len().min(budget).min(labour);
        let mut surplus = worked.len() - keep;
        for &(_, i) in &worked[keep..] {
            cls[i] = grazed;
        }
        let mut left = budget.saturating_sub(keep);
        // Households left for new farms: those not already busy on worked land, less the farms
        // already drawn.
        let free_households = (households - (keep as f64 / holding as f64).ceil()).max(0.0) as usize;
        let mut max_farms = free_households.saturating_sub(farmsteads.len());
        // Underdark: the fungal farms are the cultivated land of the cave towns; a farm out on the cave floor is rare
        // (`cave_farm_cap`), never one per free household.
        if under {
            max_farms = max_farms.min(cave_farm_cap(people).saturating_sub(farmsteads.len()));
        }
        // Out of reach: suited land (good soil, gentle slope, dry, habitable) gets farmers while
        // the budget and the households last, nearest to the market first; each new farm claims
        // one holding within its reach (`claim_holdings`).
        let suited = |i: usize| {
            input.water[i] == 0
                && input.d_water[i] >= 40.0
                && input.hab[i] >= 0.8
                && (slope_l[i] as f64) < 0.8 * field_max
                && soil_at((i % n) as f64, (i / n) as f64) > -0.05
        };
        let mut state = vec![0_u8; total];
        let mut cand = vec![];
        for &i in &far {
            if suited(i) {
                state[i] = 1;
                cand.push((u_dist[i], i));
            }
        }
        cand.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        let order: Vec<usize> = cand.iter().map(|&(_, c)| c).collect();
        let claims = claim_holdings(&order, &mut state, n, cell, FARM_REACH, holding, max_farms, &mut left);
        let sites: Vec<Point> = claims
            .iter()
            .map(|(c, _)| p(((c % n) as f64 + 0.5) * cell, ((c / n) as f64 + 0.5) * cell))
            .collect();
        let mut unreached = 0;
        for &i in &far {
            match state[i] {
                2 => {}
                1 => {
                    cls[i] = grazed;
                    surplus += 1;
                }
                _ => {
                    // No farmer reaches it: wood or wild land.
                    cls[i] = if !under && soil_at((i % n) as f64, (i / n) as f64) > 0.0 { 4 } else { 0 };
                    unreached += 1;
                }
            }
        }
        let (added, built) = if sites.is_empty() {
            (vec![], vec![])
        } else {
            super::rural_farms::add_for_demand(
                input,
                &rr,
                &soil,
                &roads,
                &slope_l,
                &farm_reserve,
                &u_dist,
                lm,
                &farmsteads,
                &sites,
            )
        };
        // A holding whose farm could not be built is nobody's field: back to pasture.
        let mut orphan = 0usize;
        for ((_, cells), _) in claims.iter().zip(&built).filter(|(_, ok)| !**ok) {
            for &j in cells {
                cls[j] = grazed;
                orphan += 1;
            }
        }
        surplus += orphan;
        clear_added_farms(&mut cls, &added, n, cell);
        let ha = cell * cell / 1e4;
        stats.insert("field.people".into(), people.round());
        stats.insert("field.cropSurplus".into(), crop_surplus);
        stats.insert("field.budgetHa".into(), (budget as f64 * ha).round());
        stats.insert("field.unreachedHa".into(), (unreached as f64 * ha).round());
        stats.insert("field.surplusHa".into(), (surplus as f64 * ha).round());
        stats.insert("field.demandSites".into(), sites.len() as f64);
        stats.insert("field.demandFarms".into(), added.len() as f64);
        stats.insert("field.households".into(), households.round());
        stats.insert("field.holdingHa".into(), (holding as f64 * ha * 10.0).round() / 10.0);
        stats.insert("field.labourHa".into(), (labour as f64 * ha).round());
        stats.insert("field.orphanHa".into(), (orphan as f64 * ha).round());
        farmsteads.extend(added);
    }
    // Under the drawn water next to land, cells take the class of the nearest land cell: traced regions then run under
    // the banks and the exact water cut below draws every land/water limit, along the drawn bank instead of a staircase
    // of cells beside it. Only cells inside the drawn water: a water cell of the raster alone has no geometry to cut it
    // and stays unclassified. Done after the budget, so water never counts as cultivated area.
    if !water_geo.is_empty() {
        let src: Vec<u8> = cls.iter().map(|&k| u8::from(k != 0)).collect();
        let carry: Vec<f32> = cls.iter().map(|&k| k as f32).collect();
        let (d, near) = distance_field(&src, n, n, cell, Some(&carry));
        let held = cover_reserve.as_ref().unwrap_or(&reserve);
        for i in 0..total {
            if cls[i] == 0
                && drawn[i] != 0
                && (d[i] as f64) <= 1.5 * cell
                && held[i] == 0
                && farm_mask[i] != 1
                && activity_mask.get(i).copied().unwrap_or(0) == 0
            {
                cls[i] = near[i] as u8;
            }
        }
    }
    // The farms left the raster with a rim (farm_cells): traced from it, every class stopped one or two cells short of a
    // lot or a drive, a patch of bare ground around each farm that grew with the map. Those cells take the nearest class
    // and the exact lot and drive cuts below (farm_cuts) draw the limit. Done after the budget, as for the water.
    if !farmsteads.is_empty() {
        let taken = farm_cells(&farmsteads, n, cell);
        let src: Vec<u8> = cls.iter().map(|&k| u8::from(k != 0)).collect();
        let carry: Vec<f32> = cls.iter().map(|&k| k as f32).collect();
        let (d, near) = distance_field(&src, n, n, cell, Some(&carry));
        let held = cover_reserve.as_ref().unwrap_or(&reserve);
        for i in 0..total {
            if cls[i] == 0
                && taken[i] == 1
                && wet[i] == 0
                && excl[i] == 0
                && held[i] == 0
                && activity_mask.get(i).copied().unwrap_or(0) == 0
                && (d[i] as f64) <= 2.5 * cell
            {
                cls[i] = near[i] as u8;
            }
        }
    }
    // Keep the old verge extension underground. Surface class exclusions already accounted
    // for the verge before the crop budget.
    if !surface {
        let src: Vec<u8> = (0..total).map(|i| u8::from(cls[i] != 0 && excl[i] == 0)).collect();
        let carry: Vec<f32> = cls.iter().map(|&k| k as f32).collect();
        let (d, near) = distance_field(&src, n, n, cell, Some(&carry));
        for i in 0..total {
            let k = near[i] as u8;
            if excl[i] != 0 && cls[i] != 0 && !cultivated(cls[i]) && cultivated(k) && (d[i] as f64) <= 2.0 * cell {
                cls[i] = k;
            }
        }
    }
    // The special classes (special.rs) follow the same switch, underground too.
    let special_on = input.options["landuseDiversity"].as_bool().unwrap_or(true);
    let site = diversity::Site { input, biome: &biome, cultures: &cultures, d_farm: &d_farm, u_dist: &u_dist, slope: &slope_l, supply: &supply, field_max, pasture_max, u2, u3, u4 };
    if diversity {
        diversity::refine(&site, &mut cls, &rr, &mut stats);
    }
    if special_on {
        special::place(&site, &mut cls, &rr, &mut stats);
    }
    if let Some(limit) = crop_limit {
        trace_crop_edges(&mut cls, &limit, n, |i| {
            wet[i] != 0 || excl[i] != 0 || farm_mask[i] == 1
                || urban_cover.get(i).is_some_and(|&k| k != 0)
                || activity_mask.get(i).is_some_and(|&k| k != 0)
        });
    }
    stats.insert("ms.lu.classes".into(), class_clock.ms());
    lap.lap("budget");
    // Special crops per parcel (diversity::Specials): the parcel's culture, exposure, slope and whether it lies by the
    // town or the water.
    let specials = diversity::Specials::new(&rr);
    let spot = |at: Point| {
        let i = idx(at, n, n, cell);
        let u = u_dist[i] as f64;
        diversity::Spot { at, sun: suitability::aspect(1.0, &hsm, i, n, cell), slope: slope_l[i] as f64, market: u < 1.6 * u2 || (input.d_water[i] as f64) < 250.0 && u < u3 }
    };
    let vector_clock = timing::Clock::new();
    let min_area = 1200.0_f64.max(2.2 * cell * cell);
    let mut areas = vec![];
    let mut field_regions = vec![];
    let mut close_regions = vec![];
    // Terrace, paddy and fishpond regions (special::contoured): partitioned, then cut along the contours.
    let mut contour_regions: Vec<(&'static str, Region)> = vec![];
    let mut horticulture: Vec<(u8, Region)> = vec![];
    let mut counts = BTreeMap::new();
    let warp_noise = Noise::new(rr.fork("warp"));
    // The warp is a field-scale irregularity in metres, the same on every map: the cell staircase is straightened before
    // it (straighten_traced). A warp that followed the cell (up to 30 m on a wavelength of 2.5 cells) turned every limit
    // and every hole of a large map into a noisy blob.
    const WAMP: f64 = 3.0;
    let ex_m: Vec<_> = (0..total).map(|i| cls[i] == 0 || excl[i] != 0).collect();
    let ex_dist = |q: Point| {
        let i = idx(q, n, n, cell);
        let (cx, cy) = ((i % n) as isize, (i / n) as isize);
        let mut best = 3.0 * cell;
        for yy in (cy - 3).max(0)..=(cy + 3).min(n as isize - 1) {
            for xx in (cx - 3).max(0)..=(cx + 3).min(n as isize - 1) {
                if !ex_m[yy as usize * n + xx as usize] {
                    continue;
                }
                best = best
                    .min(((xx as f64 + 0.5) * cell - q.x).hypot((yy as f64 + 0.5) * cell - q.y));
            }
        }
        best
    };
    let warp_ring = |r: &Polygon| {
        let mut dense = vec![];
        for i in 0..r.len() {
            let (a, b) = (r[i], r[(i + 1) % r.len()]);
            let m = (dist(a, b) / 14.0).ceil().max(1.0) as usize;
            for k in 0..m {
                dense.push(lerp(a, b, k as f64 / m as f64));
            }
        }
        simplify(&dense, 0.35)
            .iter()
            .map(|q| {
                let a = WAMP * smooth(ex_dist(*q), 0.8 * cell, 2.4 * cell);
                p(
                    q.x + a * (warp_noise.noise(q.x / 90.0, q.y / 90.0) + 0.25 * warp_noise.noise(q.x / 34.0 + 5.0, q.y / 34.0)),
                    q.y + a * (warp_noise.noise(q.x / 90.0 + 31.0, q.y / 90.0 - 7.0) + 0.25 * warp_noise.noise(q.x / 34.0, q.y / 34.0 + 9.0)),
                )
            })
            .collect::<Polygon>()
    };
    // Every traced class limit is straightened before the warp (raster.rs straighten_traced): on a large map the cell
    // staircase drew field outlines as flat runs and steps. Roads, footprints, farms, activities and the drawn water cut
    // each class afterwards along their own geometry. A limit beside a water cell of the raster alone (no drawn water)
    // is straightened too: held on its cells, it kept the staircase along every such shore.
    // Planned tracks keep off the settlement footprints only around open towns (see protected_land below).
    let cover_foot: &[Region] = if cover_reserve.is_some() { &cover_footprints } else { &[] };
    let mut road_cuts = vec![];
    for rd in &roads {
        for ab in simplify(&rd.path, 0.75).windows(2) {
            let (a, b) = (ab[0], ab[1]);
            let len = dist(a, b);
            if len < 0.001 {
                continue;
            }
            let radius = rd.width / 2.0 + 2.0 + 0.75;
            road_cuts.push(piece(rect(
                (a.x + b.x) / 2.0,
                (a.y + b.y) / 2.0,
                len + 2.0 * radius,
                2.0 * radius,
                (b.y - a.y).atan2(b.x - a.x),
            )));
        }
    }
    // The farm lots and drives cut every class like the roads: excluded only on the raster, a field straightened and
    // warped past the cells spilled over the lot.
    road_cuts.extend(farm_cuts(&farmsteads));
    let mut failures = 0.0;
    let mut clip_dropped = 0.0;
    let windows: Vec<_> = (0..KINDS.len() as u8).map(|k| class_window(&cls, n, n, k)).collect();
    // Box indexes: the operands near a region come in their slice order, as the linear filters did.
    let road_index = bo::cut_index(&road_cuts);
    let foot_index = bo::cut_index(&cover_footprints);
    let ground_index = bo::cut_index(&cover_ground);
    let activity_index = bo::cut_index(&activity_reserve);
    // The drawn water, tiled over the land-use extent: every class is cut by it (fields never on a river or a lake).
    let lakes = windows
        .iter()
        .flatten()
        .map(|w| {
            bbox(&[
                p(w.x0 as f64 * cell, w.y0 as f64 * cell),
                p((w.x1 + 1) as f64 * cell, (w.y1 + 1) as f64 * cell),
            ])
            .grow(3.0 * cell + WAMP)
        })
        .reduce(|a, b| bbox(&[p(a.x0, a.y0), p(a.x1, a.y1), p(b.x0, b.y0), p(b.x1, b.y1)]))
        .map(|focus| ground::joined_water(&water_geo, focus))
        .unwrap_or_default();
    let lake_index = bo::cut_index(&lakes);
    let pieces = par::map(&(1..KINDS.len() as u8).collect::<Vec<_>>(), |&k| {
        let Some(win) = windows[k as usize] else {
            return (k, vec![], 0.0, 0.0);
        };
        let ind: Vec<_> = cls
            .iter()
            .map(|&v| if v == k { 1.0 } else { 0.0 })
            .collect();
        let threshold = if planned && [5, 6].contains(&base(k)) {
            300.0_f64.max(0.6 * cell * cell)
        } else {
            min_area
        };
        // Regions are independent (no random draw): warped and clipped in parallel, kept in order.
        let traced = vectorize(&ind, n, n, cell, threshold, win);
        let done = par::map(&traced, |r| {
            let mut failures = 0.0;
            let mut clip_dropped = 0.0;
            let warped = Region {
                outer: warp_ring(&straighten_traced(&r.outer, cell)),
                holes: r.holes.iter().map(|h| warp_ring(&straighten_traced(h, cell))).collect(),
            };
            let mut result = vec![warped.clone()];
            // Every class is cut by the settlement footprints, whether or not the main town is open: the raster
            // reserve around a village only covers the cells whose centres its footprint holds.
            {
                let box_ = bbox(&warped.outer);
                let near: Vec<_> =
                    foot_index.query(box_).into_iter().map(|i| cover_footprints[i].clone()).collect();
                if !near.is_empty() {
                    let clipped = bo::safe(&[warped.clone()], &near, Op::Difference);
                    if clipped.is_empty() {
                        let mut lost = false;
                        for y in 0..16 {
                            for x in 0..16 {
                                let p = p(
                                    box_.x0 + (x as f64 + 0.5) * (box_.x1 - box_.x0) / 16.0,
                                    box_.y0 + (y as f64 + 0.5) * (box_.y1 - box_.y0) / 16.0,
                                );
                                if inside(&warped, p) && !near.iter().any(|r| inside(r, p)) {
                                    lost = true;
                                    break;
                                }
                            }
                            if lost {
                                break;
                            }
                        }
                        if lost {
                            clip_dropped += 1.0;
                        }
                    }
                    result = clipped
                        .into_iter()
                        .filter(|r| region_area(r) >= 0.4 * min_area)
                        .collect();
                    if natural(k) {
                        let permission: Vec<_> = ground_index
                            .query(box_)
                            .into_iter()
                            .map(|i| cover_ground[i].clone())
                            .collect();
                        result.extend(
                            bo::safe(&[warped], &permission, Op::Intersection)
                                .into_iter()
                                .filter(|r| region_area(r) > 0.01),
                        );
                    }
                }
            }
            // Every class meets roads and water along their drawn geometry, never along raster cells.
            result = bo::cut_both(result, (&road_cuts, &road_index), (&lakes, &lake_index), &mut failures);
            (result, failures, clip_dropped)
        });
        let (mut rs, mut failures, mut clip_dropped) = (vec![], 0.0, 0.0);
        for (result, failed, dropped) in done {
            // Integer counts: the f64 sums do not depend on the order.
            failures += failed;
            clip_dropped += dropped;
            rs.extend(result);
        }
        (k, rs, failures, clip_dropped)
    });
    for (k, rs, failed, dropped) in pieces {
        if windows[k as usize].is_none() {
            continue;
        }
        failures += failed;
        clip_dropped += dropped;
        counts.insert(
            format!(
                "n.{}{}",
                KINDS[k as usize],
                if k == 9 { ".close" } else { "" }
            ),
            rs.len() as f64,
        );
        for r in rs {
            if k == 1 {
                field_regions.push(r);
            } else if k == 9 {
                close_regions.push(r);
            } else if special::contoured(k) {
                contour_regions.push((KINDS[k as usize], r));
            } else if planned && [5, 6].contains(&base(k)) && surface {
                horticulture.push((k, r));
            } else {
                let kind = if diversity && k == 5 {
                    let c = centroid(&r.outer);
                    specials.orchard(cultures.at(c), &biome, &spot(c))
                } else {
                    KINDS[k as usize]
                };
                let mut a = Area::new(kind, r);
                if !surface && k == 6 {
                    a.cultivation = Some("fungal".into());
                }
                areas.push(a);
            }
        }
    }
    if diversity {
        special::swidden(&site, &cls, &mut areas, &rr, &mut stats);
    }
    stats.insert("ms.lu.vector".into(), vector_clock.ms());
    let activity_clock = timing::Clock::new();
    if !activity_reserve.is_empty() {
        contour_regions = std::mem::take(&mut contour_regions)
            .into_iter()
            .flat_map(|(k, r)| cut_activity(r, &activity_reserve, &activity_index, &mut failures).into_iter().map(move |r| (k, r)))
            .collect();
        for regions in [&mut field_regions, &mut close_regions] {
            *regions = std::mem::take(regions)
                .into_iter()
                .flat_map(|r| cut_activity(r, &activity_reserve, &activity_index, &mut failures))
                .collect();
        }
        horticulture = horticulture
            .into_iter()
            .flat_map(|(k, r)| {
                cut_activity(r, &activity_reserve, &activity_index, &mut failures)
                    .into_iter()
                    .map(move |r| (k, r))
            })
            .collect();
        areas = areas
            .into_iter()
            .flat_map(|a| {
                cut_activity(a.region(), &activity_reserve, &activity_index, &mut failures)
                    .into_iter()
                    .map(move |r| Area { poly: r.outer, holes: r.holes, ..a.clone() })
            })
            .collect();
    }
    stats.insert("ms.lu.activityCut".into(), activity_clock.ms());
    lap.lap("vector");
    let fields_clock = timing::Clock::new();
    let mut ft_rng = rr.fork("furlong");
    let angle_noise = Noise::new(rr.fork("angle"));
    // Gradient of a plane at a point, by central differences over the neighbouring cells.
    let gradient = |plane: &[f32], x: f64, y: f64| {
        let cx = (x / cell).floor().max(1.0).min(n as f64 - 2.0) as usize;
        let cy = (y / cell).floor().max(1.0).min(n as f64 - 2.0) as usize;
        let (xl, xr, yu, yd) = (
            cx.saturating_sub(1),
            (cx + 1).min(n - 1),
            cy.saturating_sub(1),
            (cy + 1).min(n - 1),
        );
        let gx = (plane[cy * n + xr] as f64 - plane[cy * n + xl] as f64) / ((xr - xl) as f64 * cell);
        let gy = (plane[yd * n + cx] as f64 - plane[yu * n + cx] as f64) / ((yd - yu) as f64 * cell);
        (gx, gy)
    };
    let dir = |x: f64, y: f64| {
        let ci = idx(p(x, y), n, n, cell);
        let sl = slope_l[ci] as f64;
        let ws = smooth(sl, 0.022, 0.05);
        let (gx, gy) = gradient(&hsm, x, y);
        let a_s = gy.atan2(gx) + PI / 2.0;
        let wr = 1.0 - smooth(d_road[ci] as f64, 110.0, 300.0);
        let ar = road_ang[ci] as f64 + PI / 2.0;
        let an = angle_noise.fbm(x / 700.0, y / 700.0, 2) * 2.4;
        let fx = (1.0 - wr) * (2.0 * an).cos() + wr * (2.0 * ar).cos();
        let fy = (1.0 - wr) * (2.0 * an).sin() + wr * (2.0 * ar).sin();
        let vx = ws * (2.0 * a_s).cos() + (1.0 - ws) * fx;
        let vy = ws * (2.0 * a_s).sin() + (1.0 - ws) * fy;
        vy.atan2(vx) / 2.0
    };
    // The other orientation rules of the field systems (profile::Orientation); `dir` is the road rule.
    let blend = |a: f64, b: f64, w: f64| ((1.0 - w) * (2.0 * a).sin() + w * (2.0 * b).sin()).atan2((1.0 - w) * (2.0 * a).cos() + w * (2.0 * b).cos()) / 2.0;
    let dir_slope = |x: f64, y: f64| {
        let (gx, gy) = gradient(&hsm, x, y);
        blend(dir(x, y), gy.atan2(gx) + PI / 2.0, smooth(gx.hypot(gy), 0.004, 0.015))
    };
    let dir_cardinal = |x: f64, y: f64| 0.06 * angle_noise.fbm(x / 4000.0 + 50.0, y / 4000.0, 2);
    let dir_river = |x: f64, y: f64| {
        let (gx, gy) = gradient(&input.d_water, x, y);
        blend(dir(x, y), gy.atan2(gx), 1.0 - smooth(input.d_water[idx(p(x, y), n, n, cell)] as f64, 600.0, 1500.0))
    };
    let slope_at = |x: f64, y: f64| slope_l[idx(p(x, y), n, n, cell)] as f64;
    let strip_lod = input.strip_lod.as_ref().map(|v| {
        (
            serde::Deserialize::deserialize(&v["center"]).unwrap_or_default(),
            num(&v["radius"]),
        )
    });
    let lod = |p_: Point| {
        let (c, radius) = strip_lod.unwrap();
        dist(p_, c) < radius
    };
    let angle_sample = |x, y| angle_noise.noise(x, y);
    let mk_ctx = |closed| Context {
        dir: &dir,
        slope: &slope_at,
        closed,
        noise: &angle_sample,
        regular: planned,
        access: planned,
        min_area: None,
        strips_at: if input.strip_lod.is_some() {
            Some(&lod as &dyn Fn(Point) -> bool)
        } else {
            None
        },
        shape: fields::Shape::default(),
    };
    let mut net = Net::default();
    for (k, r) in &horticulture {
        let mut plots = Net::default();
        let ctx = Context {
            min_area: Some(100.0),
            ..mk_ctx(true)
        };
        let mut rng = rr.fork(&format!("horticulture:{}:{}", r.outer[0].x, r.outer[0].y));
        fields::partition_with_boundaries(
            r,
            &ctx,
            &mut rng,
            &mut plots,
            fields::HorticultureBoundary::SharedStations,
        );
        for fl in plots.furlongs {
            let c = centroid(&fl.region.outer);
            let kind = if diversity && *k == 5 { specials.orchard(cultures.at(c), &biome, &spot(c)) } else { KINDS[*k as usize] };
            let mut a = Area::new(kind, fl.region);
            a.strip_angle = Some(fl.row_angle);
            areas.push(a);
        }
        net.headlands.extend(plots.headlands);
        net.ways.extend(plots.ways);
        for r in plots.margins {
            let kind = field_margin_kind(&r, margin_copses);
            areas.push(Area::new(kind, r));
        }
    }
    let mut field_area = 0.0;
    let jitter = Noise::new(rr.fork("field-systems"));
    let mut systems: BTreeMap<&str, f64> = BTreeMap::new();
    // Each region is partitioned on its own random stream (seeded by its first vertex), in parallel, results merged in
    // order: one shared stream serialised the partition, 5 s of the 15 s of an all-paddy 100 km map.
    let region_rng = |what: &str, r: &Region| rr.fork(&format!("furlong:{what}:{}:{}", r.outer[0].x, r.outer[0].y));
    let merge = |net: &mut Net, part: Net| {
        net.furlongs.extend(part.furlongs);
        net.ways.extend(part.ways);
        net.headlands.extend(part.headlands);
        net.margins.extend(part.margins);
    };
    let field_parts = par::map(&field_regions, |r| {
        let mut part = Net::default();
        let mut rng = region_rng("field", r);
        if !diversity {
            fields::partition(r, &mk_ctx(false), &mut rng, &mut part);
            return (None, None, part);
        }
        // The field system of the region: drawn among the culture's, with regional variation (profile::Culture::system).
        let c = centroid(&r.outer);
        let culture = cultures.at(c);
        let draw = rr.fork(&format!("field-system:{}:{}", r.outer[0].x, r.outer[0].y)).float();
        let (name, system) = culture.system(&biome, c, &jitter, draw);
        if system.class.as_deref() == Some("pasture") {
            // A pastoral culture grazes the land it does not need for crops.
            return (Some(name), Some(Area::new(if biome.allows("common-grazing") > 0.0 { "common-grazing" } else { "pasture" }, r.clone())), part);
        }
        let farming = culture.farming;
        let strip = farming.strip;
        let orient: &dyn Fn(f64, f64) -> f64 = match system.orientation.unwrap_or(farming.orientation) {
            Orientation::Road => &dir,
            Orientation::Slope => &dir_slope,
            Orientation::Cardinal => &dir_cardinal,
            Orientation::River => &dir_river,
        };
        let ctx = Context {
            dir: orient,
            closed: system.closed,
            regular: system.regular || planned && !system.closed,
            shape: fields::Shape { scale: system.scale, length: (strip.length[0] + strip.length[1]) / 650.0, strip_w: (strip.width[0], strip.width[1]) },
            ..mk_ctx(false)
        };
        fields::partition(r, &ctx, &mut rng, &mut part);
        let enclosure = system.enclosure.as_deref().unwrap_or(farming.enclosure.as_str());
        for fl in &mut part.furlongs {
            fl.kind = system.class.as_deref();
            if !system.strips {
                fl.enclosed = enclosure != "none";
                fl.enclosure = Some(enclosure);
            }
        }
        (Some(name), None, part)
    });
    for (r, (name, pasture, part)) in field_regions.iter().zip(field_parts) {
        if let Some(name) = name {
            *systems.entry(name).or_default() += 1.0;
        }
        if let Some(a) = pasture {
            areas.push(a);
            continue;
        }
        field_area += region_area(r);
        merge(&mut net, part);
    }
    let close_parts = par::map(&close_regions, |r| {
        let mut part = Net::default();
        fields::partition(r, &mk_ctx(true), &mut region_rng("close", r), &mut part);
        if diversity {
            // The closes by the farms take the boundary of the local culture.
            let farming: &'static profile::Farming = cultures.at(centroid(&r.outer)).farming;
            let enclosure = farming.enclosure.as_str();
            for fl in &mut part.furlongs {
                fl.enclosed = enclosure != "none";
                fl.enclosure = Some(enclosure);
            }
        }
        part
    });
    for (r, part) in close_regions.iter().zip(close_parts) {
        field_area += region_area(r);
        merge(&mut net, part);
    }
    // Terrace, paddy and pond regions: parcels along the contours (the system's scale), cut into bands and basins below.
    let contour_parts = par::map(&contour_regions, |(kind, r)| {
        let mut part = Net::default();
        let scale = profile::farming().field_systems[if *kind == "terrace" { "contour-terraces" } else { "paddy-cascade" }].scale;
        let ctx = Context { dir: &dir_slope, shape: fields::Shape { scale, ..fields::Shape::default() }, ..mk_ctx(true) };
        fields::partition(r, &ctx, &mut region_rng("contour", r), &mut part);
        for fl in &mut part.furlongs {
            fl.kind = Some(*kind);
            fl.enclosed = false;
        }
        part
    });
    for ((_, r), part) in contour_regions.iter().zip(contour_parts) {
        field_area += region_area(r);
        merge(&mut net, part);
    }
    for (name, count) in systems {
        stats.insert(format!("fieldSystem.{name}"), count);
    }
    lap.lap("partition");
    let mut connectors: Vec<_> = roads.iter().map(|r| (r.path.clone(), r.width)).collect();
    // Farm drives start on a road or on the drive of another farm they join (landuse/farm_access.rs).
    let drives: Vec<Vec<Point>> = farmsteads.iter().map(|f| poly(&f["drive"])).collect();
    // A drive joins a road or another drive at its start. The boxes (grown by the join distance) skip the far paths
    // exactly: every farm was tested against every road and every other drive, serially.
    let road_boxes: Vec<_> = roads.iter().map(|r| bbox(&r.path).grow(r.width / 2.0 + 1.5)).collect();
    let drive_boxes: Vec<_> = drives.iter().map(|d| bbox(d).grow(1.5)).collect();
    let joined = par::map(&(0..drives.len()).collect::<Vec<_>>(), |&k| {
        let drive = &drives[k];
        drive.len() >= 2
            && dist(drive[0], *drive.last().unwrap()) > 0.5
            && (roads.iter().zip(&road_boxes).any(|(r, b)| b.contains(drive[0]) && line_dist(drive[0], &r.path) <= r.width / 2.0 + 1.5)
                || drives
                    .iter()
                    .zip(&drive_boxes)
                    .enumerate()
                    .any(|(j, (other, b))| j != k && other.len() >= 2 && b.contains(drive[0]) && line_dist(drive[0], other) <= 1.5))
    });
    for (drive, joined) in drives.iter().zip(joined) {
        if joined {
            connectors.push((drive.clone(), 3.0));
        }
    }
    for u in std::iter::once(urban).chain(secondary.iter().map(|st| &st["urban"])) {
        for st in arr(&u["streets"]) {
            if !["boundary", "wall-lane"].contains(&s(&st["role"])) && num(&st["width"]) > 0.0 {
                connectors.push((poly(&st["path"]), num(&st["width"])));
            }
        }
    }
    if planned {
        let protected_land: Vec<_> = cover_foot
            .iter()
            .chain(&field_regions)
            .chain(&close_regions)
            .chain(horticulture.iter().map(|(_, r)| r))
            .chain(&activity_reserve)
            .collect();
        let protected_index = BoxIndex::new(protected_land.iter().map(|r| bbox(&r.outer)).collect());
        // Every sample of every candidate link is tested against the protected regions near it: whole field and wood
        // masses of thousands of vertices, scanned edge by edge for each point before.
        let protected_tests = par::map(&protected_land, |r| bo::InsideTest::new(r));
        let linked = fields::connect_parallel(
            &mut net,
            &connectors,
            240.0_f64.min(65.0_f64.max(2.5 * cell)),
            |a, b| {
                let box_ = bbox(&[a, b]);
                let near: Vec<_> = protected_index.query(box_).into_iter().map(|i| &protected_tests[i]).collect();
                let steps = (dist(a, b) / 3.0_f64.min(cell / 2.0)).ceil().max(2.0) as usize;
                for k in 1..steps {
                    let p = lerp(a, b, k as f64 / steps as f64);
                    let i = idx(p, n, n, cell);
                    if input.water[i] != 0
                        || farm_mask[i] == 1
                        || input.slope[i] > 0.3
                        || near.iter().any(|t| t.inside(p))
                    {
                        return false;
                    }
                }
                true
            },
        );
        stats.insert("ways.linked".into(), linked as f64);
    }
    lap.lap("connect");
    let (dropped, demoted) = fields::prune(&mut net, &connectors, 1.6 * cell + 20.0);
    lap.lap("prune");
    stats.insert("ways.dropped".into(), dropped as f64);
    stats.insert("ways.demoted".into(), demoted as f64);
    if planned {
        net.headlands.clear();
    }
    if planned && !net.ways.is_empty() {
        // One square-capped band per segment: a single ribbon folds over itself at a hairpin bend and leaves
        // the field touching the way at the bend.
        let cuts: Vec<_> = net
            .ways
            .iter()
            .flat_map(|p| p.windows(2).map(|ab| piece(ribbon(&fields::extend(ab, 2.2), 4.4))))
            .collect();
        let cut_index = bo::cut_index(&cuts);
        // Each holder is cut on its own (no random draw): in parallel, results kept in order.
        let cut_away = |region: Region| {
            let mut failed = 0.0;
            let near: Vec<_> =
                cut_index.query(bbox(&region.outer)).into_iter().map(|i| cuts[i].clone()).collect();
            let pieces =
                if near.is_empty() { vec![region] } else { bo::retain(&[region], &near, &mut failed) };
            (pieces, failed)
        };
        let furlong_pieces = par::map(&net.furlongs, |fl| cut_away(fl.region.clone()));
        let mut kept = vec![];
        for (fl, (pieces, failed)) in net.furlongs.into_iter().zip(furlong_pieces) {
            failures += failed;
            for r in pieces {
                let (ca, sa) = (fl.parcel_angle.cos(), fl.parcel_angle.sin());
                let (u0, u1, v0, v1) = fields::extents(&r.outer, ca, sa);
                let a = region_area(&r);
                if a < 1000.0 || a / (u1 - u0).max(v1 - v0).max(1.0) < 18.0 {
                    net.margins.push(r);
                } else {
                    kept.push(fields::Furlong {
                        region: r,
                        ..fl.clone()
                    });
                }
            }
        }
        net.furlongs = kept;
        let horticulture_kind = |a: &Area| ["garden", "orchard"].contains(&a.kind.as_str());
        let area_pieces =
            par::map(&areas, |a| horticulture_kind(a).then(|| cut_away(a.region())));
        let mut cleared = vec![];
        for (a, cut) in areas.into_iter().zip(area_pieces) {
            let Some((pieces, failed)) = cut else {
                cleared.push(a);
                continue;
            };
            failures += failed;
            for r in pieces {
                cleared.push(Area {
                    poly: r.outer,
                    holes: r.holes,
                    ..a.clone()
                });
            }
        }
        areas = cleared;
    }
    if planned && surface && !cover_footprints.is_empty() {
        // Only after the last lane cut do we know the usable width. Leave
        // narrow remnants as grass, and work small shared gaps as one plot
        // rather than dividing them into strips a few metres across.
        let mut grass = Vec::new();
        net.furlongs.retain_mut(|fl| {
            if fl.kind.is_some() || !foot_index.meets(bbox(&fl.region.outer).grow(35.0)) {
                return true;
            }
            let breadth = field_breadth(&fl.region);
            if breadth < 12.0 {
                grass.push(Area::new("pasture", std::mem::take(&mut fl.region)));
                return false;
            }
            if !fl.enclosed && fl.enclosure.is_none() && breadth < 2.0 * fl.strip_range.0.max(12.0) {
                fl.enclosure = Some("none");
            }
            true
        });
        areas.extend(grass);
    }
    if planned {
        field_area = net.furlongs.iter().map(|fl| region_area(&fl.region)).sum();
    }
    for r in &net.margins {
        let kind = field_margin_kind(r, surface && margin_copses);
        areas.push(Area::new(kind, r.clone()));
    }
    lap.lap("cut-ways");
    let (mut strip_count, mut furlong_count, mut close_count) = (0, 0, 0);
    let mut strip_rng = rr.fork("strips");
    // Terraces, paddies and ponds cut along the contours (special::contour_fields), each parcel on its own seed; within
    // the strip level of detail only, as the strips. A terrace on gentle ground is a plain field.
    let heights = special::Heights { h: &hsm, n, cell };
    let contour_seed = rr.fork("contour-fields").next_u32() as u64;
    let contour_kind = |k: Option<&str>| matches!(k, Some("terrace" | "paddy" | "cave-fishpond"));
    // Nearest the focus (strip level of detail, else the main site) first, within a budget of cells: beyond it the
    // parcels keep their class and row direction without bands.
    let focus: Point = strip_lod.map(|(c, _)| c).or_else(|| serde_json::from_value(g["site"]["center"].clone()).ok()).unwrap_or(p(0.5 * n as f64 * cell, 0.5 * n as f64 * cell));
    let mut order: Vec<(f64, usize)> = net
        .furlongs
        .iter()
        .enumerate()
        .filter(|(_, fl)| contour_kind(fl.kind) && (input.strip_lod.is_none() || lod(centroid(&fl.region.outer))))
        .map(|(i, fl)| (dist(centroid(&fl.region.outer), focus), i))
        .collect();
    order.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    let mut shaped: Vec<Option<special::Contoured>> = net.furlongs.iter().map(|_| None).collect();
    let contour_clock = timing::Clock::new();
    let mut budget = special::CONTOUR_BUDGET;
    'chunks: for chunk in order.chunks(2048) {
        let out = par::map(chunk, |&(_, i)| {
            let fl = &net.furlongs[i];
            special::contour_fields(&fl.region, fl.kind.unwrap(), &heights, fl.row_angle, special::seed_of(contour_seed, fl.region.outer[0]))
        });
        for (&(_, i), s) in chunk.iter().zip(out) {
            let Some(s) = s else { continue };
            if s.cells.len() > budget {
                stats.insert("special.contourBudgetAt".into(), i as f64);
                break 'chunks;
            }
            budget -= s.cells.len();
            shaped[i] = Some(s);
        }
    }
    stats.insert("ms.lu.contour".into(), contour_clock.ms());
    lap.lap("contour");
    let mut risers: Vec<Polygon> = vec![];
    let (mut contour_cells, mut contour_lines) = (0, 0);
    for (mut fl, shape) in net.furlongs.into_iter().zip(shaped) {
        if fl.kind == Some("terrace") && heights.gradient(centroid(&fl.region.outer)).0.hypot(heights.gradient(centroid(&fl.region.outer)).1) < special::TERRACE_MIN_SLOPE {
            fl.kind = None;
        }
        let contoured = contour_kind(fl.kind);
        // Bands or basins as strips along the contour, risers and bunds as headlands.
        let shape_area = |a: &mut Area, shape: Option<special::Contoured>, risers: &mut Vec<Polygon>| {
            if let Some(s) = shape {
                a.strip_angle = Some(s.angle);
                a.strips = s.cells;
                a.enclosure = Some(if a.kind == "terrace" { "riser" } else { "bund" }.into());
                risers.extend(s.lines);
            }
        };
        if let Some(s) = &shape {
            contour_cells += s.cells.len();
            contour_lines += s.lines.len();
        }
        if fl.enclosed {
            close_count += 1;
            let c = centroid(&fl.region.outer);
            let ci = idx(c, n, n, cell);
            let pasture = if contoured {
                false
            } else if planned {
                slope_l[ci] as f64 > field_max * 0.9
                    || soil_at(c.x / cell - 0.5, c.y / cell - 0.5) < -0.2
                    || [7, 2].contains(&base(cls[ci]))
            } else {
                ft_rng.chance(0.42)
            };
            // An enclosed pasture is a paddock where the culture keeps livestock in fenced grazing (diversity).
            let kind = if !pasture {
                fl.kind.unwrap_or("field")
            } else if diversity && biome.allows("paddock") > 0.0 {
                "paddock"
            } else {
                "pasture"
            };
            let mut a = Area::new(kind, fl.region);
            if !pasture {
                a.strip_angle = Some(fl.row_angle);
                if fl.parcel {
                    a.field_layout = Some("parcel".into());
                }
            }
            a.enclosed = true;
            if let Some(material) = pl["fieldMaterial"].as_str().or(fl.enclosure).filter(|&s| s != "hedge") {
                a.enclosure = Some(material.into());
            }
            shape_area(&mut a, shape, &mut risers);
            areas.push(a);
            continue;
        }
        let c = centroid(&fl.region.outer);
        let kind = match fl.kind {
            Some(kind) => kind,
            None if diversity => specials.field(cultures.at(c), &biome, &spot(c), field_max),
            None => "field",
        };
        // A field system without strips (`farming.json`) sets the boundary of its unenclosed parcels. Only plain fields
        // keep their strips: paddies, terraces and special crops skip the cut (2 s of strips nobody drew on a rice map).
        if planned && fl.enclosure.is_none() && kind == "field" {
            fields::cut_strips(&mut fl, &mut strip_rng, None);
        }
        strip_count += fl.strips.len();
        furlong_count += 1;
        let mut a = Area::new(kind, fl.region);
        a.strip_angle = Some(fl.row_angle);
        if kind == "field" {
            a.strips = fl.strips;
        }
        if fl.parcel {
            a.field_layout = Some("parcel".into());
        }
        shape_area(&mut a, shape, &mut risers);
        areas.push(a);
    }
    stats.insert("special.contourCells".into(), contour_cells as f64);
    stats.insert("special.contourLines".into(), contour_lines as f64);
    lap.lap("strips");
    if planned && !net.ways.is_empty() {
        let woods: Vec<_> = net
            .ways
            .iter()
            .map(|p| piece(ribbon(p, 5.0)))
            .filter(|r| r.outer.len() >= 3)
            .collect();
        let open: Vec<_> = net
            .ways
            .iter()
            .map(|p| piece(ribbon(p, 3.0)))
            .filter(|r| r.outer.len() >= 3)
            .collect();
        let (woods_index, open_index) = (bo::cut_index(&woods), bo::cut_index(&open));
        // Each area is cleared on its own: in parallel, results kept in order.
        let area_pieces = par::map(&areas, |a| {
            if !["forest", "meadow", "pasture", "commons", "marsh"].contains(&a.kind.as_str()) {
                return None;
            }
            let mut failed = 0.0;
            let (cuts, index) =
                if a.kind == "forest" { (&woods, &woods_index) } else { (&open, &open_index) };
            Some((bo::clear_roads(&[a.region()], cuts, index, &mut failed), failed))
        });
        let mut cleared = vec![];
        for (a, clear) in areas.into_iter().zip(area_pieces) {
            let Some((pieces, failed)) = clear else {
                cleared.push(a);
                continue;
            };
            failures += failed;
            for r in pieces {
                cleared.push(Area {
                    poly: r.outer,
                    holes: r.holes,
                    ..a.clone()
                });
            }
        }
        areas = cleared;
    }
    if special_on {
        special::finish(&mut areas, &dir_slope, contour_seed);
        net.ways.extend(special::drove_tracks(&site, &cls, &d_road, &mut stats));
    }
    net.headlands.extend(risers);
    stats.insert("ms.lu.fields".into(), fields_clock.ms());
    lap.lap("clear-ways");
    let mut reserve_polys: Vec<Polygon> = if !foot.is_empty() {
        foot.into_iter().map(|r| r.outer).collect()
    } else {
        let ind = reserve
            .iter()
            .map(|&v| if v != 0 { 1.0 } else { 0.0 })
            .collect::<Vec<_>>();
        vectorize(
            &ind,
            n,
            n,
            cell,
            4000.0,
            Window {
                x0: 0,
                y0: 0,
                x1: n as isize - 1,
                y1: n as isize - 1,
            },
        )
        .into_iter()
        .map(|r| r.outer)
        .collect()
    };
    // The existing occupation raster treats reserve rings as cleared ground. This also keeps
    // the procedural canopy out of small excavations with no class cell of their own.
    reserve_polys.extend(activity_reserve.into_iter().map(|r| r.outer));
    for (k, v) in [
        ("furlongs", furlong_count),
        ("closes", close_count),
        ("ways", net.ways.len()),
        ("strips", strip_count),
        ("areas", areas.len()),
        ("farmsteads", farmsteads.len()),
    ] {
        stats.insert(k.into(), v as f64);
    }
    stats.insert("fieldHa".into(), (field_area / 1e4 + 0.5).floor());
    if surface {
        let cultivated_m2: f64 = areas
            .iter()
            .filter(|a| ["field", "orchard", "garden"].contains(&a.kind.as_str()))
            .map(|a| area(&a.poly).abs() - a.holes.iter().map(|h| area(h).abs()).sum::<f64>())
            .sum();
        stats.insert("field.geometricHa".into(), cultivated_m2 / 1e4);
    }
    stats.extend(counts);
    if failures > 0.0 {
        stats.insert("lu.cutFailures".into(), failures);
    }
    if clip_dropped > 0.0 {
        stats.insert("lu.clipDropped".into(), clip_dropped);
    }
    Ok(RuralOutput {
        layer: Layer {
            areas,
            farmsteads,
            reserve: reserve_polys,
            ways: Some(net.ways),
            headlands: Some(net.headlands),
            natural_ground,
            landscape_ground: Some(landscape_ground),
        },
        stats,
    })
}
#[path = "allocation.rs"]
mod allocation;

/// Whether a farm has a drive (no drive: a single point).
fn has_drive(drive: &[Point]) -> bool {
    drive.first().zip(drive.last()).is_some_and(|(&a, &b)| dist(a, b) > 0.5)
}

/// The cells the farms take out of the class raster (1): each lot with a 0.75-cell rim, each drive with 3 m and 0.75 cell.
fn farm_cells(farms: &[Value], n: usize, cell: f64) -> Vec<u8> {
    let mut mask = vec![0; n * n];
    let lots: Vec<_> = farms.iter().map(|f| poly(&f["lot"])).collect();
    rasterize(&lots, n, n, cell, &mut mask);
    for farm in farms {
        near_line(&closed(&poly(&farm["lot"])), n, n, cell, 0.75 * cell, |i| mask[i] = 1);
        let drive = poly(&farm["drive"]);
        if has_drive(&drive) {
            near_line(&drive, n, n, cell, 3.0 + 0.75 * cell, |i| mask[i] = 1);
        }
    }
    mask
}

fn clear_added_farms(cls: &mut [u8], farms: &[Value], n: usize, cell: f64) {
    if farms.is_empty() {
        return;
    }
    for (class, mask) in cls.iter_mut().zip(farm_cells(farms, n, cell)) {
        if mask == 1 {
            *class = 0;
        }
    }
}

/// The exact ground of the farms that every traced class is cut by: each lot, and each drive as a 3 m track with
/// a 0.75 m margin, one square-capped band per segment.
fn farm_cuts(farms: &[Value]) -> Vec<Region> {
    let mut cuts = vec![];
    for farm in farms {
        let lot = poly(&farm["lot"]);
        if lot.len() >= 3 {
            cuts.push(piece(lot));
        }
        let drive = poly(&farm["drive"]);
        if !has_drive(&drive) {
            continue;
        }
        for ab in drive.windows(2) {
            let (a, b) = (ab[0], ab[1]);
            let len = dist(a, b);
            if len < 0.001 {
                continue;
            }
            let radius = 1.5 + 0.75;
            cuts.push(piece(rect((a.x + b.x) / 2.0, (a.y + b.y) / 2.0, len + 2.0 * radius, 2.0 * radius, (b.y - a.y).atan2(b.x - a.x))));
        }
    }
    cuts
}

fn cut_activity(r: Region, activity: &[Region], index: &BoxIndex, failures: &mut f64) -> Vec<Region> {
    let near = bo::cuts_touching(&r, activity, index);
    if near.is_empty() {
        return vec![r];
    }
    match bo::exact(&[r], &near, Op::Difference) {
        Ok(parts) => parts,
        Err(()) => {
            // Clearance is required even if a polygon fails validation during clipping.
            *failures += 1.0;
            Vec::new()
        }
    }
}
/// People per farming household.
const HOUSEHOLD: f64 = 5.5;
/// How far (m) the people of a place walk to their fields, by its size: a farmstead 0.8 km,
/// a hamlet 1.2 km, a village 2 km, a town or city 2.5 km.
pub(crate) fn working_reach(pop: f64) -> f64 {
    if pop < 15.0 {
        800.0
    } else if pop < 150.0 {
        1200.0
    } else if pop < 1000.0 {
        2000.0
    } else {
        2500.0
    }
}
/// Inhabitants of an Underdark region per farm standing apart from its places, and the most such farms on any map.
const CAVE_PEOPLE_PER_FARM: f64 = 500.0;
const CAVE_FARMS_MAX: usize = 40;
/// Farms of an Underdark region outside its towns (placed farmstead settlements and farms for unreached cave floor
/// together): one per `CAVE_PEOPLE_PER_FARM` inhabitants, at most `CAVE_FARMS_MAX`. The fungal beds are worked from
/// the cave towns; the land no town reaches stays wild floor rather than gaining a farm per household.
pub(crate) fn cave_farm_cap(people: f64) -> usize {
    ((people.max(0.0) / CAVE_PEOPLE_PER_FARM).ceil() as usize).min(CAVE_FARMS_MAX)
}
/// Farming households of a region: the share of each place's people who farm (a farmstead all
/// of them, a hamlet 85 %, a village 70 %, then a smooth decline to a quarter at 5,000 and a tenth
/// from 20,000: town dwellers who farm keep a real field belt around large towns), in households.
pub(crate) fn rural_households(populations: impl IntoIterator<Item = f64>) -> f64 {
    let lerp = |a: f64, b: f64, t: f64| a + (b - a) * t.clamp(0.0, 1.0);
    populations
        .into_iter()
        .map(|pop| {
            let share = if pop < 15.0 {
                1.0
            } else if pop < 150.0 {
                0.85
            } else if pop < 1000.0 {
                0.7
            } else if pop < 5000.0 {
                lerp(0.7, 0.25, (pop - 1000.0) / 4000.0)
            } else {
                lerp(0.25, 0.1, (pop - 5000.0) / 15000.0)
            };
            pop.max(0.0) * share / HOUSEHOLD
        })
        .sum()
}
/// New farms on suited land no farmer reaches (`state` 1, in `order`, best first): each new farm
/// claims at most one holding (`holding` cells, nearest first, within `reach` m), while
/// `max_farms` and the cell budget `left` last. Claimed cells become `state` 2. Returns each
/// farm's site cell and its claimed cells.
#[allow(clippy::too_many_arguments)]
pub(crate) fn claim_holdings(
    order: &[usize],
    state: &mut [u8],
    n: usize,
    cell: f64,
    reach: f64,
    holding: usize,
    max_farms: usize,
    left: &mut usize,
) -> Vec<(usize, Vec<usize>)> {
    let r = (reach / cell).ceil() as isize;
    let mut claims = vec![];
    let mut ring = vec![];
    for &c in order {
        if *left == 0 || claims.len() >= max_farms {
            break;
        }
        if state[c] != 1 {
            continue;
        }
        let (cx, cy) = ((c % n) as isize, (c / n) as isize);
        ring.clear();
        for y in (cy - r).max(0)..=(cy + r).min(n as isize - 1) {
            for x in (cx - r).max(0)..=(cx + r).min(n as isize - 1) {
                let j = y as usize * n + x as usize;
                let d = ((x - cx) as f64).hypot((y - cy) as f64) * cell;
                if state[j] == 1 && d <= reach {
                    ring.push((d, j));
                }
            }
        }
        ring.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        let take = ring.len().min(holding).min(*left);
        let cells: Vec<usize> = ring[..take].iter().map(|&(_, j)| j).collect();
        for &j in &cells {
            state[j] = 2;
        }
        *left -= take;
        claims.push((c, cells));
    }
    claims
}

#[cfg(test)]
mod holding_tests {
    use super::*;

    #[test]
    fn crop_tracing_stops_after_one_cell_and_respects_blockers() {
        let mut cls = vec![0; 25];
        cls[10] = 9;
        cls[14] = 1;
        cls[5] = 5;
        let mut footprint = vec![1; 25];
        for i in [5, 10, 14] {
            footprint[i] = 0;
        }
        trace_crop_edges(&mut cls, &footprint, 5, |i| i == 6);
        assert_eq!(&cls[10..15], &[9, 9, 0, 1, 1]);
        assert_eq!(cls[6], 0);
        assert_eq!(cls[4], 0);
    }

    #[test]
    fn a_ribbon_around_a_village_is_not_a_wide_parcel() {
        let mut r = piece(rect(100.0, 100.0, 160.0, 140.0, 0.7));
        assert!(field_breadth(&r) > 60.0);
        r.holes.push(rect(100.0, 100.0, 148.0, 128.0, 0.7));
        assert!((field_breadth(&r) - 6.0).abs() < 0.01);
    }

    #[test]
    fn only_wooded_climates_fill_substantial_field_margins_with_copses() {
        let corner = piece(rect(0.0, 0.0, 18.0, 12.0, 0.7));
        let verge = piece(rect(0.0, 0.0, 90.0, 2.0, 0.5));
        assert_eq!(field_margin_kind(&corner, true), "forest");
        assert_eq!(field_margin_kind(&corner, false), "pasture");
        assert_eq!(field_margin_kind(&verge, true), "pasture");
    }

    /// A wide zone of suited land (2 km × 2 km, 400 ha) far from every place: each new farm
    /// takes one holding, the farms stop at the households available, and the rest stays
    /// unclaimed (pasture), never one farm for the whole zone.
    #[test]
    fn each_new_farm_works_one_holding_and_farms_follow_households() {
        let (n, cell) = (40, 50.0);
        let holding = (12.0 * 1e4 / (cell * cell)) as usize;
        let order: Vec<usize> = (0..n * n).collect();
        for (max_farms, budget) in [(5, usize::MAX), (100, 3 * holding + 7)] {
            let mut state = vec![1_u8; n * n];
            let mut left = budget;
            let claims = claim_holdings(&order, &mut state, n, cell, 800.0, holding, max_farms, &mut left);
            assert!(claims.len() <= max_farms);
            assert!(claims.iter().all(|(_, cells)| !cells.is_empty() && cells.len() <= holding));
            let claimed: usize = claims.iter().map(|(_, cells)| cells.len()).sum();
            assert_eq!(claimed, state.iter().filter(|&&s| s == 2).count());
            assert_eq!(claimed, budget.min(max_farms * holding).min(n * n));
            assert!(state.iter().filter(|&&s| s == 1).count() > n * n / 2, "most of the zone stays unclaimed");
        }
    }

    #[test]
    fn reach_and_households_follow_place_size() {
        assert!(working_reach(5.0) < working_reach(100.0) && working_reach(100.0) < working_reach(500.0));
        assert_eq!(working_reach(5000.0), 2500.0);
        assert_eq!(Biome::of("forest", "nordic").holding_ha, 6.0);
        assert_eq!(Biome::of("temperate", "").holding_ha, 12.0);
        assert_eq!(Biome::of("underdark-caverns", "").holding_ha, 4.0);
        // A 650-person village and a 5-person farm: about 83 farming households.
        let h = rural_households([650.0, 5.0]);
        assert!((h - (650.0 * 0.7 + 5.0) / HOUSEHOLD).abs() < 1e-9);
        // The farming share declines smoothly with size: 0.7 up to 1,000, 0.25 at 5,000, 0.1 from
        // 20,000.
        let share = |pop: f64| rural_households([pop]) * HOUSEHOLD / pop;
        assert!((share(1000.0) - 0.7).abs() < 1e-9 && (share(5000.0) - 0.25).abs() < 1e-9);
        assert!((share(20000.0) - 0.1).abs() < 1e-9 && (share(50000.0) - 0.1).abs() < 1e-9);
        assert!(share(2000.0) < share(1000.0) && share(3000.0) > share(5000.0));
    }
}
