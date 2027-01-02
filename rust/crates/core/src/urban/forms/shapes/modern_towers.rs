//! The great buildings of the modern and future towns.
use super::*;

/// Kowloon: towers a few metres wide, built one against the other, each on its own account. The floors pass the ground.
pub(super) fn walled_city(f: &Frame, r: &mut Rng, wealth: f64, cap: usize) -> Works {
    let mut out = Works::of("kowloon");
    let [w, d] = f.size;
    let rows_deep = if d > 19.0 { 2 } else { 1 };
    let lane = 1.5;
    let depth = (d - 0.7 - lane * (rows_deep as f64 - 1.0)) / rows_deep as f64;
    for row in 0..rows_deep {
        let n = ((w / r.range(5.4, 7.4)).round() as usize).max(1);
        let cuts: Vec<f64> = (0..=n).map(|i| -0.5 * w + w * (i as f64 + if i > 0 && i < n { r.range(-0.12, 0.12) } else { 0.0 }) / n as f64).collect();
        let y0 = -0.5 * d + 0.7 + row as f64 * (depth + lane);
        let base = (r.range(8.0, 11.0) + 2.5 * wealth).min(cap as f64);
        for i in 0..n {
            // A town that stays low holds it to its storeys.
            let floors = ((base + r.range(-3.0, 3.0)).round().max(5.0) as usize).min(cap);
            let (x0, x1) = (cuts[i], cuts[i + 1]);
            let (out_front, tone, set) = (r.range(0.1, 0.7), r.int(0, 5), r.range(0.0, 1.2));
            let end = |side: bool| rows("", if side { "xnxnn" } else { "x" }, floors - 1);
            let [front, back] = if row == 0 { ["p", if rows_deep > 1 { "n" } else { "x" }] } else { ["n", "x"] };
            out.parts.push(mass([x0, y0, x1, y0 + depth - set], 0.0, 3.1, [front.into(), "x".into(), back.into(), "x".into()], 2.7, tone).roof("none", 0.0, 0.0));
            out.parts.push(mass([x0, y0 - if row == 0 { out_front } else { 0.35 }, x1, y0 + depth - set + 0.3], 3.1, r.range(2.6, 2.85), [rows("", "K", floors - 1), end(i + 1 == n), rows("", "Kn", floors - 1), end(i == 0)], r.range(2.3, 3.0), tone).roof("huts", 0.0, 0.0));
        }
    }
    out.gear = vec!["pipes", "signs"];
    out
}

/// Nakagin: capsules bolted on cores of stairs, each turned its own way, over two floors of offices.
pub(super) fn capsules(f: &Frame, r: &mut Rng, cap: usize) -> Works {
    let mut out = Works::of("capsule");
    let [w, d] = f.size;
    let cores = if w > 28.0 { 2 } else { 1 };
    let (bw, bd) = (w.min(15.0 * cores as f64), d.min(16.0));
    out.parts.push(mass([-0.5 * bw, -0.5 * bd, 0.5 * bw, 0.5 * bd], 0.0, 3.4, ["pg".into(), "gg".into(), "xg".into(), "gg".into()], 3.2, 0));
    for c in 0..cores {
        let (cx, cy) = ((c as f64 - 0.5 * (cores as f64 - 1.0)) * 13.6, r.range(-0.4, 0.4));
        let levels = (r.int(9, 12) as usize).min(cap.saturating_sub(3).max(4));
        let core = 2.55;
        out.parts.push(mass([cx - core, cy - core, cx + core, cy + core], 6.8, 2.5, std::array::from_fn(|_| "x".repeat(levels + 1)), 5.1, 0));
        for side in 0..4u32 {
            let turn = f64::from(side) * std::f64::consts::FRAC_PI_2;
            // Each side climbs half a floor after the last, as the stair does.
            let step = 0.62 * f64::from(side);
            for level in 0..levels {
                for k in [-1.0, 1.0] {
                    if r.chance(0.08) { continue; }
                    // One in five lies across.
                    let across = r.chance(0.2);
                    let (u, v) = (k * 1.28, -(core + if across { 1.3 } else { 2.0 }));
                    let (s, co) = turn.sin_cos();
                    if across && k > 0.0 { continue; }
                    let u = if across { 0.0 } else { u };
                    out.capsules.push([cx + u * co - v * s, cy + u * s + v * co, turn + if across { std::f64::consts::FRAC_PI_2 } else { 0.0 }, 7.3 + step + 2.52 * level as f64]);
                }
            }
        }
    }
    out.gear = vec!["aerial"];
    out
}

/// A tower of glass and ducts on a base that is a market, its corners cut, its head drawn in twice.
pub(super) fn megatower(f: &Frame, r: &mut Rng, wealth: f64, cap: usize) -> Works {
    let mut out = Works::of("neon");
    let [w, d] = f.size;
    let (hw, hd) = (0.5 * w, 0.5 * d);
    out.parts.push(mass([-hw, -hd, hw, hd], 0.0, 4.2, ["pKg".into(), "pxg".into(), "xxg".into(), "pxg".into()], 4.0, 0));
    let chamfered = |hx: f64, hy: f64, cx: f64, cy: f64, cut: f64| vec![[cx - hx + cut, cy - hy], [cx + hx - cut, cy - hy], [cx + hx, cy - hy + cut], [cx + hx, cy + hy - cut], [cx + hx - cut, cy + hy], [cx - hx + cut, cy + hy], [cx - hx, cy + hy - cut], [cx - hx, cy - hy + cut]];
    let (mut hx, mut hy) = ((hw - r.range(1.5, 3.0)).min(13.0), (hd - r.range(1.5, 3.0)).min(12.0));
    let (mut z, slack) = (12.6, [hw - hx - 0.5, hd - hy - 0.5]);
    let (cx, cy) = (slack[0] * r.range(-1.0, 1.0), slack[1] * r.range(-0.6, 1.0));
    let mut left = ((14.0 + 20.0 * wealth + r.range(0.0, 10.0)) as usize).min(cap.max(7) - 3);
    let tone = r.int(1, 2);
    while left > 3 && hx > 3.5 && hy > 3.5 {
        let floors = ((left as f64 * r.range(0.5, 0.66)) as usize).max(4).min(left);
        let cut = r.range(0.12, 0.28) * hx.min(hy);
        let rows = |k: usize| -> String { (0..floors).map(|i| if i + 1 == floors { 'k' } else if k % 2 == 1 { 'i' } else if i % 9 == 8 { 'x' } else { 'g' }).collect() };
        out.parts.push(Part { ring: chamfered(hx, hy, cx, cy, cut), z, storey: 3.3, sides: (0..8).map(rows).collect(), bay: 3.6, tone, top: "flat", rise: 0.0, over: 0.0 });
        z += floors as f64 * 3.3;
        left -= floors;
        (hx, hy) = (hx * r.range(0.66, 0.84), hy * r.range(0.66, 0.84));
    }
    out.gear = vec!["pipes", "signs", "aerial"];
    out
}

/// Letters of a slab with its streets in the air: a deck, then two floors of homes, again and again.
fn decks(n: usize) -> [String; 2] {
    let row = |f: &dyn Fn(usize) -> char| (0..n).map(f).collect::<String>();
    [row(&|f| if f == 0 { 'X' } else if f % 3 == 0 { 'k' } else if f % 3 == 2 { 'B' } else { 'w' }), row(&|f| if f == 0 { 'x' } else if f % 3 == 0 { 'w' } else { 'b' })]
}
fn ends(n: usize) -> String {
    (0..n).map(|f| if f % 3 == 1 { 'i' } else { 'x' }).collect()
}

/// Park Hill: a long slab that turns once, its lifts standing before it and joined to every third floor.
pub(super) fn deck_slab(f: &Frame, r: &mut Rng, cap: usize) -> Works {
    let mut out = Works::of("brutal");
    let [w, d] = f.size;
    let (storey, deep, n) = (2.9, 10.5, 3 * (r.int(2, 4) as usize).min((cap - 1) / 3).max(1) + 1);
    // The slab bends as far as its ground allows.
    let play = (d - deep - 9.5).clamp(0.0, 9.0);
    let (bend, turn) = (r.range(-0.22, 0.22) * w, if r.chance(0.5) { 1.0 } else { -1.0 });
    let y = |k: f64| 0.5 * d - deep - play * k;
    let line = if turn > 0.0 { [y(0.0), y(0.0), y(1.0)] } else { [y(1.0), y(0.0), y(0.0)] };
    let xs = [-0.5 * w, bend, 0.5 * w];
    let [front, back] = decks(n);
    for i in 0..2 {
        // Walls inside the turn are not seen: the two halves share them.
        let side = |outer: bool| if outer { ends(n) } else { "x".repeat(n) };
        out.parts.push(Part { ring: vec![[xs[i], line[i]], [xs[i + 1], line[i + 1]], [xs[i + 1], line[i + 1] + deep], [xs[i], line[i] + deep]], z: 0.0, storey, sides: vec![front.clone(), side(i == 1), back.clone(), side(i == 0)], bay: 3.9, tone: i as u32, top: "flat", rise: 0.0, over: 0.0 });
    }
    let top = n as f64 * storey;
    for i in 0..2 {
        let (x0, x1) = (xs[i], xs[i + 1]);
        if x1 - x0 < 22.0 { continue; }
        let t = r.range(0.35, 0.65);
        let (x, face) = (x0 + (x1 - x0) * t, line[i] + (line[i + 1] - line[i]) * t);
        let sy = face - 6.9;
        if sy - 2.8 < -0.5 * d { continue; }
        let angle = (line[i + 1] - line[i]).atan2(x1 - x0);
        out.shafts.push([x, sy, angle, top + 7.5]);
        for k in (3..n).step_by(3) { out.bridges.push([x, face, x, sy + 2.2, k as f64 * storey]); }
    }
    out
}

/// Trellick: a tall thin house and its shaft, the two never touching but for the bridges.
pub(super) fn shaft_tower(f: &Frame, r: &mut Rng, cap: usize) -> Works {
    let mut out = Works::of("brutal");
    let [w, d] = f.size;
    let (gap, shaft) = (4.0, 5.0);
    let (hx, hy, n) = ((0.5 * (w - gap - shaft)).min(12.0), (0.5 * d - 1.0).min(6.0), 3 * (r.int(4, 8) as usize).min(cap / 2).max(2) + 1);
    let x0 = -0.5 * (2.0 * hx + gap + shaft) + gap + shaft;
    let storey = 2.8;
    let odd = n.saturating_sub(7);
    let front: String = (0..n).map(|k| if k == 0 || k == odd { 'k' } else if k % 3 == 0 { 'w' } else { 'b' }).collect();
    out.parts.push(mass([x0, -hy, x0 + 2.0 * hx, hy], 0.0, storey, [front.clone(), rows("x", "ixx", n), front, "x".repeat(n)], 3.6, 0));
    out.shafts.push([x0 - gap - 2.3, 0.0, std::f64::consts::FRAC_PI_2, n as f64 * storey + 9.0]);
    for k in (3..n).step_by(3) { out.bridges.push([x0, 0.0, x0 - gap, 0.0, k as f64 * storey]); }
    out
}

/// The ministry: a dark base set back, floors that each stand out over the last, and the heaviest on top.
pub(super) fn ministry(f: &Frame, r: &mut Rng, wealth: f64, cap: usize) -> Works {
    let mut out = Works::of("brutal");
    let [w, d] = f.size;
    let (tiers, step, base) = ((r.int(3, 4) + u32::from(wealth > 0.7)).min(cap as u32 / 2).max(2), r.range(1.3, 1.8), 6.0);
    let reach = step * f64::from(tiers - 1);
    let (hx, hy) = (0.5 * w - reach, 0.5 * d - 0.8 * reach);
    out.parts.push(mass([-hx + 2.4, -hy + 2.4, hx - 2.4, hy - 2.4], 0.0, base, std::array::from_fn(|_| "g".into()), 3.0, 3).roof("none", 0.0, 0.0));
    let n = ((2.0 * hx / 6.5).round() as usize).max(2);
    for i in 0..=n {
        let x = -hx + 0.9 + (2.0 * hx - 1.8) * i as f64 / n as f64;
        for y in [-hy + 0.9, hy - 0.9] { out.posts.push([x, y, 0.0, base, 0.5]); }
    }
    let mut z = base;
    for k in 0..tiers {
        let last = k + 1 == tiers;
        let (ox, oy) = (step * f64::from(k), 0.8 * step * f64::from(k));
        let letters = if last { "ii" } else { "ww" };
        out.parts.push(mass([-hx - ox, -hy - oy, hx + ox, hy + oy], z, 3.4, std::array::from_fn(|_| letters.into()), if last { 2.1 } else { 3.2 }, k % 3).roof(if last { "flat" } else { "none" }, 0.0, 0.0));
        z += 6.8;
    }
    out
}

/// Zlín: one grid of concrete filled with brick and steel windows, for the works, the hostel, the shop and the tower.
pub(super) fn works(f: &Frame, r: &mut Rng, wealth: f64, cap: usize) -> Works {
    let mut out = Works::of("works");
    let [w, d] = f.size;
    let bay = 6.15;
    // The frame gives the length: whole bays only.
    let hx = 0.5 * bay * ((w - 0.5) / bay).floor().max(2.0);
    let tower = w < 40.0 && cap > 7 && r.chance(0.1 + 0.16 * wealth);
    let (hy, n) = if tower { ((0.5 * d - 0.5).min(10.0), (r.int(12, 16) as usize).min(2 * cap)) } else { ((0.5 * d - 0.5).min(r.range(6.0, 10.0)), (r.int(4, 6) as usize).min(cap + 1)) };
    let hx = if tower { hx.min(15.4) } else { hx };
    let side = |ground: &str| rows(ground, "f", n);
    out.parts.push(mass([-hx, -hy, hx, hy], 0.0, 3.65, [side(if r.chance(0.35) { "g" } else { "E" }), side("f"), side("f"), side("f")], bay, 0));
    if tower {
        // Lift and stairs climb outside, in a blind shaft of brick.
        out.parts.push(mass([-hx - 0.1, hy, -hx + 5.0, (hy + 4.0).min(0.5 * d)], 0.0, 3.65, std::array::from_fn(|_| rows("x", "x", n + 1)), 5.0, 1));
        out.gear = vec!["aerial"];
    } else if r.chance(0.25) && 0.5 * d - hy > 2.4 {
        out.stacks.push([hx - 2.5, 0.5 * d - 1.3, 1.15, 0.0, r.range(24.0, 34.0)]);
    }
    out
}

/// A street after the war: fronts burnt out, the floors that hold lived in behind boards; or a frame never finished, and squatted.
pub(super) fn broken_block(f: &Frame, r: &mut Rng, cap: usize) -> Works {
    let [w, d] = f.size;
    let deep = (d - 0.5).min(r.range(11.0, 15.0));
    let y = -0.5 * d;
    if w > 9.0 && r.chance(0.4) {
        let mut out = Works::of("squat");
        let n = (r.int(4, 8) as usize).min(cap);
        out.parts.push(mass([-0.5 * w, y, 0.5 * w, y + deep], 0.0, 3.3, [rows("p", "Q", n), rows("x", "Q", n), rows("x", "Q", n), rows("x", "Q", n)], 4.0, 2).roof("huts", 0.0, 0.0));
        out.gear = vec!["rubble", "pipes"];
        return out;
    }
    let mut out = Works::of("ruin");
    let n = r.int(3, 5) as usize;
    let party = if w < 10.0 { "x" } else { "R" };
    out.parts.push(mass([-0.5 * w, y, 0.5 * w, y + deep], 0.0, 3.3, [rows("m", "R", n), rows("x", party, n), rows("R", "R", n), rows("x", party, n)], 2.9, r.int(0, 2)).roof("broken", 0.0, 0.0));
    // Somebody lives in the yard.
    let free = 0.5 * d - (y + deep);
    if free > 4.0 {
        let (hw, x) = (1.9, r.range(-0.5, 0.5) * (w - 4.4).max(0.0));
        out.parts.push(mass([x - hw, y + deep + 0.4, x + hw, y + deep + 0.4 + (free - 0.8).min(3.4)], 0.0, 2.2, ["d".into(), "n".into(), "x".into(), "x".into()], 3.8, 3).roof("slant", 0.6, 0.35));
    }
    out.gear = vec!["rubble"];
    out
}

/// Blocks of timber whose floors draw back in gardens, boards against the sun, panels and cowls on the last roof.
pub(super) fn timber_terraces(f: &Frame, r: &mut Rng) -> Works {
    let mut out = Works::of("timber");
    let [w, d] = f.size;
    let (storey, steps) = (3.1, r.int(2, 3) as usize);
    let (mut y0, y1, mut z) = (-0.5 * d, 0.5 * d - 0.3, 0.0);
    for k in 0..steps {
        let n = if k == 0 { 2 } else { r.int(1, 2) as usize };
        let last = k + 1 == steps;
        let front = if k == 0 { rows("p", "s", n) } else { rows("t", "s", n) };
        let pull = if k > 0 && w > 16.0 { r.range(0.0, 2.5) } else { 0.0 };
        let (x0, x1) = if r.chance(0.5) { (-0.5 * w + pull, 0.5 * w) } else { (-0.5 * w, 0.5 * w - pull) };
        out.parts.push(mass([x0, y0, x1, y1], z, storey, [front, rows("x", "nx", n), rows("n", "b", n), rows("x", "nx", n)], 3.6, k as u32 % 2).roof(if last { "solar" } else { "garden" }, 0.0, 0.0));
        z += n as f64 * storey;
        y0 += r.range(2.4, 3.4);
        if y1 - y0 < 7.5 { break; }
    }
    out.gear = vec!["cowls"];
    out
}

/// Alterlaa: a mountain of terraces, green on its slopes, smooth over them, its foot one closed base.
pub(super) fn terrace_mountain(f: &Frame, r: &mut Rng, wealth: f64, cap: usize) -> Works {
    let mut out = Works::of("arcology");
    let [w, d] = f.size;
    let (storey, back) = (2.95, r.range(1.5, 1.9));
    out.parts.push(mass([-0.5 * w, -0.5 * d, 0.5 * w, 0.5 * d], 0.0, 4.4, ["g".into(), "x".into(), "g".into(), "x".into()], 4.2, 1).roof("garden", 0.0, 0.0));
    let (mut hy, mut z) = (0.5 * d - 1.2, 4.4);
    let (x0, x1) = (-0.5 * w + 0.6, 0.5 * w - 0.6);
    while hy > 6.4 {
        out.parts.push(mass([x0, -hy, x1, hy], z, storey, ["t".into(), "x".into(), "t".into(), "x".into()], 5.8, 0).roof("garden", 0.0, 0.0));
        z += storey;
        hy -= back;
    }
    let n = ((5.0 + 7.0 * wealth + r.range(0.0, 3.0)) as usize).min(cap);
    out.parts.push(mass([x0, -hy, x1, hy], z, storey, [rows("t", "bbg", n), rows("x", "xi", n), rows("t", "bbg", n), rows("x", "xi", n)], 5.8, 0));
    out
}

/// Habitat: boxes of one size heaped like a village on a hill, each with a garden on the roof of the one below.
pub(super) fn module_heap(f: &Frame, r: &mut Rng, cap: usize) -> Works {
    let mut out = Works::of("habitat");
    let [w, d] = f.size;
    let (a, b, h) = (5.4, 5.4, 3.0);
    let (nx, ny) = (((w / a) as usize).max(2), ((d / b) as usize).max(2));
    let (x0, y0) = (-0.5 * a * nx as f64, -0.5 * b * ny as f64);
    let peak = [r.range(0.25, 0.75) * nx as f64, r.range(0.5, 0.8) * ny as f64];
    let top = r.range(5.0, 8.0).min(cap as f64 + 1.0);
    let tall: Vec<Vec<usize>> = (0..ny).map(|j| (0..nx).map(|i| {
        let far = ((i as f64 + 0.5 - peak[0]) / nx as f64).abs() * 1.15 + ((j as f64 + 0.5 - peak[1]) / ny as f64).abs() * 1.1;
        (top * (1.0 - 0.95 * far) + r.range(-1.4, 1.0)).round().max(if j == 0 { 0.0 } else { 1.0 }) as usize
    }).collect()).collect();
    let at = |i: isize, j: isize| if i < 0 || j < 0 || i >= nx as isize || j >= ny as isize { 0 } else { tall[j as usize][i as usize] };
    for j in 0..ny {
        for i in 0..nx {
            let n = tall[j][i];
            if n == 0 { continue; }
            let (i, j) = (i as isize, j as isize);
            // A wall shows over the boxes next to it: glass to the open, blind beside a neighbour.
            let side = |next: usize, open: &str| -> String { (0..n).map(|k| if k < next { 'x' } else if k == next && next > 0 { 't' } else { open.chars().nth((k + i as usize + 2 * j as usize) % open.len()).unwrap_or('x') }).collect() };
            let (px, py) = (x0 + a * i as f64, y0 + b * j as f64);
            // Boxes slide a little on the ones below.
            let slip = r.range(-0.35, 0.35);
            out.parts.push(mass([px + slip, py, px + a + slip, py + b], 0.0, h, [side(at(i, j - 1), "gwx"), side(at(i + 1, j), "xxw"), side(at(i, j + 1), "wxg"), side(at(i - 1, j), "xwx")], 5.4, ((i + 2 * j) % 3) as u32).roof("garden", 0.0, 0.0));
        }
    }
    out
}
