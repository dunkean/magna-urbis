//! cards.json plans.json [seeds]: plans of every card, five draws each by default, with the time each took.
use magna_urbis_interiors::{Card, plan};
use std::time::Instant;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    let cards: Vec<Card> = serde_json::from_slice(&std::fs::read(&args[1])?)?;
    let seeds: u32 = args.get(3).map_or(5, |s| s.parse().unwrap());
    let mut out = vec![];
    for card in &cards {
        for seed in 0..seeds {
            let start = Instant::now();
            let plan = plan(card, &seed.to_string());
            let ms = start.elapsed().as_secs_f64() * 1000.0;
            let faults: Vec<String> = plan.faults.iter().map(|f| format!("{f:?}")).collect();
            println!("{:<28} {seed} level {} score {:>6.1} {ms:>5.0} ms {:?} {}", card.id, plan.fallback, plan.score, plan.skew, faults.join(" "));
            out.push(serde_json::json!({ "id": card.id, "seed": seed, "ms": ms, "plan": plan }));
        }
    }
    std::fs::write(&args[2], serde_json::to_vec(&out)?)?;
    Ok(())
}
