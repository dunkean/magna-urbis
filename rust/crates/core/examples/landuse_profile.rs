//! Replays captured /landuse request bodies (u32 header length, header JSON, planes) from a folder, prints the wall time
//! and the `ms.*` stats of each, and writes each reply beside it as `<name>.<tag>.out` for before/after comparisons.
//!   cargo run --release -p magna-urbis-core --example landuse_profile -- <folder> <tag> [repeats]
//! With LANDUSE_OPTIONS set, its text is added to the request options (e.g. '"landuseDiversity":false'); LANDUSE_REPLACE
//! swaps header text (`a=>b;c=>d`).
use std::{fs, time::Instant};
fn ring_area(v: &serde_json::Value) -> f64 {
    let pts: Vec<(f64, f64)> = v.as_array().map(|a| a.iter().map(|q| if let Some(o) = q.as_object() { (o["x"].as_f64().unwrap(), o["y"].as_f64().unwrap()) } else { (q[0].as_f64().unwrap(), q[1].as_f64().unwrap()) }).collect()).unwrap_or_default();
    let n = pts.len();
    (0..n).map(|i| pts[i].0 * pts[(i + 1) % n].1 - pts[(i + 1) % n].0 * pts[i].1).sum::<f64>().abs() / 2.0
}
/// Per kind: count and net area (ha) of the reply's areas, and its non-timing stats.
fn summary(path: &str) -> (std::collections::BTreeMap<String, (usize, f64)>, serde_json::Value) {
    let reply = magna_urbis_core::landuse::wire::decode_reply(&fs::read(path).unwrap()).unwrap();
    let mut kinds = std::collections::BTreeMap::new();
    for a in reply["layer"]["areas"].as_array().into_iter().flatten() {
        let e = kinds.entry(a["kind"].as_str().unwrap_or("").to_string()).or_insert((0, 0.0));
        e.0 += 1;
        e.1 += (ring_area(&a["poly"]) - a["holes"].as_array().into_iter().flatten().map(ring_area).sum::<f64>()) / 1e4;
    }
    for key in ["farmsteads", "ways", "headlands", "reserve", "natural_ground", "naturalGround", "landscapeGround"] {
        if let Some(v) = reply["layer"][key].as_array() {
            kinds.insert(format!("#{key}"), (v.len(), 0.0));
        }
    }
    (kinds, reply["stats"].clone())
}
fn main() {
    let args: Vec<_> = std::env::args().collect();
    if args.get(1).is_some_and(|a| a == "compare") {
        let (a, sa) = summary(&args[2]);
        let (b, sb) = summary(&args[3]);
        for k in a.keys().chain(b.keys()).collect::<std::collections::BTreeSet<_>>() {
            let (x, y) = (a.get(k).copied().unwrap_or_default(), b.get(k).copied().unwrap_or_default());
            println!("{k:>18}: n {:>7} -> {:>7}   ha {:>12.1} -> {:>12.1} ({:+.3} %)", x.0, y.0, x.1, y.1, if x.1 > 0.0 { 100.0 * (y.1 - x.1) / x.1 } else { 0.0 });
        }
        for (k, v) in sa.as_object().into_iter().flatten() {
            if !k.starts_with("ms.") && sb[k] != *v {
                println!("stat {k}: {v} -> {}", sb[k]);
            }
        }
        return;
    }
    let folder = args.get(1).expect("folder");
    let tag = args.get(2).map(String::as_str).unwrap_or("run");
    let repeats: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(1);
    let mut files: Vec<_> = fs::read_dir(folder)
        .unwrap()
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|e| e == "bin"))
        .collect();
    files.sort();
    for path in files {
        let b = fs::read(&path).unwrap();
        let n = u32::from_le_bytes(b[..4].try_into().unwrap()) as usize;
        let header = std::str::from_utf8(&b[4..4 + n]).unwrap();
        // LANDUSE_OPTIONS='"landuseDiversity":false' adds members to the request options, the rest of the header unchanged.
        let header = match std::env::var("LANDUSE_OPTIONS") {
            Ok(extra) => header.replacen("\"options\":{", &format!("\"options\":{{{extra},"), 1),
            Err(_) => header.to_string(),
        };
        // LANDUSE_REPLACE='"culture":"european-organic"=>"culture":"khmer";"biome":"temperate"=>"biome":"tropical"' swaps
        // header text (culture, biome, climate) to replay a capture as another recipe.
        let header = std::env::var("LANDUSE_REPLACE").unwrap_or_default().split(';').filter_map(|r| r.split_once("=>")).fold(header, |h, (a, b)| h.replace(a, b));
        let header = header.as_str();
        let planes = &b[4 + n..];
        let op = serde_json::from_str::<serde_json::Value>(header).ok().and_then(|v| v["operation"].as_str().map(String::from)).unwrap_or_default();
        for r in 0..repeats {
            let start = Instant::now();
            let out = magna_urbis_core::landuse::wire::execute(header, planes).unwrap();
            let ms = start.elapsed().as_secs_f64() * 1000.0;
            let reply = magna_urbis_core::landuse::wire::decode_reply(&out).unwrap();
            let stats: Vec<String> = reply["stats"].as_object().map(|o| o.iter().filter(|(k, _)| k.starts_with("ms.")).map(|(k, v)| format!("{k}={v}")).collect()).unwrap_or_default();
            println!("{} op={op} run={r} total_ms={ms:.0} bytes={} {}", path.file_name().unwrap().to_string_lossy(), out.len(), stats.join(" "));
            if r == 0 {
                fs::write(path.with_extension(format!("{tag}.out")), &out).unwrap();
            }
        }
    }
}
