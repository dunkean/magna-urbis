//! What a building is made of, before any wall is drawn: which rooms of its table (`recipes`), how many, how large, and in
//! which part of it. The cutting then makes room for this list.
use crate::Use;
use crate::geometry::{edges, signed_area};
use crate::recipes::{Ask, Recipe, Spot};
use magna_urbis_random::Rng;

/// The place of a body in the building.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum BodyRole {
    House,
    /// Horses below, hay above, a ladder between them.
    Stable,
    /// Stands apart in the yard: the brewhouse, and often the privies.
    Apart,
}

/// Net floor and width (m², m) a room needs to be used, and the range of floor it looks right in.
pub struct Need {
    pub area: f64,
    pub width: f64,
    pub right: (f64, f64),
}

pub fn need(kind: Use) -> Need {
    let n = |area, width, lo, hi| Need { area, width, right: (lo, hi) };
    match kind {
        Use::Hall => n(10.0, 2.7, 12.0, 75.0),
        Use::Parlour => n(7.5, 2.3, 10.0, 20.0),
        Use::Kitchen => n(7.0, 2.2, 10.0, 28.0),
        Use::Buttery => n(2.8, 1.4, 4.0, 11.0),
        Use::Store => n(2.5, 1.2, 4.0, 14.0),
        Use::Host => n(7.0, 2.1, 9.0, 32.0),
        Use::Shop => n(8.0, 2.4, 10.0, 34.0),
        Use::Workshop => n(8.5, 2.4, 11.0, 75.0),
        Use::Brewhouse => n(9.0, 2.4, 12.0, 36.0),
        Use::Stable => n(12.0, 2.8, 16.0, 140.0),
        Use::Tack => n(3.0, 1.4, 4.0, 12.0),
        Use::Gateway => n(12.0, 2.7, 14.0, 40.0),
        Use::Privy => n(1.2, 0.95, 1.5, 4.5),
        Use::Chamber => n(5.5, 2.0, 7.0, 28.0),
        Use::Dormitory => n(14.0, 2.8, 20.0, 40.0),
        Use::Closet => n(1.4, 0.9, 2.5, 7.0),
        Use::Servants => n(6.0, 2.0, 10.0, 40.0),
        Use::Lumber => n(4.0, 1.6, 8.0, 80.0),
        Use::Passage | Use::Landing => n(3.0, 0.9, 4.0, 14.0),
        Use::Gallery => n(0.8, 0.8, 1.0, 14.0),
        Use::Loft => n(6.0, 2.0, 8.0, 160.0),
        Use::Ground | Use::Court | Use::Choir | Use::Porch | Use::Tower | Use::Stage | Use::Cell => n(2.0, 1.0, 4.0, 400.0),
    }
}

/// 1 inside the range, down to 0 at half its low end or twice its high end.
pub fn fit(x: f64, (lo, hi): (f64, f64)) -> f64 {
    if x < lo { ((x / lo - 0.5) * 2.0).max(0.0) } else if x > hi { (2.0 - x / hi).max(0.0) } else { 1.0 }
}

/// Floor inside the walls: outer walls stand inside the outline, partitions on their line.
pub fn net_area(ring: &[crate::Point], outer: f64) -> f64 {
    let around: f64 = edges(ring).map(|(a, b)| crate::geometry::dist(a, b)).sum();
    signed_area(ring).abs() - outer * crate::OUTER_WALL - (around - outer).max(0.0) * crate::PARTITION / 2.0
}

/// A room asked for: its floor with its share of the walls (m²), at least, wished and at most.
#[derive(Clone, Copy, Debug)]
pub struct Want {
    pub kind: Use,
    pub lo: f64,
    pub ideal: f64,
    pub hi: f64,
}

/// From the floor one walks on to the floor the room takes on the plan.
fn want(kind: Use, lo: f64, ideal: f64, hi: f64) -> Want {
    let gross = |net: f64| net * 1.08 + 0.9;
    let lo = lo.max(need(kind).area);
    let ideal = ideal.max(lo);
    Want { kind, lo: gross(lo), ideal: gross(ideal), hi: gross(hi.max(ideal)) }
}

/// Bedrooms of every size. Lodgings: most of them ordinary, some narrow, now and then a good one. In a `home` they are
/// fewer and larger, with a small one for the children.
pub fn chamber(home: bool, rng: &mut Rng) -> Want {
    let x = rng.float();
    if home {
        let ideal = if x < 0.3 { rng.range(8.0, 11.0) } else if x < 0.7 { rng.range(13.5, 18.0) } else { rng.range(20.0, 27.0) };
        return want(Use::Chamber, ideal * 0.75, ideal, ideal * 1.35);
    }
    let ideal = if x < 0.35 { rng.range(7.5, 10.0) } else if x < 0.8 { rng.range(10.5, 14.5) } else { rng.range(16.0, 21.0) };
    want(Use::Chamber, ideal * 0.8, ideal, (ideal * 1.3).min(24.0))
}
pub fn small(kind: Use) -> Want {
    match kind {
        Use::Privy => want(kind, 1.3, 2.4, 4.2),
        Use::Closet => want(kind, 2.0, 3.6, 7.0),
        _ => want(kind, 3.0, 6.0, 12.0),
    }
}
fn asked(a: &Ask, all: f64, rng: &mut Rng) -> Want {
    let ideal = (all * a.share * rng.range(0.88, 1.14)).clamp(a.size.0, a.size.1);
    want(a.kind, ideal * 0.72, ideal, ideal * 1.45)
}
/// The rooms wished upstairs before the chambers, for `all` m² of floor.
pub fn first(recipe: &Recipe, all: f64, rng: &mut Rng) -> Vec<Want> {
    recipe.first.iter().filter(|a| all >= a.from).filter_map(|a| rng.chance(a.chance).then(|| asked(a, all, rng))).collect()
}

/// One body to furnish on the ground floor.
pub struct Place {
    /// Floor left once the stairs are in (m²).
    pub free: f64,
    /// Inside the outer walls (m).
    pub depth: f64,
    /// Touches the body of the front door.
    pub near: bool,
}

/// The bodies of the house, and what already stands elsewhere on the plot.
pub struct House<'a> {
    pub main: usize,
    pub places: &'a [Option<Place>],
    pub elsewhere: &'a [Use],
}

/// The rooms of the ground floor, body by body; `None` when one that the building cannot lack has no place (its leading
/// room alone, when `loose`).
pub fn ground(recipe: &Recipe, h: &House, loose: bool, rng: &mut Rng) -> Option<Vec<Vec<Want>>> {
    let all: f64 = h.places.iter().flatten().map(|p| p.free).sum();
    let front = h.places[h.main].as_ref()?.free;
    let mut out: Vec<Vec<Want>> = h.places.iter().map(|_| vec![]).collect();
    let mut left: Vec<f64> = h.places.iter().map(|p| p.as_ref().map_or(0.0, |p| p.free)).collect();
    let mut lead = f64::MAX;
    for a in recipe.ground {
        // A house that nothing fits in does without some of what it could have.
        if all < a.from || h.elsewhere.contains(&a.kind) || !rng.chance(if loose && !a.must { a.chance * 0.5 } else { a.chance }) {
            continue;
        }
        let mut w = asked(a, all, rng);
        if a.kind == recipe.lead {
            let most = front * if front > 45.0 { 0.8 } else { 1.0 };
            (w.ideal, w.lo) = (w.ideal.min(most), w.lo.min(most * 0.85));
            // The one room of a small house takes all of it.
            if loose && front < 26.0 {
                w.hi = w.hi.max(front * 1.1);
            }
            lead = w.ideal;
        } else if !matches!(a.kind, Use::Stable | Use::Gateway) {
            // Nothing rivals the leading room.
            let most = lead * recipe.ratio * 0.85;
            (w.lo, w.ideal, w.hi) = (w.lo.min(most), w.ideal.min(most), w.hi.min(most * 1.1));
        }
        let weigh = |i: usize| -> f64 {
            let Some(p) = &h.places[i] else { return 0.0 };
            if left[i] < w.lo || p.depth < need(w.kind).width {
                return 0.0;
            }
            let near = if p.near { 1.0 } else { 0.25 };
            match (a.spot, i == h.main) {
                (Spot::Front, true) => if a.kind == recipe.lead { 1.0 } else { 3.0 },
                (Spot::Front, false) => if a.kind == recipe.lead { 0.0 } else { near },
                (Spot::Near, true) => 0.9,
                (Spot::Near, false) => 3.0 * near,
                (Spot::Far, true) => 0.7,
                (Spot::Far, false) => 2.0,
                (Spot::Wide, _) => left[i] * left[i],
            }
        };
        let weights: Vec<f64> = (0..left.len()).map(weigh).collect();
        let total: f64 = weights.iter().sum();
        if total <= 0.0 {
            if a.must && (!loose || a.kind == recipe.lead) {
                return None;
            }
            continue;
        }
        let mut t = rng.float() * total;
        let i = weights.iter().position(|&x| { t -= x; t < 0.0 }).unwrap_or(h.main);
        left[i] -= w.ideal;
        out[i].push(w);
    }
    // What is left: lodgings at an inn, more stores and then lodgings elsewhere.
    for (i, rooms) in out.iter_mut().enumerate() {
        let Some(p) = &h.places[i] else { continue };
        let mut stores = rooms.iter().filter(|w| w.kind == Use::Store).count();
        loop {
            let (ideal, hi) = rooms.iter().fold((0.0, 0.0), |s, w| (s.0 + w.ideal, s.1 + w.hi));
            let spare = p.free - ideal;
            if spare < 0.06 * p.free || (hi > p.free * 1.04 && spare < if recipe.lodges { 11.0 } else { 16.0 }) {
                break;
            }
            let store = stores == 0 || spare < 9.5 || !recipe.lodges && stores < 2 && rng.chance(0.5);
            stores += usize::from(store);
            rooms.push(if store { small(Use::Store) } else { chamber(!recipe.lodges, rng) });
            if rooms.len() > 24 {
                return None;
            }
        }
    }
    Some(out)
}
