//! Small landings and foot access on undeveloped shores.

use super::*;
mod jetty;

/// The harbour family of a culture (`default` when no family names it).
pub(super) fn family_of(culture: &str) -> &'static Value {
    let culture = super::super::contributor_cultures::base(culture);
    let families = &data()["families"];
    families
        .as_object()
        .and_then(|m| m.values().find(|f| f["cultures"].as_array().is_some_and(|c| c.iter().any(|x| x.as_str() == Some(culture)))))
        .unwrap_or(&families["default"])
}
/// Depth (m) of the port yard behind the quays of a culture's harbours (warehouses, sheds and their
/// lane): a town wall passes behind it (`harbour::fronts`).
pub(in crate::urban) fn yard(culture: &str) -> f64 {
    num(family_of(culture), "yard", 34.0)
}
/// The small craft of a culture's family: (class, length, beam).
pub(super) fn small_craft(culture: &str) -> Option<(&'static str, f64, f64)> {
    let family = family_of(culture);
    let class = family["boats"]["small"].as_str()?;
    let spec = &data()["boats"][class];
    let (length, beam) = (num(spec, "length", 0.0), num(spec, "beam", 0.0));
    (length > 0.0).then_some((class, length, beam))
}

/// Mainland settlements under this population (and ports of a `simple`
/// family) get one plain landing instead of quays and harbour works.
pub(super) const TOWN_PORT: u32 = 2500;
/// Width of a plain landing strip: 2 m on the bank, 0.5 m over the water.
const STRIP: (f64, f64) = (2.0, 0.5);
/// Height of a plain landing's deck above its water (m).
const LANDING_DECK: f64 = 0.3;

/// What a plain landing lays (`lay_landing`).
#[derive(Clone, Copy)]
struct Stage {
    /// An island's trading berth has a loading pier and goods on the landing.
    trade: bool,
    /// Length of the strip along the bank (m).
    length: f64,
    /// Most small boats (three at most).
    boats: usize,
    /// The strip and its posts; without (a steep bank with no shelf), the boats alone, moored at its foot.
    strip: bool,
    /// The boats moored afloat; without (water too narrow for them), drawn up on the bank.
    afloat: bool,
    /// The strip's material; `None`: the family's (stone for a stone family, else timber).
    material: Option<&'static str>,
    /// Nothing is moored there.
    keep_out: Option<Obb>,
}
impl Stage {
    fn new(length: f64, boats: usize) -> Self {
        Self { length, boats, strip: true, afloat: true, material: None, keep_out: None, trade: false }
    }
}

fn landing_builder<'a>(seed: &str, surface: Surface<'a>, stage: Stage, material: &str) -> Builder<'a> {
    Builder {
        surface,
        platforms: vec![],
        solid: vec![],
        occupied: stage.keep_out.into_iter().collect(),
        items: vec![],
        rng: Rng::new(&format!("{seed}\u{1}harbour-landing-v1")),
        stone: material == "stone",
        has_mole: false,
        boats: 0,
        boat_cap: stage.boats.min(3),
        posts: 0,
        cargo: 0,
        level_at: None,
    }
}

/// A strip parallel to the bank, for water too narrow for a projecting jetty.
fn lay_landing(seed: &str, culture: &str, surface: Surface<'_>, bank: Point, n: Point, stage: Stage) -> Vec<Quay> {
    let Some((class, boat_length, beam)) = small_craft(culture) else { return vec![] };
    let material = stage.material.unwrap_or(if text(family_of(culture), "material", "auto") == "stone" { "stone" } else { "timber" });
    let (length, strip_laid) = (stage.length, stage.strip);
    let mut b = landing_builder(seed, surface, stage, material);
    let t = left(n);
    let half = length * 0.5;
    let strip = Obb { c: add(bank, n, (STRIP.1 - STRIP.0) * 0.5), u: t, hl: half, hw: (STRIP.0 + STRIP.1) * 0.5 };
    // The water level, read once from the bank: the lowest water under the
    // strip, never more than 2.5 m below its bank (cave water can carry the
    // height of a chasm floor), and every item of the landing stands on it.
    let samples = strip.samples();
    let heights = |wet: bool| samples.iter().filter(|&&p| surface.wet(p) == wet).map(|&p| surface.height_at(p)).fold(f64::INFINITY, f64::min);
    let (water, bank_height) = (heights(true), heights(false));
    let water = match (water.is_finite(), bank_height.is_finite()) {
        (true, true) => water.max(bank_height - 2.5),
        (true, false) => water,
        (false, true) => bank_height - 0.5,
        (false, false) => return vec![],
    };
    b.level_at = Some(water);
    if strip_laid {
        // 0.3 m above the water: a thin deck with a small face, never a block.
        b.push("landing", material, strip.shape(), water + LANDING_DECK);
    }
    if stage.trade && strip_laid {
        let deck = water + LANDING_DECK;
        // Keep the walk from the village clear. The pier projects from
        // the far end of the landing, leaving the other end for boats.
        let end = add(bank, t, half - 1.6);
        let goods = Obb { c: add(end, n, -0.8), u: t, hl: 1.2, hw: 0.65 };
        b.push("cargo", "crates", goods.shape(), deck);
        // Keep the passage open on a narrow channel.
        let open = (1..=48).take_while(|&d| surface.classify_water(add(end, n, d as f64)) != 0).count() as f64;
        for run in [12.0, 8.0, 5.0] {
            if run > open * 0.25 { continue; }
            let pier = Obb { c: add(end, n, STRIP.1 + run * 0.5), u: n, hl: run * 0.5, hw: 1.5 };
            if b.free(&pier) && pier.samples().iter().all(|&p| !surface.solid(p)) {
                b.push("pier", "timber", pier.shape(), deck);
                b.occupied.push(pier);
                break;
            }
        }
    }
    b.occupied.push(strip);
    // Mooring posts a metre above the deck: a post stands 2.1 m above the
    // water its deck height names (`harbourStyle.ts`), so it names a water
    // 0.8 m lower.
    let posts: &[f64] = match (strip_laid, length >= 10.0) {
        (false, _) => &[],
        (true, false) => &[-1.0, 1.0],
        (true, true) => &[-1.0, 0.0, 1.0],
    };
    for k in posts {
        let post = Obb { c: add(add(bank, t, *k * (half - 0.6)), n, STRIP.1 + 0.3), u: t, hl: 0.25, hw: 0.25 };
        b.push("post", "timber", post.shape(), water + 1.0 - 0.8);
    }
    for k in 0..if stage.afloat { b.boat_cap } else { 0 } {
        let along = -half + boat_length * 0.5 + 0.5 + k as f64 * (boat_length + 1.5);
        if along + boat_length * 0.5 > half + 2.0 {
            break;
        }
        let c = add(add(bank, t, along), n, STRIP.1 + 0.9 + beam * 0.5);
        let bow = if b.rng.chance(0.5) { t } else { neg(t) };
        b.float(class, c, bow);
    }
    // On a bend the ends of the strip can be dry. Try a single craft
    // opposite the middle before drawing the boats up on the bank.
    if stage.afloat && b.boats == 0 {
        b.float(class, add(bank, n, STRIP.1 + 0.9 + beam * 0.5), t);
    }
    // Water too narrow or too dry to float a boat (a brook, a dry bed): one boat, or two side by side, drawn up on
    // the bank behind the strip.
    for k in 0..if strip_laid && b.boats == 0 { b.boat_cap.min(2) } else { 0 } {
        let ashore = Obb { c: add(bank, n, -(STRIP.0 + 0.6 + beam * 0.5 + k as f64 * (beam + 0.6))), u: t, hl: boat_length * 0.5, hw: beam * 0.5 };
        if ashore.samples().iter().all(|&p| !surface.wet(p)) && !b.occupied.iter().any(|o| o.overlaps(&ashore)) {
            b.boat("boat-ashore", class, ashore);
        }
    }
    b.items
}

/// Farthest (m) beyond its streets a declared port looks for the water of its landing.
const STREAM_REACH: f64 = 120.0;

/// A declared port (`harbour::declared_port`: an FMG port burg, the "Site as a port" option) whose water carries
/// no quay and no boat afloat (a brook, a dry bed of a couple of metres): a few planks on the bank of the water
/// nearest its centre, within its streets and `STREAM_REACH`, and one boat (drawn up when it cannot float). With no
/// water there, nothing: the reason is logged.
pub(super) fn stream_landing(seed: &str, layout: &mut Layout, surface: Surface<'_>) {
    let centre = layout.center;
    let reach = layout.streets.iter().flat_map(|s| s.path.iter()).map(|&p| dist(p, centre)).fold(0.0, f64::max) + STREAM_REACH;
    let n = surface.n;
    let cell = surface.width / n.max(1) as f64;
    let at = |i: usize| Point { x: ((i % n) as f64 + 0.5) * cell, y: ((i / n) as f64 + 0.5) * cell };
    let water = (0..surface.water.len().min(n * n))
        .filter(|&i| surface.water[i] != 0 && dist(at(i), centre) <= reach && !surface.solid(at(i)))
        .min_by(|&a, &b| dist(at(a), centre).total_cmp(&dist(at(b), centre)));
    // The bank: the first drawn water on the way from the centre to that cell (and a cell beyond it).
    let bank = water.and_then(|i| {
        let (to, d) = (at(i), dist(at(i), centre));
        let u = Point { x: (to.x - centre.x) / d.max(1e-9), y: (to.y - centre.y) / d.max(1e-9) };
        (0..((d + 2.0 * cell) * 2.0) as usize).map(|k| k as f64 * 0.5).find(|&e| surface.wet(add(centre, u, e))).map(|e| (add(centre, u, e), u))
    });
    let Some((bank, u)) = bank else {
        super::super::warnings::log_warning_detail(format_args!(
            "{}: a declared port without any water within {reach:.0} m of its centre gets no landing.",
            layout.key
        ));
        return;
    };
    let items = lay_landing(seed, &layout.culture, surface, bank, u, Stage::new(6.0, 1));
    if let Some(structure) = layout.structure.as_mut() {
        structure.quays.extend(items);
    }
}

/// How far (m) from the built area a bridge still carries the town's landing.
const BRIDGE_LANDING_REACH: f64 = 100.0;

/// Whether `p` lies within `BRIDGE_LANDING_REACH` m of the block outline `ring`.
fn near_built(ring: &[Point], p: Point) -> bool {
    let r = BRIDGE_LANDING_REACH;
    let (x0, y0, x1, y1) = bbox(ring);
    p.x > x0 - r && p.x < x1 + r && p.y > y0 - r && p.y < y1 + r && (inside(ring, p) || (0..ring.len()).any(|i| super::shore::segment_distance(p, ring[i], ring[(i + 1) % ring.len()]) < r))
}

/// A town on a navigable river whose planner laid no quay (a village under
/// its quay budget, a bank too steep for a quay street) still lands its
/// boats: on the town bank beside its first bridge over the river, a coping
/// strip of 12 m along the bank, three mooring posts and one to three small
/// boats moored alongside, parallel to the flow. False when there is no
/// such bridge. The bridge is the town's: its first water lies within
/// `BRIDGE_LANDING_REACH` m of a block, never a crossing of the region far out.
pub(super) fn landing(seed: &str, layout: &mut Layout, population: u32, surface: Surface<'_>) -> bool {
    let Some((_, _, beam)) = small_craft(&layout.culture) else { return false };
    // The first bridge over water, walked from its end nearer the centre to the first water.
    let centre = layout.center;
    let declared = layout.config.as_ref().is_some_and(harbour::declared_port);
    let crossing =layout.streets.iter().filter(|s| s.role == "bridge" && s.path.len() >= 2).find_map(|s| {
        let mut path = s.path.clone();
        if dist(path[0], centre) > dist(*path.last()?, centre) {
            path.reverse();
        }
        let total: f64 = path.windows(2).map(|w| dist(w[0], w[1])).sum();
        let at = |d: f64| {
            let mut d = d;
            for w in path.windows(2) {
                let l = dist(w[0], w[1]);
                if d <= l && l > 1e-9 {
                    let t = Point { x: (w[1].x - w[0].x) / l, y: (w[1].y - w[0].y) / l };
                    return (add(w[0], t, d), t);
                }
                d -= l;
            }
            let (a, b) = (path[path.len() - 2], path[path.len() - 1]);
            let l = dist(a, b).max(1e-9);
            (b, Point { x: (b.x - a.x) / l, y: (b.y - a.y) / l })
        };
        let first = (0..(total * 2.0) as usize).map(|k| k as f64 * 0.5).find(|&d| surface.wet(at(d).0))?;
        let (bank, d) = at(first);
        if !layout.blocks.iter().any(|b| near_built(&b.shape.outer, bank)) {
            return None;
        }
        let mut width = 0.0;
        while width < 400.0 && surface.wet(add(bank, d, width + 0.5)) {
            width += 0.5;
        }
        (harbour::water_code(surface, add(bank, d, 1.0)) == 3 && harbour::river_navigable(surface, width, declared)).then_some((bank, d, width))
    });
    let Some((bridge, d, width)) = crossing else { return false };
    if beam > 0.25 * width {
        return false;
    }
    let along = left(d);
    // 18 m up or down the bank from the bridge: the first side whose bank is found.
    let Some(bank) = [1.0, -1.0].into_iter().find_map(|side| {
        let p = add(add(bridge, along, side * 18.0), d, -12.0);
        (0..60).map(|k| k as f64 * 0.5).find(|&e| surface.wet(add(p, d, e))).map(|e| add(p, d, e))
    }) else {
        return false;
    };
    // Nothing moored under or against the bridge.
    let bridge_water = Obb { c: add(bridge, d, width * 0.5), u: d, hl: width * 0.5 + 2.0, hw: 8.0 };
    let items = lay_landing(seed, &layout.culture, surface, bank, d, Stage { keep_out: Some(bridge_water), ..Stage::new(12.0, if population < 150 { 1 } else { 2 }) });
    let Some(structure) = layout.structure.as_mut() else { return false };
    let landed = !items.is_empty();
    structure.quays.extend(items);
    landed
}

/// Street roles that stand on or over the water, or along a curtain: no fishing landing is reached from them.
const OFF_BANK: [&str; 8] = ["bridge", "pier", "landing", "mole", "boardwalk", "causeway", "ford", "wall-lane"];

/// A place on a river bank for a fishing landing: the bank (first water), the unit normal towards the water and the
/// width of the river across it (m).
#[derive(Clone, Copy)]
struct Berth {
    bank: Point,
    n: Point,
    width: f64,
}

/// Fishermen's landings on a river that holds water all year (`harbour::river_perennial`), navigable or not
/// (`harbours.json` `fishingLandings`): whoever lives on a river keeps a few small boats. As many as the town's
/// size asks (`count`) less the landings, quay bands and jetties it already has, spread along its own banks where
/// a street comes within `reach` of a shelving bank: a short timber stage with its posts and one or two small craft
/// of its culture, afloat when the river is wide enough for them, else drawn up on the bank. Never under or beside
/// a bridge, on a wall circuit (curtain, ditch, works) or near another water work. Furniture only: no port
/// programme, population or basin. Idempotent. The street is one of the town's main network (with the regional
/// `roads`) and the walk from it to the stage stays on its side of the walls, dry and off the blocks
/// (`clear_walk`): `lead_to_landings` then lays that way.
pub(super) fn fishing_landings(seed: &str, layout: &mut Layout, population: u32, surface: Surface<'_>, roads: &[Street]) {
    let rules = &data()["fishingLandings"];
    let Some(structure) = layout.structure.as_ref() else { return };
    // A canal town's boats lie in its canals (`canal_boats`).
    if !structure.waterways.is_empty() || surface.n == 0 {
        return;
    }
    let Some((_, _, beam)) = small_craft(&layout.culture) else { return };
    let mut rng = Rng::new(&format!("{seed}\u{1}fishing-landings-v1"));
    let span = |key: &str, lo: f64, hi: f64| (rules[key][0].as_f64().unwrap_or(lo), rules[key][1].as_f64().unwrap_or(hi));
    let whole = |rng: &mut Rng, (lo, hi): (f64, f64)| (lo + (rng.unit() * (hi - lo + 1.0)).floor()).min(hi).max(0.0) as usize;
    let tier = rules["count"].as_array().and_then(|tiers| tiers.iter().find(|t| t["below"].as_u64().is_none_or(|b| u64::from(population) < b)));
    let wanted = tier.map_or(0, |t| whole(&mut rng, (num(t, "min", 0.0), num(t, "max", 0.0))));
    let held = structure.quays.iter().filter(|q| matches!(q.kind.as_str(), "landing" | "quay" | "jetty")).count();
    if held >= wanted {
        return;
    }
    let (reach, spacing) = (num(rules, "reach", LEAD_REACH).min(LEAD_REACH), num(rules, "spacing", 40.0));
    let (bridge_clear, wall_clear) = (num(rules, "bridgeClearance", 15.0), num(rules, "wallClearance", 10.0));
    let near_ring = |ring: &[Point], p: Point, r: f64| {
        let (x0, y0, x1, y1) = bbox(ring);
        p.x > x0 - r && p.x < x1 + r && p.y > y0 - r && p.y < y1 + r && (inside(ring, p) || (0..ring.len()).any(|i| super::shore::segment_distance(p, ring[i], ring[(i + 1) % ring.len()]) < r))
    };
    let bridges: Vec<&[Point]> = layout.streets.iter().filter(|s| matches!(s.role.as_str(), "bridge" | "causeway" | "ford")).map(|s| s.path.as_slice()).collect();
    // The curtain lines, with their half bodies and the clearance, and every shape of the circuits (curtain body,
    // works outside it, ditch pieces).
    let curtains: Vec<(&[Point], f64)> = layout.enclosures.iter().filter(|e| e.path.len() >= 2).map(|e| (e.path.as_slice(), e.curtain_width_m * 0.5 + wall_clear)).collect();
    let circuits: Vec<&Shape> = layout.enclosures.iter().flat_map(|e| e.reserve.iter().chain(e.ditch.iter().map(|w| &w.shape))).collect();
    let free = |p: Point| {
        !bridges.iter().any(|path| path.windows(2).any(|w| super::shore::segment_distance(p, w[0], w[1]) < bridge_clear))
            && !curtains.iter().any(|(ring, r)| near_ring(ring, p, *r))
            && !circuits.iter().any(|s| near_ring(&s.outer, p, wall_clear))
            && !structure.quays.iter().any(|q| near_ring(&q.shape.outer, p, spacing))
            && !layout.blocks.iter().any(|b| near_ring(&b.shape.outer, p, 0.0))
    };
    // The nearest river cell of the planning grid within `reach` of a point (its centre).
    let cell = surface.width / surface.n as f64;
    let side = surface.n;
    let radius = (reach / cell).ceil() as usize + 1;
    let river_cell = |p: Point| {
        // Skip empty rows in one slice check, including the wider search
        // of a village whose streets stop well short of the bank.
        let span = |v: f64| {
            let i = ((v / cell) as usize).min(side - 1);
            i.saturating_sub(radius)..(i + radius + 1).min(side)
        };
        let xs = span(p.x);
        let mut best = (reach + cell).powi(2);
        let mut nearest = None;
        for y in span(p.y) {
            let row = &surface.water[y * side..(y + 1) * side][xs.clone()];
            if !row.contains(&3) { continue; }
            for (i, &code) in row.iter().enumerate() {
                if code != 3 { continue; }
                let q = Point { x: ((xs.start + i) as f64 + 0.5) * cell, y: (y as f64 + 0.5) * cell };
                let d = (q.x - p.x).powi(2) + (q.y - p.y).powi(2);
                if d < best {
                    nearest = Some(q);
                    best = d;
                }
            }
        }
        nearest
    };
    // A berth from a street point `p` towards the river cell `q`: the first water on the way, within `reach`; the
    // water side there (the mean of the directions that find water 3 m out) and the waterline square to it; a river
    // bed wide enough and perennial; a shelving bank, clear of bridges, walls, works and blocks.
    let berth = |p: Point, q: Point| -> Option<Berth> {
        let d = dist(p, q).max(1e-9);
        let u = Point { x: (q.x - p.x) / d, y: (q.y - p.y) / d };
        let e = (0..=((d + cell) * 2.0) as usize).map(|k| k as f64 * 0.5).find(|&e| surface.wet(add(p, u, e)))?;
        if e > reach {
            return None;
        }
        let first = add(p, u, e);
        let side = (0..16).map(|k| rotate(Point { x: 1.0, y: 0.0 }, k as f64 * std::f64::consts::PI / 8.0)).filter(|&v| surface.wet(add(first, v, 3.0))).fold(Point { x: 0.0, y: 0.0 }, |s, v| Point { x: s.x + v.x, y: s.y + v.y });
        let l = side.x.hypot(side.y);
        if l < 1e-6 {
            return None;
        }
        let n = Point { x: side.x / l, y: side.y / l };
        let from = add(first, n, -4.0);
        let bank = add(from, n, (0..=16).map(|k| k as f64 * 0.5).find(|&e| surface.wet(add(from, n, e)))?);
        if surface.solid(bank) || harbour::water_code(surface, add(bank, n, 1.0)) != 3 {
            return None;
        }
        let mut width = 0.0;
        while width < 400.0 && surface.wet(add(bank, n, width + 0.5)) {
            width += 0.5;
        }
        (width >= num(rules, "minWidth", 2.0) && harbour::river_perennial(surface, width)
            && foot(surface, bank, n) == Foot::Shelf
            && [add(bank, n, -STRIP.0), bank, add(bank, n, (width * 0.5).min(8.0))].into_iter().all(&free)
            && clear_walk(layout, surface, p, add(bank, n, -STRIP.0))).then_some(Berth { bank, n, width })
    };
    let centre = layout.center;
    let mut claimed: Vec<Point> = vec![];
    let mut berths: Vec<Berth> = vec![];
    let main = super::super::fortification::on_main_network(&layout.streets, roads);
    for (_, s) in layout.streets.iter().enumerate().filter(|&(i, s)| main[i] && !OFF_BANK.contains(&s.role.as_str())) {
        for w in s.path.windows(2) {
            let steps = (dist(w[0], w[1]) / 8.0).ceil().max(1.0) as usize;
            for k in 0..=steps {
                let p = Point { x: w[0].x + (w[1].x - w[0].x) * k as f64 / steps as f64, y: w[0].y + (w[1].y - w[0].y) * k as f64 / steps as f64 };
                // A failed approach (e.g. behind a house) does not reserve the bank.
                let Some(q) = river_cell(p) else { continue };
                if claimed.iter().any(|&c| dist(c, q) < spacing * 0.5) {
                    continue;
                }
                if let Some(found) = berth(p, q) {
                    claimed.push(q);
                    berths.push(found);
                }
            }
        }
    }
    if berths.is_empty() && structure.quays.is_empty()
        && let Some((items, track)) = bridge_stage(seed, layout, surface, &main, bridge_clear, berth)
    {
        if let Some(structure) = layout.structure.as_mut() {
            structure.quays.extend(items);
            layout.streets.push(track);
        }
        return;
    }
    // Spread along the banks: the first near the centre, then each as far from the chosen ones as it can (up to
    // 200 m) and still near the centre, `spacing` apart; a seeded jitter varies the choice between towns.
    let jitter: Vec<f64> = berths.iter().map(|_| rng.range(0.0, 30.0)).collect();
    let mut chosen: Vec<usize> = vec![];
    for _ in held..wanted {
        let gap = |i: usize| chosen.iter().map(|&j| dist(berths[i].bank, berths[j].bank)).fold(f64::INFINITY, f64::min);
        let score = |i: usize| if chosen.is_empty() { 0.0 } else { gap(i).min(200.0) } - 0.3 * dist(berths[i].bank, centre) + jitter[i];
        let Some(best) = (0..berths.len()).filter(|&i| gap(i) >= spacing).max_by(|&a, &b| score(a).total_cmp(&score(b))) else { break };
        chosen.push(best);
    }
    let stage = span("stage", 4.0, 8.0);
    let boats = span("boats", 1.0, 2.0);
    let share = num(rules, "afloatBeamShare", 0.25);
    let culture = layout.culture.clone();
    let Some(structure) = layout.structure.as_mut() else { return };
    for (k, &i) in chosen.iter().enumerate() {
        let Berth { bank, n, width } = berths[i];
        let length = rng.range(stage.0, stage.1);
        let boats = whole(&mut rng, boats);
        let laid = Stage { afloat: beam <= share * width, material: Some("timber"), ..Stage::new(length, boats) };
        structure.quays.extend(lay_landing(&format!("{seed}\u{1}fishing-{k}"), &culture, surface, bank, n, laid));
    }
}

/// The nearest raster cell is often the crossing itself. Walk out on
/// the dry shoulder of a bridge abutment and probe parallel to the span
/// beyond its exclusion zone. Keep the ordinary fishing rules and the
/// same 60 m walking budget. This is only for a town still without a berth.
fn bridge_stage(
    seed: &str, layout: &Layout, surface: Surface<'_>, main: &[bool], clearance: f64,
    berth: impl Fn(Point, Point) -> Option<Berth>,
) -> Option<(Vec<Quay>, Street)> {
    let geo = surface.geometry?;
    let (_, _, beam) = small_craft(&layout.culture)?;
    let share = num(&data()["fishingLandings"], "afloatBeamShare", 0.25);
    let walk = |a, b| geo.segment_dry(a, b) && crate::urban::routing::segment_clear(surface, a, b, FOOTPATH_GRADE);
    for (i, s) in layout.streets.iter().enumerate() {
        if !main[i] || s.role != "bridge" || s.path.len() < 2 { continue; }
        let last = s.path.len() - 1;
        for (j, k) in [(0, 1), (last, last - 1)] {
            let end = s.path[j];
            let run = dist(end, s.path[k]);
            if run < 0.1 || !layout.blocks.iter().any(|b| near_built(&b.shape.outer, end)) { continue; }
            let across = Point { x: (s.path[k].x - end.x) / run, y: (s.path[k].y - end.y) / run };
            let half = s.widths.get(j).copied().unwrap_or(0.0) * 0.5;
            for along in [left(across), neg(left(across))] {
                let edge = add(end, along, half);
                let Some(water) = (0..=(run.min(12.0) * 10.0) as usize).map(|k| k as f64 * 0.1)
                    .find(|&d| surface.wet(add(edge, across, d))) else { continue };
                if water < 0.4 || harbour::water_code(surface, add(edge, across, water)) != 3 { continue; }
                let lip = add(edge, across, water - 0.4);
                // The short turn to the edge is inside the existing deck
                // footprint. A block can already overlap that road end.
                let paved: Vec<_> = layout.blocks.iter().map(|b| inside(&b.shape.outer, end)).collect();
                if !walk(end, lip) || !jetty::clear(layout, end, lip, 0.6, &paved, Some(i)) { continue; }
                for offset in [5.0, 10.0, 15.0, 25.0, 35.0] {
                    let p = add(end, along, clearance + offset);
                    let Some(Berth { bank, n, width }) = berth(add(p, across, -7.0), add(p, across, 7.0)) else { continue };
                    let back = add(bank, n, -STRIP.0);
                    let a = add(back, left(n), 3.0);
                    let b = add(back, left(n), -3.0);
                    let foot = if dist(lip, a) < dist(lip, b) { a } else { b };
                    if dist(end, lip) + dist(lip, foot) > LEAD_REACH || !walk(lip, foot)
                        || !jetty::clear(layout, lip, foot, 0.6, &[], Some(i))
                        || !jetty::clear(layout, a, b, 2.6, &[], None) { continue; }
                    let stage = Stage { afloat: beam <= share * width, material: Some("timber"), ..Stage::new(7.5, 1) };
                    let items = lay_landing(seed, &layout.culture, surface, bank, n, stage);
                    if !items.iter().any(|q| matches!(q.kind.as_str(), "boat" | "boat-ashore")) { continue; }
                    let path = Street { path: vec![end, lip, foot], widths: vec![1.2; 3], rank: 4, role: "track".into() };
                    return Some((items, path));
                }
            }
        }
    }
    None
}

/// A main street this close (m) to a landing reaches it.
const LANDING_REACHED: f64 = 1.5;
/// Longest way (m) laid from a landing to the main network.
const LEAD_REACH: f64 = 60.0;
/// Width (m) of the way to a landing: a path.
const LEAD_WIDTH: f64 = 2.0;

/// Whether the straight walk from `a` (on a street) to `b` (at a landing) crosses no curtain, keeps off the
/// blocks and the wall works (reserve, ditch), stays dry but for its last metre and a half (the bank) and no
/// steeper than `FOOTPATH_GRADE` (a scarp is no way down).
fn clear_walk(layout: &Layout, surface: Surface<'_>, a: Point, b: Point) -> bool {
    let d = dist(a, b);
    let crosses = |c: Point, e: Point| {
        let side = |o: Point, p: Point, q: Point| (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
        let (d1, d2, d3, d4) = (side(c, e, a), side(c, e, b), side(a, b, c), side(a, b, e));
        d1 * d2 < 0.0 && d3 * d4 < 0.0
    };
    if layout.enclosures.iter().any(|e| e.path.windows(2).any(|w| crosses(w[0], w[1]))) {
        return false;
    }
    let steps = d.ceil().max(1.0) as usize;
    let held = |s: &Shape, p: Point| s.outer.len() >= 3 && inside(&s.outer, p);
    let at = |k: usize| {
        let f = k as f64 / steps as f64;
        Point { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }
    };
    let leg = d / steps as f64;
    (0..=steps).all(|k| {
        let f = k as f64 / steps as f64;
        let p = at(k);
        let ashore = d * (1.0 - f) >= LANDING_REACHED;
        (!ashore || (!surface.wet(p) && !surface.solid(p)))
            && (!ashore || k < 2 || (surface.height_at(p) - surface.height_at(at(k - 2))).abs() <= FOOTPATH_GRADE * 2.0 * leg)
            && !layout.blocks.iter().any(|b| held(&b.shape, p))
            && !layout.enclosures.iter().flat_map(|e| e.reserve.iter().chain(e.ditch.iter().map(|w| &w.shape))).any(|s| held(s, p))
    })
}

/// Invariant (every landing is on the network): a landing of the waterfront (a fishing stage, a plain or a
/// detached landing) that no street of the town's main network (with the regional `roads`) reaches within
/// `LANDING_REACHED` m gets a path from the nearest main street, `LEAD_REACH` m at most, on its side of the
/// walls (a landing outside a wall is reached through one of its gates, by the streets outside), dry and off
/// the blocks (`clear_walk`). The fortification derivation that follows keeps the piece of such a path on the
/// network like a built piece. A landing no such path reaches is logged. Idempotent.
pub(super) fn lead_to_landings(layout: &mut Layout, roads: &[Street], surface: Surface<'_>) {
    let Some(structure) = layout.structure.as_ref() else { return };
    let rings: Vec<Vec<Point>> = structure.quays.iter().filter(|q| q.kind == "landing" && q.shape.outer.len() >= 3).map(|q| q.shape.outer.clone()).collect();
    if rings.is_empty() {
        return;
    }
    let main = super::super::fortification::on_main_network(&layout.streets, roads);
    let mut laid: Vec<Street> = vec![];
    for ring in &rings {
        let edges = || (0..ring.len()).map(|k| (ring[k], ring[(k + 1) % ring.len()]));
        let to_ring = |p: Point| edges().map(|(a, b)| super::shore::segment_distance(p, a, b)).fold(f64::INFINITY, f64::min);
        let (x0, y0, x1, y1) = bbox(ring);
        let near = |s: &Street, r: f64| {
            let (sx0, sy0, sx1, sy1) = bbox(&s.path);
            sx0 < x1 + r && sx1 > x0 - r && sy0 < y1 + r && sy1 > y0 - r
        };
        let mains = || layout.streets.iter().enumerate().filter(|&(i, s)| main[i] && s.path.len() >= 2).map(|(_, s)| s);
        let reached = mains().chain(laid.iter()).filter(|s| near(s, LANDING_REACHED)).any(|s| {
            s.path.iter().any(|&p| to_ring(p) < LANDING_REACHED) || s.path.windows(2).any(|w| ring.iter().any(|&p| super::shore::segment_distance(p, w[0], w[1]) < LANDING_REACHED))
        });
        if reached {
            continue;
        }
        let c = Point { x: ring.iter().map(|p| p.x).sum::<f64>() / ring.len() as f64, y: ring.iter().map(|p| p.y).sum::<f64>() / ring.len() as f64 };
        // Per main segment in reach: its point nearest the landing, and the landing's edge nearest that point.
        let mut ways: Vec<(f64, Point, Point)> = mains()
            .filter(|s| !OFF_BANK.contains(&s.role.as_str()) && near(s, LEAD_REACH))
            .flat_map(|s| s.path.windows(2).map(|w| (w[0], w[1])).collect::<Vec<_>>())
            .filter_map(|(a, b)| {
                let (dx, dy) = (b.x - a.x, b.y - a.y);
                let l2 = dx * dx + dy * dy;
                let t = if l2 > 1e-12 { (((c.x - a.x) * dx + (c.y - a.y) * dy) / l2).clamp(0.0, 1.0) } else { 0.0 };
                let m = Point { x: a.x + t * dx, y: a.y + t * dy };
                let start = edges()
                    .map(|(p, q)| {
                        let (ex, ey) = (q.x - p.x, q.y - p.y);
                        let e2 = ex * ex + ey * ey;
                        let u = if e2 > 1e-12 { (((m.x - p.x) * ex + (m.y - p.y) * ey) / e2).clamp(0.0, 1.0) } else { 0.0 };
                        Point { x: p.x + u * ex, y: p.y + u * ey }
                    })
                    .min_by(|p, q| dist(*p, m).total_cmp(&dist(*q, m)))?;
                let d = dist(start, m);
                (d <= LEAD_REACH).then_some((d, m, start))
            })
            .collect();
        ways.sort_by(|a, b| a.0.total_cmp(&b.0));
        match ways.into_iter().find(|&(_, m, start)| clear_walk(layout, surface, m, start)) {
            Some((_, m, start)) => laid.push(Street { path: vec![m, start], widths: vec![LEAD_WIDTH; 2], rank: 4, role: "track".into() }),
            None => super::super::warnings::log_warning_detail(format_args!(
                "{}: the landing at ({:.0}, {:.0}) has no clear way to the town's streets within {LEAD_REACH:.0} m.",
                layout.key, c.x, c.y
            )),
        }
    }
    layout.streets.extend(laid);
}

/// The land around a point on a coarse grid of the drawn water (cells of
/// `cell` metres, `side` a side, at most 512).
pub(super) struct Land {
    member: Vec<bool>,
    /// Cells outside its outer coast. An inland pond is no trade route.
    outside: Vec<bool>,
}
/// Coarse grid side and cell size for `Land`.
fn coarse(surface: Surface<'_>) -> (usize, f64) {
    let side = surface.n.clamp(16, 512);
    (side, surface.width / side as f64)
}
fn coarse_dry(surface: Surface<'_>, i: usize, known: &mut [u8]) -> bool {
    let (side, cell) = coarse(surface);
    if known[i] == 0 {
        let p = Point { x: ((i % side) as f64 + 0.5) * cell, y: ((i / side) as f64 + 0.5) * cell };
        known[i] = if surface.wet(p) { 2 } else { 1 };
    }
    known[i] == 1
}
/// The island under `c`: its land, flooded on the coarse grid from the
/// nearest dry cell. Even a large island can be closed by a narrow strait.
/// A mainland or peninsula reaches the map edge and stops the flood there.
pub(super) fn island(surface: Surface<'_>, c: Point) -> Option<Land> {
    // The dry chambers of an Underdark map are enclosed by rock.
    if surface.n < 2 || surface.geometry.is_some_and(|g| g.has_solid()) { return None; }
    let (side, cell) = coarse(surface);
    let mut known = vec![0u8; side * side];
    let (cx, cy) = ((c.x / cell).floor().clamp(0.0, (side - 1) as f64) as isize, (c.y / cell).floor().clamp(0.0, (side - 1) as f64) as isize);
    let start = (0..=3isize)
        .flat_map(|r| (-r..=r).flat_map(move |dy| (-r..=r).map(move |dx| (cx + dx, cy + dy))))
        .filter(|&(x, y)| x >= 0 && y >= 0 && x < side as isize && y < side as isize)
        .map(|(x, y)| y as usize * side + x as usize)
        .find(|&i| coarse_dry(surface, i, &mut known))?;
    let mut member = vec![false; side * side];
    member[start] = true;
    let mut stack = vec![start];
    while let Some(i) = stack.pop() {
        let (x, y) = (i % side, i / side);
        if x == 0 || y == 0 || x + 1 == side || y + 1 == side {
            return None;
        }
        for j in [i + 1, i - 1, i + side, i - side] {
            if !member[j] && coarse_dry(surface, j, &mut known) {
                member[j] = true;
                stack.push(j);
            }
        }
    }
    // Flood the complement from the frame, including any surrounding
    // mainland. Only water on this side of the coast can take a berth.
    let mut outside = vec![false; side * side];
    outside[0] = true;
    stack.push(0);
    while let Some(i) = stack.pop() {
        let (x, y) = (i % side, i / side);
        for j in [(x > 0).then(|| i - 1), (x + 1 < side).then_some(i + 1),
            (y > 0).then(|| i - side), (y + 1 < side).then_some(i + side)].into_iter().flatten() {
            if !outside[j] && !member[j] {
                outside[j] = true;
                stack.push(j);
            }
        }
    }
    Some(Land { member, outside })
}

/// A village or town that lives from the water: a fishing activity, or the
/// port function of its programme.
fn fishing(cfg: &LayoutConfig) -> bool {
    cfg.programme.template.contains("fishing") || cfg.programme.functions.is_some_and(|f| f.port > 0.0)
}

/// The foot of a shore below a town. `Shelf`: dry land at most `SHELF_RISE`
/// above the water within 8 m of the bank (a beach, a cove floor, a ledge):
/// room for a landing. `Steep`: no shelf, but a bank a footpath can come down
/// (boats moor at its foot). `Sheer`: a cliff rising faster than `SHEER` over
/// its first 10 m: nothing lands there.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Foot {
    Shelf,
    Steep,
    Sheer,
}
impl Foot {
    /// What the ground adds to the score of a shore.
    fn score(self) -> f64 {
        match self { Foot::Shelf => 0.5, Foot::Steep => 0.0, Foot::Sheer => -5.0 }
    }
}
/// A shore weighed for a landing. Its ground costs the shore detail of a stretch of coast: it is read only for the
/// shores whose `bound` (the score on the best ground) reaches the top.
struct RankedShore {
    bound: f64,
    /// Without the ground.
    score: f64,
    order: usize,
    bank: Point,
    n: Point,
    foot: Option<Foot>,
}
impl Ord for RankedShore {
    /// Highest bound first; at the same bound the unread ground, then the first shore.
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.bound.total_cmp(&other.bound)
            .then(self.foot.is_none().cmp(&other.foot.is_none()))
            .then(other.order.cmp(&self.order))
    }
}
impl PartialOrd for RankedShore {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl PartialEq for RankedShore {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other).is_eq()
    }
}
impl Eq for RankedShore {}
/// Highest shelf above the water (m).
const SHELF_RISE: f64 = 2.5;
/// A sheer cliff rises faster than this over its first 10 m (rise over run, about 65°).
const SHEER: f64 = 2.1;
/// Steepest leg of a footpath down to a landing (switchbacks keep each leg under it).
pub(super) const FOOTPATH_GRADE: f64 = 0.35;
/// The foot of the shore at `bank` (first water), `n` towards the water.
fn foot(surface: Surface<'_>, bank: Point, n: Point) -> Foot {
    let water = surface.height_at(add(bank, n, 0.5));
    let rise = |d: f64| surface.height_at(add(bank, n, -d)) - water;
    if rise(8.0) <= SHELF_RISE {
        Foot::Shelf
    } else if rise(10.0) / 10.0 > SHEER {
        Foot::Sheer
    } else {
        Foot::Steep
    }
}

/// Every island settlement has a harbour, and a seaside village at least a
/// landing, even when the planner laid no quay. The landing stands on the
/// settlement's own waterfront when its streets come within 30 m of the
/// water; otherwise it is detached at a sheltered cove with a track to
/// the nearest street. On islands consider the whole coast, including a
/// town inland whose nearest shore is several kilometres away.
pub(super) fn shore_landing(seed: &str, layout: &mut Layout, population: u32, cfg: &LayoutConfig, surface: Surface<'_>, land: Option<&Land>, trade: bool) {
    let centre = layout.center;
    let (side, cell) = coarse(surface);
    let insular = land.is_some() || cfg.site_archetype == "island";
    // Match settlement placement's coastal fringe even for a hand-placed
    // plain site. Only a port or fishing settlement seeks a detached cove.
    let port = fishing(cfg) || harbour::declared_port(cfg) || matches!(cfg.site_archetype.as_str(), "harbor" | "lakeshore");
    let fringe = crate::settlements::extent_radius(population) + 70.0;
    let reach = if insular { surface.width * std::f64::consts::SQRT_2 } else if port { fringe.max(400.0) } else { fringe };
    if !insular {
        // Reject inland places on the cheap planning grid, before sampling
        // the vector shore. Rivers have their own perennial test below.
        let n = surface.n;
        if n == 0 || surface.water.len() < n * n { return; }
        let index = |v: f64| ((v / surface.width * n as f64) as usize).min(n - 1);
        let span = |v: f64| index(v - reach - cell)..=index(v + reach + cell);
        if !span(centre.y).any(|y| {
            let row = &surface.water[y * n..(y + 1) * n][span(centre.x)];
            row.contains(&1) || port && row.contains(&2)
        }) { return; }
    }
    if cfg.port_type != "bare" && jetty::place(seed, layout, population, surface, if insular { fringe.max(400.0) } else { reach }, &[]) {
        return;
    }
    // The town: the vertices of its own streets (not its water works).
    let mut town: Vec<Point> = layout
        .streets
        .iter()
        .filter(|s| !matches!(s.role.as_str(), "bridge" | "pier" | "landing" | "mole" | "boardwalk" | "causeway" | "ford" | "track"))
        .flat_map(|s| s.path.iter().copied())
        .collect();
    if town.is_empty() {
        town.push(centre);
    }
    let near_town = |p: Point| town.iter().map(|&q| dist(p, q)).fold(f64::INFINITY, f64::min);
    // Shore cells within reach: dry (on the island: its own land), water beside them.
    let mut known = vec![0u8; side * side];
    let at = |i: usize| Point { x: ((i % side) as f64 + 0.5) * cell, y: ((i / side) as f64 + 0.5) * cell };
    let span = |v: f64| (((v - reach) / cell).floor().max(1.0) as usize, (((v + reach) / cell).ceil().max(1.0) as usize).min(side - 2));
    let ((x0, x1), (y0, y1)) = (span(centre.x), span(centre.y));
    let mut shores: Vec<(Point, Point)> = vec![];
    for y in y0..=y1 {
        for x in x0..=x1 {
            let i = y * side + x;
            if dist(at(i), centre) > reach || !land.map_or_else(|| coarse_dry(surface, i, &mut known), |l| l.member[i]) {
                continue;
            }
            let mut n = Point { x: 0.0, y: 0.0 };
            for (j, dx, dy) in [(i + 1, 1.0, 0.0), (i - 1, -1.0, 0.0), (i + side, 0.0, 1.0), (i - side, 0.0, -1.0)] {
                if land.map_or_else(|| !coarse_dry(surface, j, &mut known), |l| l.outside[j])
                    && !surface.solid(at(j)) {
                    n = Point { x: n.x + dx, y: n.y + dy };
                }
            }
            let l = n.x.hypot(n.y);
            if l > 1e-9 {
                let n = Point { x: n.x / l, y: n.y / l };
                shores.push((at(i), n));
            }
        }
    }
    // A long coast is sampled: at most 400 shore cells are weighed.
    let stride = shores.len().div_ceil(400).max(1);
    let shores: Vec<(Point, Point)> = shores.into_iter().step_by(stride).collect();
    let shelter = |(p, n): (Point, Point)| {
        let o = add(p, n, cell + 4.0);
        (0..16)
            .filter(|&k| {
                let d = rotate(Point { x: 1.0, y: 0.0 }, k as f64 * std::f64::consts::PI / 8.0);
                (1..=30).any(|s| !surface.wet(add(o, d, s as f64 * 4.0)))
            })
            .count() as f64
            / 16.0
    };
    let nearest = shores.iter().map(|s| dist(s.0, centre)).fold(f64::INFINITY, f64::min);
    let scale = if insular { (nearest * 1.5).max(200.0) } else { reach };
    let bridges: Vec<_> = layout.streets.iter()
        .filter(|s| matches!(s.role.as_str(), "bridge" | "causeway" | "ford"))
        .flat_map(|s| s.path.windows(2)).collect();
    // Shores by their best possible score; the ground of a shore is read when its turn comes.
    let mut ranked = std::collections::BinaryHeap::new();
    for (order, (p, n)) in shores.into_iter().enumerate() {
        // The first real water outward from this dry cell. Starting
        // farther inland can pick the opposite bank of a narrow spit.
        let Some(bank) = (1..=(cell * 3.0).ceil() as usize).map(|k| add(p, n, k as f64 * 0.5))
            .find(|&q| surface.wet(q)) else { continue };
        // Never turn a nearby wadi into a harbour. River berths are laid
        // by landing/fishing_landings, or stream_landing for a declared port.
        match surface.classify_water(bank) {
            1 => {}
            2 if insular || port => {}
            _ => continue,
        }
        if trade && bridges.iter().any(|w| shore::segment_distance(bank, w[0], w[1]) < 22.0) { continue; }
        let gap = near_town(bank);
        let score = if gap <= 30.0 + cell {
            3.0 - gap / (30.0 + cell)
        } else if !port && !insular {
            -gap / scale
        } else {
            shelter((p, n)) - 0.6 * dist(p, centre) / scale
        };
        ranked.push(RankedShore { bound: score + Foot::Shelf.score(), score, order, bank, n, foot: None });
    }
    // A sheltered cove can be cut off by an escarpment. Retry on other
    // stretches of coast, keeping expensive route searches bounded.
    let (length, boats) = match cfg.programme.harbour_population(population) {
        0..TOWN_PORT if trade => (22.0, 3),
        0..150 => (8.0, 1),
        150..TOWN_PORT => (14.0, 2),
        _ if trade => (32.0, 3),
        _ => (24.0, 3),
    };
    let mut tried = vec![];
    let mut selected = None;
    let mut track = vec![];
    while let Some(shore) = ranked.pop() {
        let RankedShore { score, bank, n, .. } = shore;
        let Some(shore_foot) = shore.foot else {
            let found = foot(surface, bank, n);
            // A small shelf under a cliff may carry the deck even where no
            // grade-limited track can come down from the town above it.
            let back = add(bank, n, -STRIP.0);
            if found != Foot::Sheer || trade && !surface.wet(back)
                && surface.height_at(back) - surface.height_at(bank) <= SHELF_RISE {
                ranked.push(RankedShore { bound: score + found.score(), foot: Some(found), ..shore });
            }
            continue;
        };
        if tried.iter().any(|&p| dist(p, bank) < 16.0) { continue; }
        tried.push(bank);
        let stage = Stage { trade, strip: trade || shore_foot == Foot::Shelf, ..Stage::new(length, boats) };
        let sea = cfg.port_type != "bare" && surface.geometry.is_some_and(|g| g.at_sea(bank));
        let access = shore_access(layout, cfg, surface, &town, bank, n);
        // The feeder has already found a way down the scarp. Look along
        // this stretch of vector coast from its last dry point. A small
        // strip is a last resort, not a prerequisite for trying a jetty.
        if sea && let Some(path) = &access && !path.is_empty()
            && jetty::place(seed, layout, population, surface, 16.0, path) {
            return;
        }
        let items = lay_landing(seed, &layout.culture, surface, bank, n, stage);
        if items.iter().any(|q| matches!(q.kind.as_str(), "boat" | "boat-ashore")) {
            if let Some(path) = access && (!sea || path.windows(2).all(|w| jetty::clear(layout, w[0], w[1], LEAD_WIDTH * 0.5, &[], None))) {
                if track.is_empty() {
                    track = path;
                    selected = Some(items);
                }
                if !sea { break; }
            }
            // Islands still depend on boats when the router cannot
            // reach the best viable shore. Keep the port alone.
            else if trade && selected.is_none() {
                selected = Some(items);
            }
        }
        if tried.len() >= 12 { break; }
    }
    if let Some(mut items) = selected {
        if track.len() >= 2 {
            layout.streets.push(Street { widths: vec![2.0; track.len()], path: track, rank: 4, role: "track".into() });
        }
        if cfg.port_type == "bare" {
            items.retain(|q| PLATFORM_KINDS.contains(&q.kind.as_str()));
        }
        if let Some(structure) = layout.structure.as_mut() {
            structure.quays.extend(items);
        }
    }
}

fn shore_access(layout: &Layout, cfg: &LayoutConfig, surface: Surface<'_>, town: &[Point], bank: Point, n: Point) -> Option<Vec<Point>> {
    use super::super::routing;
    let grade = if super::super::profiles::stairs_allowed(cfg, &layout.culture) { cfg.max_stair_grade } else { cfg.max_lane_grade.max(FOOTPATH_GRADE) };
    let start = add(bank, n, -3.0);
    let (target, gap) = town.iter().map(|&q| (q, dist(start, q))).fold((layout.center, f64::INFINITY), |b, c| if c.1 < b.1 { c } else { b });
    if surface.wet(start) || surface.wet(target) { return None; }
    if gap <= 4.0 {
        return Some(if surface.geometry.is_some_and(|g| g.at_sea(bank)) { vec![target] } else { vec![] });
    }
    // Check long direct tracks against the entire water and grade profile.
    // Keep switchback searches local, on the planner's bounded 161² grid.
    if gap > 1500.0 {
        return routing::segment_clear(surface, start, target, grade).then(|| vec![start, target]);
    }
    let margin = 60.0;
    let bounds = (start.x.min(target.x) - margin, start.y.min(target.y) - margin, start.x.max(target.x) + margin, start.y.max(target.y) + margin);
    routing::RoutePlanner::feeder(surface, bounds, grade).route(start, target, grade)
}

/// A village's or an Underdark port: one plain landing on its waterfront in
/// place of the planner's quay platforms, piers and landing stages. On the
/// quay reach nearest the centre (among the longer ones), at the drawn
/// waterline: a strip of 14 m for a village, up to 40 m for a larger town
/// of a `simple` family, its posts and two or three boats alongside. The
/// quay street stays a street on the bank. Idempotent.
pub(super) fn simple_landing(seed: &str, layout: &mut Layout, population: u32, surface: Surface<'_>) {
    let Some(structure) = layout.structure.as_ref() else { return };
    let platforms: Vec<Quay> = structure.quays.iter().filter(|q| PLATFORM_KINDS.contains(&q.kind.as_str()) && q.material != "water").cloned().collect();
    let fronts = {
        let b = Builder {
            surface,
            platforms: platforms.iter().map(|q| (bbox(&q.shape.outer), &q.shape)).collect(),
            solid: vec![],
            occupied: vec![],
            items: vec![],
            rng: Rng::new(seed),
            stone: false,
            has_mole: false,
            boats: 0,
            boat_cap: 0,
            posts: 0,
            cargo: 0,
            level_at: None,
        };
        b.fronts(&layout.streets)
    };
    let centre = layout.center;
    let mid = |f: &Front| add(f.a, f.t, f.len * 0.5);
    let chosen = fronts.iter().max_by(|a, b| {
        let score = |f: &Front| f.len.min(40.0) - 0.1 * dist(mid(f), centre);
        score(a).total_cmp(&score(b))
    });
    // The bank: the first drawn water from the middle of the reach.
    let landing = chosen.and_then(|f| {
        let p = mid(f);
        (0..120).map(|k| k as f64 * 0.5).find(|&e| surface.wet(add(p, f.n, e))).map(|e| (add(p, f.n, e), *f))
    });
    // Out: the planner's platforms and its piers and stages into the water;
    // the quay street becomes an ordinary street on the bank (no quay paving
    // in 2D or 3D).
    layout.streets.retain(|s| !matches!(s.role.as_str(), "pier" | "landing" | "mole"));
    for s in layout.streets.iter_mut().filter(|s| s.role == "quay") {
        s.role = "street".into();
    }
    let Some(structure) = layout.structure.as_mut() else { return };
    structure.quays.clear();
    if jetty::place(seed, layout, population, surface, (crate::settlements::extent_radius(population) + 70.0).max(400.0), &[]) {
        return;
    }
    let Some((bank, f)) = landing else { return };
    // Empty works send a clipped sea quay through shore_landing's
    // routed search. Only inland water still needs this bank strip.
    if surface.geometry.is_some_and(|g| g.at_sea(bank)) { return; }
    let (length, boats) = if population < TOWN_PORT { (if population < 150 { 8.0 } else { 14.0 }, if population < 150 { 1 } else { 2 }) } else { ((14.0 + population as f64 / 250.0).min(40.0), 3) };
    let items = lay_landing(seed, &layout.culture, surface, bank, f.n, Stage::new(length.min(f.len.max(8.0)), boats));
    if let Some(structure) = layout.structure.as_mut() {
        structure.quays.extend(items);
    }
}
