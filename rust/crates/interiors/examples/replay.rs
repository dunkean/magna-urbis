//! cards.jsonl plans.jsonl: the plan of each card, as the page gets it (web/scripts/inside_outside.ts). `null` where it fails.
use magna_urbis_interiors::{Card, plan};
use std::time::Instant;

const HANDS: usize = 8;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    let text = std::fs::read_to_string(&args[1])?;
    let lines: Vec<&str> = text.lines().collect();
    let drawn = |line: &str| -> Result<String, String> {
        let card: Card = serde_json::from_str(line).map_err(|e| e.to_string())?;
        std::panic::catch_unwind(|| serde_json::to_string(&plan(&card, "0")).unwrap_or_default()).map_err(|_| "panic".into())
    };
    let mut out = vec![(String::new(), 0.0f64); lines.len()];
    std::thread::scope(|scope| {
        let hands: Vec<_> = (0..HANDS).map(|h| {
            let (lines, drawn) = (&lines, &drawn);
            scope.spawn(move || (h..lines.len()).step_by(HANDS).map(|i| {
                let from = Instant::now();
                let answer = drawn(lines[i]).unwrap_or_else(|e| { eprintln!("line {}: {e}", i + 1); "null".into() });
                (i, answer, from.elapsed().as_secs_f64() * 1000.0)
            }).collect::<Vec<_>>())
        }).collect();
        for (i, answer, ms) in hands.into_iter().filter_map(|h| h.join().ok()).flatten() { out[i] = (answer, ms); }
    });
    let (total, longest) = out.iter().enumerate().fold((0.0, (0, 0.0)), |(t, l), (i, o)| (t + o.1, if o.1 > l.1 { (i + 1, o.1) } else { l }));
    println!("{} plans, mean {:.1} ms, longest {:.1} (line {})", lines.len(), total / lines.len().max(1) as f64, longest.1, longest.0);
    std::fs::write(&args[2], out.into_iter().map(|o| o.0 + "\n").collect::<String>())?;
    Ok(())
}
