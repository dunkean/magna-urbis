//! One town building on a flat lot centred at (0, 0), street at +y.
use super::{Parcel, Point, activities, culture, geometry, massing, parcels, roles};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
pub struct Request {
    role: String,
    culture: String,
    width: f64,
    depth: f64,
    seed: String,
    wealth: f64,
    #[serde(default)]
    overrides: Value,
}

pub fn building(request: Request) -> Result<Value, String> {
    let Request { role, culture, width, depth, seed, wealth, overrides } = request;
    if !(4.0..=200.0).contains(&width) || !(4.0..=200.0).contains(&depth)
        || !(0.0..=1.0).contains(&wealth) || seed.len() > 4000
    {
        return Err("Invalid lot dimensions, wealth or seed.".into());
    }
    let pack = culture::architecture_pack(&culture).ok_or("Unknown building culture.")?;
    if crate::data::doc("services")["labels"].get(&role).is_none() {
        return Err("Unknown building type.".into());
    }
    let function = roles::role_function(&role).unwrap_or_else(|| match role.split('.').next() {
        Some("dwelling") if role == "dwelling.shop" => "mixed",
        Some("dwelling") => "domestic",
        Some("craft") => "workshop",
        Some("storage") => "warehouse",
        Some("open") => "common",
        _ => "collective",
    });
    if matches!(function, "common" | "market" | "open_space") {
        return Err("This type is an open space.".into());
    }
    let (w, d) = (width / 2.0, depth / 2.0);
    let front = [Point { x: -w, y: d }, Point { x: w, y: d }];
    let axis = Point { x: 1.0, y: 0.0 };
    let ctx = activities::LotContext { river: role == "craft.mill", open: true, shore: false };
    let activity = activities::pick(&role, &culture, ctx, &seed).unwrap_or("");
    let form = |name| parcels::standalone::parts(name, &culture, Point { x: 0.0, y: 0.0 },
        axis, Point { x: 0.0, y: -1.0 }, width, depth, wealth, &seed);
    let monument = if role == "defence.tower" {
        form("rural.watchtower").or_else(|| form(&role))
    } else {
        form(&role)
    };
    if role == "defence.tower" && monument.is_none() {
        return Err("A watchtower needs at least 8 m on each side.".into());
    }
    let landmark = monument.is_some() || roles::is_landmark(&role);
    let parts = if let Some(parts) = monument {
        parts
    } else {
        let parcel = Parcel {
            shape: geometry::rectangle(-w, -d, w, d), axis, front: Some(front), rank: 1,
            pressure: 0.0, envelope: None, id: "free".into(), parent_ids: vec![], provenance: vec![],
            family: "frontage".into(), reason: String::new(), contacts: vec![], block: 0,
            use_kind: "plot".into(), access: None,
        };
        let mut morph = ["village", "hamlet", "core"].into_iter().find_map(|recipe| {
            super::resolve(&culture, "culture", recipe, "village", 1.0, &json!({}), "parcels").ok()
        }).ok_or("No building tradition for this culture.")?;
        morph.value[super::forms::COMPLEX] = json!(true);
        let occupancy = parcels::Occupancy {
            morph: &morph, zone: "village", function, role: &role, landmark, party_walls: false,
            wealth, seed: &seed, pack, court_lot: false, court_kept: None, ward: None,
        };
        let mut parts = parcels::occupation_preview(&parcel, &occupancy).0;
        if role == "dwelling.farm" && !parts.is_empty()
            && !massing::pile_house(&culture, activities::culture_arch(&culture))
        {
            super::farmsteads::build(&mut parts, &parcel.shape, &culture, true, true, wealth, &seed, true);
        }
        parts
    };
    if parts.is_empty() || parts.len() > 64 {
        return Err("No standalone building fits this lot. Try another size or type.".into());
    }
    let mut pieces = massing::massing(&massing::Input {
        parts: &parts, arch: activities::culture_arch(&culture), culture: &culture, zone: "village",
        role: &role, function, landmark, wealth, pressure: 0.0, small_home: false, population: 0,
        fronts: &[front], low_rural: true, distance: 2.0, seed: &seed,
        archetype: if role == "defence.tower" { "" } else { activity },
        complex: true, user_core: false,
    });
    if overrides.get("floors").is_some_and(|v| !v.is_null() && !v.is_u64()) {
        return Err("Storeys must be a whole number.".into());
    }
    if overrides.as_object().is_some_and(|o| o.values().any(|v| !v.is_null())) {
        let shapes: Vec<_> = parts.iter().map(|(s, _)| s.clone()).collect();
        super::building_sites::edit_volume(&mut pieces, &shapes, &overrides)?;
    }
    let mut floors = 0;
    let mut height = 0.0_f64;
    let mut out = Vec::new();
    for ((shape, label), piece) in parts.into_iter().zip(pieces.as_array_mut().ok_or("Missing building volumes.")?) {
        for v in std::iter::once(&*piece).chain(piece["volumes"].as_array().into_iter().flatten()).filter(|v| v["minor"] != true) {
            floors = floors.max(v["floors"].as_u64().unwrap_or(0));
            height = height.max(v["eave_m"].as_f64().unwrap_or(0.0) + v["rise_m"].as_f64().unwrap_or(0.0));
        }
        out.push(json!({"label": label, "shape": shape, "massing": piece.take()}));
    }
    Ok(json!({ "parts": out, "function": function, "floors": floors, "height": height, "pack": pack }))
}

#[test]
fn free_plot_uses_the_town_forms_and_roofs() {
    let make = |role: &str, culture: &str, overrides: Value| {
        let b = building(Request {
            role: role.into(), culture: culture.into(), width: 12.0, depth: 18.0,
            seed: "preview".into(), wealth: 0.5, overrides,
        }).unwrap();
        assert!(b["height"].as_f64().unwrap() > 0.0);
        for part in b["parts"].as_array().unwrap() {
            let shape = serde_json::from_value(part["shape"].clone()).unwrap();
            assert!(geometry::simple(&shape) && geometry::area(&shape) > 0.0);
            let piece = &part["massing"];
            assert!(piece["roof"].is_string() && piece["eave_m"].as_f64().unwrap() > 0.0);
        }
        b
    };
    for culture in ["european-organic", "chinese"] {
        let tower = make("defence.tower", culture, Value::Null);
        let body = tower["parts"].as_array().unwrap().iter()
            .find(|p| p["label"] == "watch-tower").unwrap();
        assert!(body["massing"]["eave_m"].as_f64().unwrap() >= 8.0);
        assert!(body["massing"]["volumes"].as_array().unwrap().iter().any(|v| v["roof"] == "pyramid"));
        assert_ne!(tower["parts"], make("craft.mill", culture, Value::Null)["parts"]);
        let edited = make("dwelling", culture, json!({"floors": 3, "roof": "RF-FLAT", "infill": "stone", "cladding": "earth"}));
        assert_eq!(edited["floors"], 3);
        let piece = &edited["parts"][0]["massing"];
        for body in std::iter::once(piece).chain(piece["volumes"].as_array().into_iter().flatten()) {
            assert_eq!(body["wall"], "stone");
            assert_eq!(body["cover"], "earth");
        }
        assert_eq!(edited["parts"][0]["massing"]["roof"], "flat");
    }
    let eu = make("dwelling", "european-organic", Value::Null);
    let cn = make("dwelling", "chinese", Value::Null);
    assert_eq!(cn["pack"], "AS-CHI");
    assert_eq!(eu["pack"], "EUR-MED");
    assert_ne!(cn["parts"][0]["massing"], eu["parts"][0]["massing"]);
}
