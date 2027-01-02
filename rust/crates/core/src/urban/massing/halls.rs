//! The buildings of a culture whose style names a school of halls (`forms/styles.json`, trait `halls`): every range of four
//! corners under a pitched roof, of a home, a shop or a temple, is drawn as a hall (`forms::shapes::eastern`). The volumes
//! keep their rings and heights; the page builds the halls from the plan each one carries.
use super::*;
use super::shape_geometry::Frame;
use super::super::forms::shapes::eastern::{self, Hall, Use};

struct Range { at: [usize; 2], ring: Vec<Point>, frame: Frame, base: f64, eave: f64 }

fn points(v: &Value) -> Vec<Point> {
    v.as_array().into_iter().flatten().filter_map(|p| Some(Point { x: p[0].as_f64()?, y: p[1].as_f64()? })).collect()
}
/// Deeper than this, a body has one roof behind another.
const DEEP: f64 = 11.5;

pub(super) fn dress(m: &Input, massing: &mut Value) {
    let school = super::super::forms::kit::traits(m.culture).halls.as_str();
    if school.is_empty() { return; }
    let Some(entries) = massing.as_array_mut() else { return };
    let body = body_scale(m.culture);
    let mut ranges: Vec<Range> = vec![];
    let mut others: Vec<Vec<Point>> = vec![];
    for (i, entry) in entries.iter().enumerate() {
        for (j, v) in entry["volumes"].as_array().into_iter().flatten().enumerate() {
            let ring = points(&v["ring"]);
            if v["minor"] == true || ring.len() < 3 { continue; }
            let pitched = matches!(v["roof"].as_str(), Some("gable" | "hip" | "pyramid")) && v["form"].is_null() && v["stilts_m"].is_null() && v["plan"].is_null();
            let frame = min_frame(&ring).filter(|f| pitched && f.half_w > 0.9 && ring_area(&ring).abs() > 0.9 * 4.0 * f.half_l * f.half_w);
            let (base, eave) = (v["base_m"].as_f64().unwrap_or(0.0), v["eave_m"].as_f64().unwrap_or(0.0));
            match frame {
                Some(frame) if eave - base > 1.5 * body => ranges.push(Range { at: [i, j], ring, frame, base, eave }),
                _ => others.push(ring),
            }
        }
    }
    if ranges.is_empty() { return; }
    let ground: Vec<&Range> = ranges.iter().filter(|r| r.base == 0.0).collect();
    let k = ground.len().max(1) as f64;
    let yard = ground.iter().fold(Point { x: 0.0, y: 0.0 }, |p, r| Point { x: p.x + r.frame.c.x / k, y: p.y + r.frame.c.y / k });
    let shop = m.function == "mixed" || m.role.starts_with("dwelling.shop") || m.role.starts_with("commerce") || m.role.starts_with("craft");
    let state = m.role.starts_with("worship") || super::super::functions::function(m.role).is_some_and(|f| matches!(f, "reign" | "govern" | "tell-time" | "learn" | "hold"));
    let largest = ground.iter().map(|r| r.frame.half_l * r.frame.half_w).fold(0.0, f64::max);
    let rural = matches!(m.zone, "village" | "hamlet" | "rural");
    // Shops of a Chinese town raise white fire walls between them as often as not, one way for a whole lot.
    let school = if school == "china" { if shop && !rural && Rng::new(m.seed).fork("fire-walls").chance(0.5) { "south" } else { "north" } } else { school };
    let mut gated = false;
    let mut plans: Vec<([usize; 2], Value, f64)> = vec![];
    for (n, range) in ranges.iter().enumerate() {
        let f = range.frame;
        let street = frontage(&range.ring, m.fronts, 1.5);
        let away = Point { x: yard.x - f.c.x, y: yard.y - f.c.y };
        let across = perp(f.u);
        let inward = (away.x * across.x + away.y * across.y).abs() > 0.8 * f.half_w && ground.len() > 1;
        // A shop, and any house of Japan or Vietnam, opens on its street; the ranges of a compound look at its yard.
        let opens = street.filter(|_| shop || !inward || matches!(school, "japan" | "vietnam"));
        let out = if let Some(s) = opens { s.outward } else {
            let d = if inward { away.x * across.x + away.y * across.y } else { to_nearest(f.c, m.fronts).map_or(-1.0, |d| d.x * across.x + d.y * across.y) };
            if d >= 0.0 { across } else { Point { x: -across.x, y: -across.y } }
        };
        // x along the front, y away from it.
        let along = Point { x: -out.y, y: out.x };
        let g = frame_along(&range.ring, along);
        let touched = |x: f64, y: f64| {
            let p = Point { x: g.c.x + along.x * x - out.x * y, y: g.c.y + along.y * x - out.y * y };
            ranges.iter().enumerate().any(|(i, o)| i != n && o.base < range.eave && o.eave > range.base && within(&o.ring, p)) || others.iter().any(|o| within(o, p))
        };
        let end = |s: f64| ![-0.6, 0.0, 0.6].iter().any(|t| touched(s * (g.half_l + 0.7), t * g.half_w));
        let free = [end(1.0), end(-1.0)];
        let carries = ranges.iter().any(|o| o.base > range.base && o.base >= range.eave - 0.6 && within(&range.ring, o.frame.c));
        let main = f.half_l * f.half_w >= 0.8 * largest;
        let rank = if state && main { 2 } else if state || m.wealth > 0.72 && main || m.role.starts_with("elite") || m.role == "dwelling.mansion" { 1 } else { 0 };
        let gate = opens.is_none() && !gated && street.is_some_and(|s| s.outward.x * out.x + s.outward.y * out.y < -0.5);
        gated |= gate;
        let v = &entries[range.at[0]]["volumes"][range.at[1]];
        let thatch = matches!(v["cover"].as_str(), Some("thatch" | "reed" | "palm" | "bamboo"));
        let alone = free == [true, true] && (street.is_none() || rural || state || ground.len() > 1 && !shop) && !(state && street.is_some() && !main);
        let halls = if range.base > 0.0 || rank == 2 { 1 } else { (2.0 * g.half_w / DEEP).ceil().max(1.0) as usize };
        let half_w = g.half_w / halls as f64;
        let list: Vec<Value> = (0..halls).map(|i| {
            let y = -g.half_w + half_w * (2 * i + 1) as f64;
            let mut hall = eastern::hall(&Hall {
                school, half: [g.half_l, half_w], from: range.base, eave: range.eave, floors: v["floors"].as_u64().unwrap_or(1) as u32, thatch,
                kind: if i > 0 { Use::Home } else if shop && opens.is_some() { Use::Shop } else if state { Use::Hall } else { Use::Home },
                rank, gate: gate && i + 1 == halls, free, alone: alone && halls == 1, carries, body, seed: &format!("{}:{}:{}:{i}", m.seed, range.at[0], range.at[1]),
            });
            hall["place"] = json!([round2(g.c.x - out.x * y), round2(g.c.y - out.y * y), out.x.atan2(-out.y)]);
            hall
        }).collect();
        plans.push((range.at, json!({"kind": "eastern", "school": school, "halls": list, "seed": Rng::new(m.seed).fork("look").int(0, 1 << 20)}), eastern::rise(school, half_w)));
    }
    for ([i, j], plan, rise) in plans {
        if m.landmark { entries[i]["own"] = json!(true); }
        let v = &mut entries[i]["volumes"][j];
        v["rise_m"] = json!(round2(rise));
        v["plan"] = plan;
    }
    // Chimneys, dormers and porches of a western kit have no place on these roofs.
    for v in entries.iter_mut().filter_map(|e| e["volumes"].as_array_mut()).filter(|v| v.iter().any(|v| !v["plan"].is_null())).flatten() {
        if v["minor"] == true { v["of_plan"] = json!(true); }
    }
}

fn to_nearest(c: Point, fronts: &[[Point; 2]]) -> Option<Point> {
    fronts.iter().map(|[a, b]| Point { x: (a.x + b.x) / 2.0 - c.x, y: (a.y + b.y) / 2.0 - c.y }).min_by(|a, b| a.x.hypot(a.y).total_cmp(&b.x.hypot(b.y)))
}
