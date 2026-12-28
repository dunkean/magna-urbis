//! cards.jsonl [seed]: the plans of the buildings of a town, one card a line: how long they take, how many fall back, and the rooms with nothing in them.
use magna_urbis_interiors::{Card, plan};
use std::{collections::BTreeMap, time::Instant};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    let seed = args.get(2).map_or("0", String::as_str);
    let (mut count, mut total, mut longest, mut rooms, mut empty) = (0, 0.0, 0.0_f64, 0, 0);
    let (mut levels, mut bare): (BTreeMap<u8, (usize, f64)>, BTreeMap<String, usize>) = Default::default();
    for line in std::fs::read_to_string(&args[1])?.lines() {
        let card: Card = serde_json::from_str(line)?;
        let start = Instant::now();
        let plan = plan(&card, seed);
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        (count, total, longest) = (count + 1, total + ms, longest.max(ms));
        let level = levels.entry(plan.fallback).or_default();
        *level = (level.0 + 1, level.1 + ms);
        let ground = &plan.storeys[0];
        for room in ground.rooms.iter().filter(|r| r.area > 4.0 && r.zone.is_none()) {
            rooms += 1;
            let (x, y) = room.outline.iter().fold([f64::MAX, f64::MIN, f64::MAX, f64::MIN], |b, p| [b[0].min(p.x), b[1].max(p.x), b[2].min(p.y), b[3].max(p.y)]).chunks(2).map(|c| (c[0], c[1])).fold(((0.0, 0.0), (0.0, 0.0)), |a, b| (a.1, b));
            let filled = ground.furniture.iter().any(|f| {
                let n = f.outline.len() as f64;
                let (cx, cy) = (f.outline.iter().map(|p| p.x).sum::<f64>() / n, f.outline.iter().map(|p| p.y).sum::<f64>() / n);
                cx > x.0 && cx < x.1 && cy > y.0 && cy < y.1
            });
            if !filled {
                empty += 1;
                *bare.entry(format!("{} {:?}{} level {}", plan.recipe, room.kind, if room.area > 60.0 { " large" } else { "" }, plan.fallback)).or_default() += 1;
            }
        }
    }
    println!("{count} buildings, {:.1} ms each, {longest:.0} ms at most; {rooms} rooms, {empty} empty", total / count as f64);
    for (level, (n, ms)) in levels {
        println!("  level {level}: {n} buildings, {:.1} ms each", ms / n as f64);
    }
    let mut bare: Vec<_> = bare.into_iter().collect();
    bare.sort_by_key(|b| std::cmp::Reverse(b.1));
    println!("  empty: {}", bare.iter().take(8).map(|(k, n)| format!("{k} {n}")).collect::<Vec<_>>().join(", "));
    Ok(())
}
