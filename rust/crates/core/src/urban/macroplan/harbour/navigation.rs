//! Navigable frontage and protection of sea access.

use super::*;

/// Narrowest water a quay may front (m): two barges' beams and the way
/// between them. A stream narrower than this is crossed and banked, not
/// berthed.
pub(super) const NAVIGABLE: f64 = 10.0;

/// Width of the water beside a quay (m): across the first water met within
/// 15 m and two raster cells of the path, square to it, at a quarter, half and three quarters of
/// its length; the median of the three (the open sea counts as wide).
pub(super) fn channel_width(surface: Surface<'_>, path: &[Point]) -> f64 {
    // The quay stands back from the raster shore by up to a cell or two.
    let reach = 15.0 + 2.0 * surface.width / surface.n as f64;
    let l = length(path);
    let mut widths: Vec<f64> = [0.25, 0.5, 0.75]
        .iter()
        .filter_map(|&f| {
            let at = sub_path(path, 0.0, l * f);
            let (&p, &q) = (at.last()?, at.get(at.len().checked_sub(2)?)?);
            let n = left(unit(q, p));
            let across = |s: f64| {
                let first = (1..=(2.0 * reach) as usize)
                    .map(|k| k as f64 * 0.5)
                    .find(|&d| surface.wet(add(p, n, s * d)))?;
                let mut d = first;
                while d < first + 200.0 && surface.wet(add(p, n, s * (d + 0.5))) {
                    d += 0.5;
                }
                Some(d + 0.5 - first)
            };
            across(1.0).into_iter().chain(across(-1.0)).reduce(f64::max)
        })
        .collect();
    widths.sort_by(f64::total_cmp);
    widths.get(widths.len() / 2).copied().unwrap_or(0.0)
}

/// Whether the water beside a quay (15 m plus two raster cells) is a river.
/// Underdark: the first obstacle met square to the front (at a quarter, half or three quarters
/// of it, within 15 m plus two raster cells) is cave rock: a wall foot, not a shore.
pub(super) fn rock_side(surface: Surface<'_>, path: &[Point]) -> bool {
    let l = length(path);
    let reach = (15.0 + 2.0 * surface.width / surface.n as f64).ceil() as usize;
    [0.25, 0.5, 0.75].into_iter().any(|f| {
        let at = sub_path(path, 0.0, l * f);
        let (Some(&p), Some(&q)) = (at.last(), at.get(at.len().saturating_sub(2))) else {
            return false;
        };
        let n = left(unit(q, p));
        (1..=reach)
            .flat_map(|d| [add(p, n, d as f64), add(p, n, -(d as f64))])
            .find(|&x| surface.wet(x))
            .is_some_and(|x| surface.solid(x))
    })
}

pub(super) fn river_side(surface: Surface<'_>, path: &[Point]) -> bool {
    let l = length(path);
    let at = sub_path(path, 0.0, l * 0.5);
    let (Some(&p), Some(&q)) = (at.last(), at.get(at.len().saturating_sub(2))) else {
        return false;
    };
    let n = left(unit(q, p));
    (1..=(15.0 + 2.0 * surface.width / surface.n as f64).ceil() as usize)
        .flat_map(|d| [add(p, n, d as f64), add(p, n, -(d as f64))])
        .map(|x| code(surface, x))
        .find(|&c| c != 0)
        == Some(3)
}

/// Physical water served by a quay, across its embankment apron.
pub(in super::super::super) fn front_water(surface: Surface<'_>, path: &[Point]) -> Option<(&'static str, f64)> {
    front_cell(surface, path).map(|(c, q)| (["sea", "lake", "river"][usize::from(c) - 1], surface.height_at(q)))
}

/// The water code (1 sea, 2 lake, 3 river) and the point of the first water square to the middle of a front.
fn front_cell(surface: Surface<'_>, path: &[Point]) -> Option<(u8, Point)> {
    let at = sub_path(path, 0.0, length(path) * 0.5);
    let (&p, &previous) = (at.last()?, at.get(at.len().checked_sub(2)?)?);
    let n = left(unit(previous, p));
    let reach = (20.0 + 2.0 * surface.width / surface.n as f64).ceil() as usize;
    (1..=reach).flat_map(|d| [add(p, n, d as f64), add(p, n, -(d as f64))]).find_map(|q| {
        let c = code(surface, q);
        (1..=3).contains(&c).then_some((c, q))
    })
}

/// How large a harbour its water carries, whatever the size of its town (`harbours.json` `portTiers`). Ordered:
/// a town takes the best water its fronts face.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub(in super::super::super) enum PortTier {
    /// Water narrower than `NAVIGABLE`: a declared port's few planks and a boat, no quay.
    Landing,
    /// A river or lake: landing stages, laid out as a plain landing by the furniture (its quay line a bank street).
    Small,
    /// A large or sea-linked lake, a navigable waterway: real quays of a medium port.
    Medium,
    /// The sea: the harbour scaled to its town.
    Full,
}
impl PortTier {
    /// Most inhabitants a harbour of this tier is scaled for (`portTiers.population`).
    fn population(self) -> u32 {
        let key = match self {
            Self::Landing => "landing",
            Self::Small => "small",
            Self::Medium => "medium",
            Self::Full => return u32::MAX,
        };
        tiers()["population"][key].as_u64().map_or(u32::MAX, |n| n.min(u64::from(u32::MAX)) as u32)
    }
}
fn tiers() -> &'static serde_json::Value {
    &super::super::super::harbour_furniture::data()["portTiers"]
}

/// Inhabitants a harbour on water of `tier` is scaled for: the population it serves (`harbour_population`, the
/// town or its declared hinterland), capped by what its water carries. The one scale of piers, moles, harbour
/// types and the quay programme; the quay line (`quay_budget`) is the bank street and stays uncapped.
pub(in super::super::super) fn port_population(programme: &crate::urban::programme::ProgrammeContext, population: u32, tier: PortTier) -> u32 {
    programme.harbour_population(population).min(tier.population())
}

/// The tier of the best water the fronts `paths` face (`Full`, uncapped, when none faces water). The sea is `Full`. A lake is
/// `Medium` when it meets the sea on the town's map or its water there covers `largeLakeKm2` (flooded on the
/// planning grid, once per lake), else `Small`. A river is `Medium` when it carries boats under the map's climate
/// (`river_navigable`, undeclared) and is `waterwayWidth` wide, `Small` from `NAVIGABLE`, else `Landing`.
fn port_tier<'a>(surface: Surface<'_>, paths: impl IntoIterator<Item = &'a [Point]>) -> PortTier {
    let mut best: Option<PortTier> = None;
    let mut lakes = vec![];
    for path in paths {
        let known = best.unwrap_or(PortTier::Landing);
        let tier = match front_cell(surface, path) {
            Some((1, _)) => PortTier::Full,
            Some((2, q)) if known < PortTier::Medium => lake_tier(surface, q, &mut lakes),
            Some((3, _)) if known < PortTier::Medium => {
                let width = channel_width(surface, path);
                let waterway = tiers()["waterwayWidth"].as_f64().unwrap_or(60.0);
                if width >= waterway && river_navigable(surface, width, false) {
                    PortTier::Medium
                } else if width >= NAVIGABLE {
                    PortTier::Small
                } else {
                    PortTier::Landing
                }
            }
            Some(_) => known,
            None => continue,
        };
        best = Some(known.max(tier));
        if best == Some(PortTier::Full) {
            break;
        }
    }
    // Fronts on no water the planning grid knows: nothing caps the harbour.
    best.unwrap_or(PortTier::Full)
}

/// The tier of the water the quay streets of a plan face.
pub(in super::super::super) fn quay_tier(surface: Surface<'_>, streets: &[Street]) -> PortTier {
    port_tier(surface, streets.iter().filter(|s| s.role == "quay" && s.path.len() >= 2).map(|s| s.path.as_slice()))
}

/// Whether the harbour of a plan's quays shapes its town wall (harbour fronts the curtain passes behind, a port
/// quarter the circuit reaches out to or walls apart): only a real port, `Medium` or `Full`. The landing stages of
/// a small river or lake, and the fishing landings, never pull a curtain: they lie inside the town where its wall
/// already meets the bank, else in a faubourg outside.
pub(in super::super::super) fn walled_port(surface: Surface<'_>, streets: &[Street]) -> bool {
    quay_tier(surface, streets) >= PortTier::Medium
}

/// The tier of the lake whose water holds `q`, flooded over the lake cells of the planning grid until it meets
/// the sea or covers `largeLakeKm2`. `seen` marks the cells already flooded (1 small lake, 2 medium).
fn lake_tier(surface: Surface<'_>, q: Point, seen: &mut Vec<u8>) -> PortTier {
    let n = surface.n;
    if n == 0 || surface.water.len() < n * n {
        return PortTier::Small;
    }
    let cell = surface.width / n as f64;
    let (x, y) = (((q.x / cell).max(0.0) as usize).min(n - 1), ((q.y / cell).max(0.0) as usize).min(n - 1));
    // The wet margin of a dry planning cell: the nearest lake cell.
    let Some(start) = (y.saturating_sub(2)..=(y + 2).min(n - 1))
        .flat_map(|j| (x.saturating_sub(2)..=(x + 2).min(n - 1)).map(move |i| j * n + i))
        .filter(|&i| surface.water[i] == 2)
        .min_by_key(|&i| (i % n).abs_diff(x) + (i / n).abs_diff(y))
    else {
        return PortTier::Small;
    };
    if seen.is_empty() {
        *seen = vec![0; n * n];
    }
    if seen[start] != 0 {
        return if seen[start] == 2 { PortTier::Medium } else { PortTier::Small };
    }
    let large = tiers()["largeLakeKm2"].as_f64().unwrap_or(8.0) * 1e6 / (cell * cell);
    let (mut stack, mut flooded, mut linked) = (vec![start], vec![start], false);
    seen[start] = 1;
    while let Some(i) = stack.pop() {
        if flooded.len() as f64 >= large {
            linked = true;
            break;
        }
        let (x, y) = (i % n, i / n);
        let next = [(x > 0).then(|| i - 1), (x + 1 < n).then_some(i + 1), (y > 0).then(|| i - n), (y + 1 < n).then_some(i + n)];
        for j in next.into_iter().flatten() {
            match (surface.water[j], seen[j]) {
                (1, _) | (2, 2) => linked = true,
                (2, 0) => {
                    seen[j] = 1;
                    stack.push(j);
                    flooded.push(j);
                }
                _ => {}
            }
        }
        if linked {
            break;
        }
    }
    if linked {
        for i in flooded {
            seen[i] = 2;
        }
        PortTier::Medium
    } else {
        PortTier::Small
    }
}

pub(in super::super::super) fn navigable(layout: &super::super::super::Layout, surface: Surface<'_>) -> bool {
    let declared = layout.config.as_ref().is_some_and(declared_port);
    layout.streets.iter().any(|s| s.role == "quay" && navigable_front(surface, &s.path, declared))
}

/// A town declared a port (`programme.navigable_access`: the "Site as a port" option, a Fantasy Map Generator port
/// burg) berths on any real river water: `river_navigable` lifts its climate and flow rule for it.
pub(in super::super::super) fn declared_port(cfg: &LayoutConfig) -> bool {
    cfg.programme.navigable_access
}

/// Whether boats berth along this front: the water beside it is `NAVIGABLE` wide, it is no cave rock, and a river
/// there carries enough water all year (`river_navigable`). Sea and lake fronts keep the width rule alone.
pub(super) fn navigable_front(surface: Surface<'_>, path: &[Point], declared: bool) -> bool {
    let width = channel_width(surface, path);
    width >= NAVIGABLE && !rock_side(surface, path) && (!river_side(surface, path) || river_navigable(surface, width, declared))
}

/// The one navigability test of a river reach whose bed is `bed` m wide (as the water raster and the vector ribbons
/// draw it), under the climate zone of the map (`Geography::climate_zone`, none: a humid map). It carries real
/// flow (the catchment its bed was sized from, `vector_water::rivers::channel_width` inverted, reaches the zone's
/// perennial threshold, `harbours.json` `navigation`) and its running water, the zone's `thread` share of the bed,
/// is `minWater` wide. A dry or seasonal bed of an arid zone (a wadi) fails the catchment rule: no port, quay or
/// landing stage stands on it; its fords, mills and washing places are not this test's business. A `declared` port
/// (`declared_port`) passes whatever its climate and flow: the caller still finds real water to berth on.
pub(in super::super::super) fn river_navigable(surface: Surface<'_>, bed: f64, declared: bool) -> bool {
    if declared {
        return true;
    }
    let rules = RiverNavigation::of(surface.geometry.and_then(|g| g.climate_zone()));
    bed * rules.thread >= rules.min_water && catchment_km2(bed) >= rules.min_catchment_km2
}

/// Whether a river bed `bed` m wide holds water all year under the climate zone of the map: its catchment reaches
/// the zone's perennial threshold (`navigation.zones.<zone>.minCatchmentKm2`, as for `river_navigable`), or
/// `perennialCatchmentKm2` where the zone sets none (a humid brook flows all year, a wadi or a seasonal bed does
/// not). Enough for fishermen's boats (`harbour_furniture` fishing landings), not for a port.
pub(in super::super::super) fn river_perennial(surface: Surface<'_>, bed: f64) -> bool {
    catchment_km2(bed) >= RiverNavigation::of(surface.geometry.and_then(|g| g.climate_zone())).perennial_km2
}

/// Catchment (km²) a river bed `bed` m wide was sized from: `channel_width` (terrain `vector_water::rivers`,
/// 2.55 · km²^0.405 at width scale 1) inverted.
pub(in super::super::super) fn catchment_km2(bed: f64) -> f64 {
    (bed.max(0.0) / 2.55).powf(1.0 / 0.405)
}

/// River navigability thresholds of a climate zone (`harbours.json` `navigation`).
struct RiverNavigation {
    min_water: f64,
    min_catchment_km2: f64,
    /// Catchment of a bed that holds water all year (`river_perennial`).
    perennial_km2: f64,
    thread: f64,
}
impl RiverNavigation {
    fn of(zone: Option<&str>) -> Self {
        let data = &super::super::super::harbour_furniture::data()["navigation"];
        let zone = &data["zones"][zone.unwrap_or("")];
        let num = |v: &serde_json::Value, key: &str| v[key].as_f64().filter(|x| x.is_finite() && *x >= 0.0);
        Self {
            min_water: num(data, "minWater").unwrap_or(NAVIGABLE),
            min_catchment_km2: num(zone, "minCatchmentKm2").or_else(|| num(data, "minCatchmentKm2")).unwrap_or(0.0),
            perennial_km2: num(zone, "minCatchmentKm2").or_else(|| num(data, "perennialCatchmentKm2")).unwrap_or(0.0),
            thread: num(zone, "thread").unwrap_or(1.0).clamp(0.0, 1.0),
        }
    }
}

pub(in super::super::super) fn crosses_sea(surface: Surface<'_>, a: Point, b: Point) -> bool {
    let steps=(dist(a,b)/2.0).ceil().max(1.0) as usize;
    (0..=steps).any(|k| {let p=super::super::point(a,b,k as f64/steps as f64);surface.wet(p) && code(surface,p)==1})
}

/// New watercourse crossings cannot become bridges across a sea harbour.
/// An explicitly imported marine span keeps its own regional provenance.
pub(in super::super::super) fn keep_sea_access(streets: &mut Vec<Street>, surface: Surface<'_>, roads: &[Street]) {
    streets.retain(|s| {
        if !matches!(s.role.as_str(),"bridge"|"causeway"|"ford") || !s.path.windows(2).any(|w|crosses_sea(surface,w[0],w[1])) {return true;}
        let p=super::super::point(s.path[0],*s.path.last().unwrap(),0.5);
        roads.iter().filter(|r|matches!(r.role.as_str(),"bridge"|"causeway"))
            .any(|r|r.path.windows(2).any(|w|g::distance(p,w[0],w[1]).0<2.0))
    });
}

pub(in super::super::super) fn protect_navigation(layout: &mut super::super::super::Layout, surface: Surface<'_>, roads: &[Street]) {
    // Final network clearance already rejected obstructing decks and connected
    // admissible inland replacements, including those behind a marine basin.
    if layout.config.as_ref().is_some_and(|c| c.harbour_bridge_clearance)
        && layout.streets.iter().any(|s| s.role == "quay") { return; }
    let reserved:Vec<_>=layout.programme.iter().flat_map(|p|&p.reservations).map(|r|layout.streets.get(r.street).cloned()).collect();
    keep_sea_access(&mut layout.streets,surface,roads);
    if let Some(p)=&mut layout.programme {
        for (r,old) in p.reservations.iter_mut().zip(reserved) {
            if let Some(index)=old.and_then(|old|layout.streets.iter().position(|s|s.role==old.role && s.path==old.path)) {r.street=index;}
        }
    }
}
