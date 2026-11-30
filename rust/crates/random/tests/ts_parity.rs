use magna_urbis_random::Rng;
use serde::Deserialize;

#[derive(Deserialize)]
struct Vector {
    seed: String,
    label: Option<String>,
    values: Vec<u32>,
}

#[test]
fn reference_typescript_streams_and_forks() {
    let vectors: Vec<Vector> =
        serde_json::from_str(include_str!("../../../fixtures/houses/rng-ts-vectors.json")).unwrap();
    for vector in vectors {
        let root = Rng::new(&vector.seed);
        let mut rng = vector
            .label
            .map_or(root, |label| Rng::new(&vector.seed).fork(&label));
        for expected in vector.values {
            assert_eq!(rng.next_u32(), expected);
        }
    }
}

#[test]
fn nested_forks_match_the_full_name_after_parent_draws() {
    for seed in ["", "magna-urbis", "magna-urbis:港", "🌿\u{1}river"] {
        let mut root = Rng::new(seed);
        root.next_u32();
        let mut child = root.fork("îlot🌿");
        child.next_u32();
        let mut fork = child.fork("a\u{1}b");
        let mut named = Rng::new(&format!("{seed}\u{1}îlot🌿\u{1}a\u{1}b"));
        for _ in 0..16 {
            assert_eq!(fork.next_u32(), named.next_u32());
        }
    }
}
