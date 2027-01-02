//! Halls of East Asia: posts on a stone base under a curved roof, a plan counted in bays. One hall is one range of a
//! compound, one shop of a street, one storey of a pagoda. The front lies at -y, the ridge along x.
use crate::rng::Rng;
use serde_json::{Value, json};

/// How a region builds: the slope of its roofs (rise over half the depth), the width of a bay, its base, its eaves.
struct School { slope: f64, bay: f64, base: [f64; 2], eaves: f64, lift: f64, hang: f64, ridge: f64 }
const NORTH: School = School { slope: 0.66, bay: 3.2, base: [0.3, 0.55], eaves: 0.75, lift: 0.1, hang: 0.3, ridge: 0.3 };
const SOUTH: School = School { slope: 0.6, bay: 3.0, base: [0.15, 0.3], eaves: 0.8, lift: 0.12, hang: 0.28, ridge: 0.3 };
const KOREA: School = School { slope: 0.76, bay: 2.5, base: [0.4, 0.6], eaves: 1.1, lift: 0.45, hang: 0.34, ridge: 0.3 };
const JAPAN: School = School { slope: 0.52, bay: 1.95, base: [0.1, 0.45], eaves: 0.9, lift: 0.04, hang: 0.1, ridge: 0.22 };
const VIETNAM: School = School { slope: 0.66, bay: 2.6, base: [0.25, 0.5], eaves: 0.85, lift: 0.14, hang: 0.2, ridge: 0.3 };
fn school(name: &str) -> &'static School {
    match name { "south" => &SOUTH, "korea" => &KOREA, "japan" => &JAPAN, "vietnam" => &VIETNAM, _ => &NORTH }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(in crate::urban) enum Use { Shop, Home, Hall }

pub(in crate::urban) struct Hall<'a> {
    pub school: &'a str,
    /// Half length along the front, half depth.
    pub half: [f64; 2],
    /// What it stands on (a lower storey of a pagoda), the height of its walls, its storeys.
    pub from: f64,
    pub eave: f64,
    pub floors: u32,
    pub thatch: bool,
    pub kind: Use,
    /// 0 plain, 1 a rich house, 2 a temple or a hall of state.
    pub rank: u8,
    /// Its back wall runs along the street, and the gate of the lot is in it.
    pub gate: bool,
    /// Nothing touches its right and left ends.
    pub free: [bool; 2],
    /// It stands alone on its lot: its roof may have hips.
    pub alone: bool,
    /// Another storey stands on it.
    pub carries: bool,
    pub body: f64,
    pub seed: &'a str,
}

/// One letter a bay: `s` a screen to the floor, `w` a screen over a low wall, `l` slats, `p` an open shop, `x` wall, `d` a gate.
fn bays(n: usize, one: char, middle: Option<char>) -> String {
    (0..n).map(|i| if 2 * i + 1 == n { middle.unwrap_or(one) } else { one }).collect()
}

/// The ridge over the walls, for the height the map gives the building.
pub(in crate::urban) fn rise(school_name: &str, half_depth: f64) -> f64 { (school(school_name).slope * half_depth).min(7.0) }

pub(in crate::urban) fn hall(h: &Hall) -> Value {
    let s = school(h.school);
    let r = &mut Rng::new(h.seed).fork("hall");
    let [hx, hy] = h.half;
    let grand = h.rank >= 2;
    let upper_body = h.from > 0.0;
    let base = if upper_body { 0.0 } else if grand { (0.1 * hx).clamp(0.7, 1.5) } else { (s.base[0] + (s.base[1] - s.base[0]) * f64::from(h.rank.min(1))) * r.range(0.85, 1.15) } * h.body;
    let tall = h.eave - h.from - base;
    let n = ((2.0 * hx / (s.bay * h.body * if grand { 1.25 } else { 1.0 })).round() as usize).clamp(1, 11);
    // China and Korea count their bays odd; a shop or a townhouse takes what its ground gives.
    let n = if n % 2 == 0 && n > 2 && h.kind != Use::Shop && h.school != "japan" { n - 1 } else { n };
    let stepped = h.school == "south" && !h.alone && !upper_body;
    let hips = if h.carries || upper_body { 1.0 }
        else if h.alone && !h.thatch && (grand || matches!(h.school, "korea") || h.school == "japan" && h.rank >= 1) { r.range(0.46, 0.56) }
        else if h.thatch && h.alone { 0.8 }
        else { 0.0 };
    let eaves = s.eaves * if grand { 1.9 } else if h.rank == 1 { 1.15 } else { r.range(0.85, 1.05) } * h.body;
    let eaves = eaves.min(0.42 * hy);
    let ends = if hips > 0.0 { eaves } else if h.free[0] && h.free[1] { 0.14 } else { 0.03 };
    let gallery = if upper_body || h.kind == Use::Shop || 2.0 * hy < 4.6 * h.body { 0.0 }
        else if grand || h.school == "korea" || h.rank >= 1 || h.school == "vietnam" && h.alone { (0.24 * hy).clamp(0.9, 2.0) * h.body.min(1.2) }
        else { 0.0 };
    // A body of a tower or a pagoda is one room high: its eaves and its windows go round it.
    let two = !upper_body && h.floors >= 2 && tall > 4.0 * h.body;
    let upper = if two { h.from + base + tall * if h.school == "japan" { 0.58 } else { 0.54 } } else { 0.0 };
    let blind = String::new;
    let (front, above) = match (h.kind, h.school) {
        (Use::Shop, "japan") => {
            let front: String = (0..n).map(|i| if i == n - 1 || r.chance(0.3) { 'p' } else { 'l' }).collect();
            (front, (0..n).map(|_| if r.chance(0.4) { 'x' } else { 'l' }).collect())
        }
        (Use::Shop, _) => (bays(n, 'p', None), bays(n, 'w', None)),
        (_, "japan") if grand || h.rank >= 1 => (bays(n, 's', None), bays(n, 'w', None)),
        (_, "japan") => ((0..n).map(|i| if i == n / 2 { 's' } else if r.chance(0.35) { 'x' } else { 'l' }).collect(), (0..n).map(|_| if r.chance(0.5) { 'x' } else { 'l' }).collect()),
        _ if grand => (bays(n, 's', None), bays(n, 'w', None)),
        (_, "korea") => ((0..n).map(|i| if n > 1 && (i == 0 || i == n - 1) { 'w' } else { 's' }).collect(), blind()),
        (_, "vietnam") => (bays(n, 's', None), bays(n, 'w', None)),
        _ => (bays(n, 'w', Some('s')), bays(n, 'w', None)),
    };
    let front = if upper_body { bays(n, 'w', None) } else { front };
    // The back is a wall; on the street it has the gate at one end, and small lights under the eaves of the others.
    let back = if h.gate && !upper_body { let left = r.chance(0.5); (0..n).map(|i| if i == if left { 0 } else { n - 1 } { 'd' } else { 'x' }).collect() }
        else if upper_body { bays(n, 'w', None) }
        else if h.school == "korea" || h.school == "japan" { (0..n).map(|_| if r.chance(0.4) { 'w' } else { 'x' }).collect() }
        else { blind() };
    let deep = ((2.0 * hy / (s.bay * h.body)).round() as usize).clamp(1, 7);
    let mut side = |free: bool| if upper_body { bays(deep, 'w', None) }
        else if free && matches!(h.school, "korea" | "japan") && !(h.kind == Use::Shop) { (0..deep).map(|_| if r.chance(0.35) { 'w' } else { 'x' }).collect() }
        else { String::new() };
    let (right, left) = (side(h.free[0]), side(h.free[1]));
    let two_up = |up: String| if two { up } else { String::new() };
    json!({
        "half": [hx, hy], "from": h.from, "base": h.from + base, "eave": h.eave, "rise": rise(h.school, hy) * if h.carries { 0.9 } else { 1.0 },
        "over": [eaves, ends], "hips": hips, "hang": if h.thatch { 0.04 } else if grand { s.hang + 0.1 } else { s.hang }, "lift": if h.thatch { 0.0 } else { s.lift * if upper_body || h.carries { 3.5 } else if grand { 2.2 } else { 1.0 } * h.body },
        "ridge": s.ridge * if grand { 1.6 } else { 1.0 }, "finial": if h.thatch { 0.0 } else if h.carries { 0.0 } else if grand { 1.1 } else if h.school == "japan" { 0.22 } else { 0.32 + 0.16 * f64::from(h.rank) },
        "stepped": stepped, "gallery": gallery, "upper": upper, "ledge": if two && h.kind == Use::Shop || two && h.school == "japan" { eaves.min(1.1) } else { 0.0 },
        "sides": [front, right, back, left], "above": [two_up(above), blind(), blind(), blind()],
        "rank": h.rank, "thatch": h.thatch,
    })
}
