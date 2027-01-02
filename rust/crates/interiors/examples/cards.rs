//! cards.jsonl [out.json] [plain]: the plans of documented town houses, and what is wrong with them: faults, empty rooms, openings of the facade with no room behind. `plain` times the same houses without their facade.
use magna_urbis_interiors::{Card, attic, plan};
use std::{collections::BTreeMap, time::Instant};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    let plain = args.get(3).is_some_and(|a| a == "plain");
    let (mut times, mut plans) = (vec![], vec![]);
    let mut wrong: BTreeMap<String, usize> = BTreeMap::new();
    for line in std::fs::read_to_string(&args[1])?.lines() {
        let card: Card = serde_json::from_str(line)?;
        let own = if plain { Card { front: None, ..card.clone() } } else { card.clone() };
        let start = Instant::now();
        let p = plan(&own, "0");
        times.push(start.elapsed().as_secs_f64() * 1000.0);
        if plain { continue; }
        let front = card.front.as_ref().ok_or("no front")?;
        let mut say = |what: String| *wrong.entry(what).or_default() += 1;
        if p.fallback > 1 { say(format!("fallback {}", p.fallback)); }
        for f in &p.faults { say(format!("{f:?}").split(' ').next().unwrap_or("").to_owned()); }
        if p.storeys.iter().any(|s| s.rooms.is_empty()) { say("empty storey".into()); }
        let floors = card.bodies.iter().map(|b| b.floors as usize).max().unwrap_or(1);
        let (blind, dark) = attic::unlit(&p, front.attic.as_ref(), front.edge);
        for _ in 0..blind { say("roof light without a room".into()); }
        for _ in 0..dark { say("attic room without a light".into()); }
        if front.attic.is_some() != (p.attic > 0) { say("attic lost".into()); }
        if p.attic > 0 { say(format!("({} under the roof)", p.attic)); }
        if p.storeys.len() < floors + p.attic { say("missing storey".into()); }
        let [a, b] = front.edge;
        let (l, mid) = ((a.x - b.x).hypot(a.y - b.y), ((a.x + b.x) / 2.0, (a.y + b.y) / 2.0));
        for o in &front.openings {
            let (x, y) = (mid.0 + (b.x - a.x) / l * o.x, mid.1 + (b.y - a.y) / l * o.x);
            let inset = front.insets.get(o.floor).copied().unwrap_or(0.0);
            let near = |p: &magna_urbis_interiors::Point, w: f64| {
                let (dx, dy) = (p.x - x, p.y - y);
                ((dx * (b.y - a.y) / l - dy * (b.x - a.x) / l).abs() - inset).abs() < 0.1 && (dx * (b.x - a.x) / l + dy * (b.y - a.y) / l).abs() < (o.width + w) / 2.0
            };
            let Some(s) = p.storeys.get(o.floor) else { continue };
            if !s.doors.iter().any(|d| near(&d.at, d.width)) && !s.windows.iter().any(|w| near(&w.at, w.width)) { say(format!("{:?} without a room", o.kind)); }
        }
        let hearths = p.storeys[0].hearths.len();
        if hearths < front.stacks.len() { say("stack without a hearth".into()); }
        plans.push(p);
    }
    times.sort_by(f64::total_cmp);
    let n = times.len().max(1);
    println!("{} houses, mean {:.1} ms, median {:.1}, longest {:.1}; {wrong:?}", times.len(), times.iter().sum::<f64>() / n as f64, times[n / 2], times[n - 1]);
    if let Some(out) = args.get(2).filter(|_| !plain) { std::fs::write(out, serde_json::to_string(&plans)?)?; }
    Ok(())
}
