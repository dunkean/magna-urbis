//! The low homes of the modern and future towns.
use super::*;

/// Boxes of sheet and board set on each other a little askew, a stair outside, more huts on the last.
pub(super) fn stacked_units(f: &Frame, r: &mut Rng, wealth: f64) -> Works {
    let mut out = Works::of("units");
    let [w, d] = f.size;
    let n = 2 + r.int(0, 1 + (1.4 * wealth) as u32);
    for k in 0..n {
        let split = w > 8.5 && r.chance(0.6);
        let cut = if split { w * r.range(-0.12, 0.12) } else { 0.5 * w };
        for (x0, x1) in if split { vec![(-0.5 * w, cut), (cut, 0.5 * w)] } else { vec![(-0.5 * w, 0.5 * w)] } {
            let play = || 0.0;
            let (a, b) = (r.range(0.1, 0.5), r.range(0.1, 0.5));
            let y0 = -0.5 * d + 0.9 + r.range(-0.8, 0.5) * f64::from(k.min(1)) + play();
            let y1 = 0.5 * d - 0.3 - r.range(0.0, 0.14) * d * f64::from(k);
            let last = k + 1 == n;
            out.parts.push(mass([x0 + a, y0, x1 - b, y1], 2.75 * f64::from(k), 2.75, [if k == 0 { if r.chance(0.5) { "p" } else { "d" } } else { "K" }.into(), "n".into(), "n".into(), "x".into()], 2.8, r.int(0, 5)).roof(if last { if r.chance(0.5) { "huts" } else { "slant" } } else { "flat" }, 0.5, 0.3));
        }
    }
    out.gear = vec!["pipes", "signs"];
    out
}

/// Homes whose floors step back: each terrace is the roof of the one below.
pub(super) fn stepped_row(f: &Frame, r: &mut Rng) -> Works {
    let mut out = Works::of("brutal");
    let [w, d] = f.size;
    let (n, storey, homes) = (r.int(2, 4) as usize, 2.9, (w / 5.4).floor().max(1.0));
    let hx = 0.5 * 5.4 * homes;
    let step = ((d - 8.0) / n as f64).clamp(1.4, 3.3);
    for k in 0..n {
        let y0 = -0.5 * d + step * k as f64;
        out.parts.push(mass([-hx, y0, hx, 0.5 * d - 0.3], storey * k as f64, storey, [if k == 0 { "d" } else { "t" }.into(), "x".into(), if k % 2 == 0 { "w" } else { "i" }.into(), "x".into()], 5.4, k as u32 % 3).roof(if k + 1 == n { "flat" } else { "garden" }, 0.0, 0.0));
    }
    // Walls between the homes run through every terrace.
    out.gear = vec!["fins"];
    out
}

/// Baťa's cube: red brick, a flat roof, one family or two, on a lawn without fences.
pub(super) fn works_house(f: &Frame, r: &mut Rng, wealth: f64) -> Works {
    let mut out = Works::of("works-house");
    let [w, d] = f.size;
    let double = w > 11.0 && wealth < 0.7;
    let (hx, hy) = (0.5 * w.min(if double { 13.0 } else { r.range(8.0, 9.6) }), 0.5 * d.min(r.range(8.0, 9.4)));
    let side = || rows("n", "n", 2);
    out.parts.push(mass([-hx, -hy, hx, hy], 0.0, 2.95, [if wealth > 0.7 { "dw" } else { "dn" }.into(), side(), "nw".into(), side()], if double { hx } else { 2.0 * hx / if wealth > 0.7 { 2.0 } else { 1.0 } }.max(4.0), r.int(1, 3)));
    if wealth > 0.55 && 0.5 * w - hx > 1.5 { out.slabs.push([hx, -hy + 0.6, (hx + 2.6).min(0.5 * w), -hy + 4.2, 2.6, 0.18]); }
    out
}

/// Nissen huts and cabins of scrap in the gaps of the dead town.
pub(super) fn salvage(f: &Frame, r: &mut Rng, wealth: f64) -> Works {
    let mut out = Works::of("salvage");
    let [w, d] = f.size;
    if r.chance(0.45) {
        // Half a barrel of sheet, its end on the street. Lengths go by sheets of 1.8 m.
        let radius = if w > 9.0 && wealth > 0.5 { 3.65 } else { 2.45 };
        if 2.0 * radius + 0.5 < w {
            let n = ((d - 1.5) / 1.83).floor().clamp(4.0, 8.0);
            let (y0, x) = (-0.5 * d + 1.0, r.range(-0.5, 0.5) * (w - 2.0 * radius - 0.5));
            out.parts.push(mass([x - radius, y0, x + radius, y0 + 1.83 * n], 0.0, 2.5, std::array::from_fn(|_| String::new()), 2.0, 0).turned(1).roof("vault", radius, 0.12));
            out.parts.push(mass([x - 1.5, y0 - 0.35, x + 1.5, y0 + 0.5], 0.0, 2.05, ["d".into(), "x".into(), "x".into(), "x".into()], 3.0, 2).roof("slant", 0.15, 0.2));
            out.stacks.push([x + 0.55 * radius, y0 + 2.2, 0.09, 0.5 * radius, radius + 1.1]);
            return out;
        }
    }
    let n = 1 + r.int(0, 1 + (1.5 * wealth) as u32);
    let mut y = -0.5 * d + 0.3;
    for k in 0..n {
        let (bw, bd) = (r.range(0.55, 0.9) * w.min(9.0), r.range(3.0, 4.6));
        if y + bd > 0.5 * d { break; }
        let x = r.range(-0.5, 0.5) * (w - bw - 0.6);
        out.parts.push(mass([x - 0.5 * bw, y, x + 0.5 * bw, y + bd], 0.0, r.range(2.1, 2.5), [if k == 0 { "d" } else { "m" }.into(), "n".into(), "x".into(), "x".into()], bw.min(4.0), r.int(0, 3)).roof("slant", r.range(0.4, 0.9), 0.35));
        y += bd + r.range(0.0, 0.9);
    }
    out.stacks.push([out.parts[0].ring[2][0] - 0.6, out.parts[0].ring[2][1] - 0.5, 0.09, 2.0, 4.1]);
    out.gear = vec!["rubble"];
    out
}

/// True when the street lies to the south of the home (y grows to the south).
fn south_in_front(f: &Frame) -> bool {
    f.u.x < 0.0
}

/// BedZED: a row three floors high, a wall of glass to the south whatever the street does, wood to the north, turf and cowls on a roof that falls to the north.
pub(super) fn sun_row(f: &Frame, r: &mut Rng) -> Works {
    let mut out = Works::of("timber");
    let [w, d] = f.size;
    let homes = (w / 5.2).floor().max(1.0);
    let (hx, hy, n) = (0.5 * 5.2 * homes, 0.5 * d.min(r.range(10.0, 12.0)), r.int(2, 3) as usize);
    let sun = south_in_front(f);
    let (sunny, shade) = (rows("t", "t", n), rows("d", "n", n));
    let [front, back] = if sun { [sunny, shade] } else { [shade, sunny] };
    let p = mass([-hx, -hy, hx, hy], 0.0, 2.85, [front, rows("x", "xn", n), back, rows("x", "xn", n)], 5.2, r.int(0, 1)).roof("slant", 1.5, 0.5);
    out.parts.push(if sun { p } else { p.turned(2) });
    out.gear = vec!["cowls"];
    out
}

/// Earthship: one floor behind a long glass, the earth heaped against its back.
pub(super) fn earthship(f: &Frame, r: &mut Rng) -> Works {
    let mut out = Works::of("earthship");
    let [w, d] = f.size;
    let (hx, hy) = (0.5 * w - 1.0, 0.5 * d.min(8.5));
    let sun = south_in_front(f);
    let p = mass([-hx, -hy, hx, hy], 0.0, 2.3, [if sun { "t" } else { "e" }.into(), "x".into(), if sun { "x" } else { "t" }.into(), "x".into()], 2.4, 0).roof("slant", 0.9, 0.35);
    out.parts.push(if sun { p } else { p.turned(2) });
    for k in 0..r.int(1, 3) { out.stacks.push([hx * (-0.6 + 0.6 * f64::from(k)), 0.3 * hy, 0.3, 2.2, 3.9]); }
    out.gear = vec!["berm"];
    out
}

/// The staff of the great houses: a white row, a garden on its roof.
pub(super) fn staff_row(f: &Frame, r: &mut Rng) -> Works {
    let mut out = Works::of("arcology");
    let [w, d] = f.size;
    let homes = (w / 5.6).floor().max(1.0);
    let (hx, hy, n) = (0.5 * 5.6 * homes, 0.5 * d.min(11.5), r.int(2, 3) as usize);
    out.parts.push(mass([-hx, -hy, hx, hy], 0.0, 2.9, [rows("d", "bw", n), rows("x", "xi", n), rows("t", "wb", n), rows("x", "xi", n)], 5.6, 0).roof("garden", 0.0, 0.0));
    out
}

/// Rooms on two floors along an outside gallery, an office under a folded roof, and a sign taller than both.
pub(super) fn motel(f: &Frame, r: &mut Rng, wealth: f64) -> Works {
    let mut out = Works::of("googie");
    let [w, d] = f.size;
    let (storey, deep) = (2.75, 6.6);
    let y = 0.5 * d - deep;
    let side = if r.chance(0.5) { 1.0 } else { -1.0 };
    out.parts.push(mass([-0.5 * w, y, 0.5 * w, 0.5 * d], 0.0, storey, ["dd".into(), "xx".into(), "nn".into(), "xx".into()], 4.1, r.int(1, 3)));
    out.slabs.push([-0.5 * w, y - 1.5, 0.5 * w, y, storey, 0.16]);
    out.slabs.push([-0.5 * w - 0.2, y - 1.9, 0.5 * w + 0.2, y, 2.0 * storey + 0.15, 0.2]);
    let n = (w / 4.1).round().max(2.0);
    for i in 0..=n as u32 { out.posts.push([-0.5 * w + 0.15 + (w - 0.3) * f64::from(i) / n, y - 1.45, 0.0, 2.0 * storey, 0.05]); }
    // The office at the corner of the street.
    if d > 17.0 {
        let (ow, od) = ((0.42 * w).clamp(6.5, 13.0), (d - deep - 5.0).clamp(4.5, 8.0));
        let x = side * (0.5 * w - 0.5 * ow - 0.8);
        out.parts.push(mass([x - 0.5 * ow, -0.5 * d + 0.9, x + 0.5 * ow, -0.5 * d + 0.9 + od], 0.0, 3.1, std::array::from_fn(|k| if k == 2 { "x" } else { "g" }.into()), 2.4, 0).roof("fold", if wealth > 0.3 { 1.3 } else { 0.8 }, 1.1));
    }
    out.gear = vec!["pylon"];
    out
}

/// Shops behind glass under one great folded roof on the street, flats and offices over them at the back.
pub(super) fn drive_in(f: &Frame, r: &mut Rng, cap: usize) -> Works {
    let mut out = Works::of("googie");
    let [w, d] = f.size;
    let (front, n) = ((0.42 * d).clamp(6.0, 11.0), (r.int(2, 5) as usize).min(cap));
    let (y0, tone) = (-0.5 * d + 1.4, r.int(1, 5));
    out.parts.push(mass([-0.5 * w + 0.8, y0, 0.5 * w - 0.8, y0 + front], 0.0, 3.6, ["g".into(), "g".into(), "x".into(), "g".into()], 2.6, 0).roof(if r.chance(0.6) { "fold" } else { "slant" }, r.range(1.1, 1.8), 1.3));
    out.parts.push(mass([-0.5 * w, y0 + front + 0.1, 0.5 * w, 0.5 * d], 0.0, 3.05, [rows("x", "wbw", n), rows("x", "x", n), rows("D", "bw", n), rows("x", "x", n)], 3.9, tone));
    out.gear = vec!["pylon"];
    out
}

/// Low, wide and pastel: an enamelled steel cottage, or a house under a roof in a V; the car always under its own roof.
pub(super) fn space_age(f: &Frame, r: &mut Rng, wealth: f64) -> Works {
    let mut out = Works::of("googie");
    let [w, d] = f.size;
    let side = if r.chance(0.5) { 1.0 } else { -1.0 };
    let port = 3.3;
    let plain = wealth < 0.35 || r.chance(0.3);
    let (bw, bd) = ((w - port - 0.4).min(if plain { 10.4 } else { 15.0 }), d.min(if plain { 8.4 } else { 10.5 }));
    let x0 = -0.5 * (bw + port) + if side < 0.0 { port } else { 0.0 };
    let (y0, tone) = (-0.5 * bd, r.int(1, 5));
    if plain {
        out.parts.push(mass([x0, y0, x0 + bw, y0 + bd], 0.0, 2.55, ["D".into(), "n".into(), "D".into(), "w".into()], bw / 3.0, tone).roof("gable", 0.2 * bd, 0.55));
    } else {
        out.parts.push(mass([x0, y0, x0 + bw, y0 + bd], 0.0, 2.6, [if r.chance(0.5) { "G" } else { "D" }.into(), "x".into(), "g".into(), "n".into()], bw / 5.0, tone).turned(1).roof("vee", r.range(1.1, 1.6), 1.0));
        // A wall of rough stone goes through the glass.
        let wx = x0 + bw * r.range(0.3, 0.6);
        out.parts.push(mass([wx, y0 - 1.3, wx + 0.45, y0 + 0.4], 0.0, 2.5, std::array::from_fn(|_| "x".into()), 2.0, 0).roof("none", 0.0, 0.0));
    }
    let (px0, px1) = if side > 0.0 { (x0 + bw, x0 + bw + port) } else { (x0 - port, x0) };
    out.slabs.push([px0, y0 + 0.8, px1, y0 + 6.2, 2.5, 0.16]);
    let edge = if side > 0.0 { px1 - 0.15 } else { px0 + 0.15 };
    for y in [y0 + 1.1, y0 + 5.9] { out.posts.push([edge, y, 0.0, 2.34, 0.05]); }
    out
}
