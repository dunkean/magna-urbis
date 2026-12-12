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
    let at = sub_path(path, 0.0, length(path) * 0.5);
    let (&p, &previous) = (at.last()?, at.get(at.len().checked_sub(2)?)?);
    let n = left(unit(previous, p));
    let reach = (20.0 + 2.0 * surface.width / surface.n as f64).ceil() as usize;
    (1..=reach).flat_map(|d| [add(p, n, d as f64), add(p, n, -(d as f64))])
        .find_map(|q| match code(surface, q) {
            1 => Some(("sea", surface.height_at(q))),
            2 => Some(("lake", surface.height_at(q))),
            3 => Some(("river", surface.height_at(q))),
            _ => None,
        })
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

/// Catchment (km²) a river bed `bed` m wide was sized from: `channel_width` (terrain `vector_water::rivers`,
/// 2.55 · km²^0.405 at width scale 1) inverted.
pub(in super::super::super) fn catchment_km2(bed: f64) -> f64 {
    (bed.max(0.0) / 2.55).powf(1.0 / 0.405)
}

/// River navigability thresholds of a climate zone (`harbours.json` `navigation`).
struct RiverNavigation {
    min_water: f64,
    min_catchment_km2: f64,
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
