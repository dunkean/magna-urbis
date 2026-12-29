use super::*;
use serde_json::Value;

fn sample(id: &str) -> Card {
    let v: Value = serde_json::from_str(include_str!("cases.json")).unwrap();
    serde_json::from_value(v[id]["card"].clone()).unwrap()
}

#[test]
fn the_six_workshop_cases_are_repeatable_and_unfurnished() {
    for id in ["small", "home", "family", "storey", "shop", "khan"] {
        let c = sample(id);
        let mut variants = std::collections::BTreeSet::new();
        for n in 0..96 {
            let seed = n.to_string();
            let p = plan(&c, &seed).unwrap_or_else(|e| panic!("{id}/{seed} {e}"));
            assert!(p.storeys.iter().all(|s| s.furniture.is_empty()));
            let json = serde_json::to_string(&p).unwrap();
            assert_eq!(
                json,
                serde_json::to_string(&plan(&c, &seed).unwrap()).unwrap()
            );
            variants.insert(json);
        }
        assert!(variants.len() > 1, "{id} has a single layout");
    }
}
#[test]
fn reject_tampered_plans() {
    let c = sample("khan");
    let good = plan(&c, "2").unwrap();
    let mut broken = good.clone();
    broken.storeys[0].doors[0].width = 0.1;
    assert!(validate(&c, &broken).unwrap_err().starts_with("G2"));
    let mut broken = good.clone();
    broken.storeys[2].stairs.clear();
    assert!(validate(&c, &broken).is_err());
    let mut broken = good.clone();
    let s = &mut broken.storeys[0];
    let kitchen = s.rooms.iter().position(|r| r.kind == Use::Kitchen).unwrap();
    s.doors
        .retain(|d| d.rooms.0 != kitchen && d.rooms.1 != Some(kitchen));
    assert!(validate(&c, &broken).unwrap_err().starts_with("R1"));
    let mut broken = good.clone();
    for r in broken.storeys.iter_mut().flat_map(|s| s.rooms.iter_mut()) {
        if r.kind == Use::Privy {
            r.kind = Use::Store;
        }
    }
    assert!(validate(&c, &broken).unwrap_err().starts_with("P1"));
    let mut broken = good.clone();
    for r in &mut broken.storeys[0].rooms {
        if r.kind == Use::Stable {
            r.area = 24.1;
        }
    }
    assert!(validate(&c, &broken).unwrap_err().starts_with("P2"));
}
