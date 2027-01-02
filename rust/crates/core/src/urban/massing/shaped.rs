//! A home of its own shape on the ground its lot gave (`forms::shapes`).
use super::*;
use super::super::forms::shapes;

/// A home, or the public building its people raises as a greater one.
/// None for the homes of any other tissue, and where the ground is not four corners: these keep a body of their kit.
pub(super) fn home(m: &Input, body: f64) -> Option<Value> {
    let public = !m.role.starts_with("dwelling");
    let own = if public { super::super::activities::town_typology(m.culture)? } else { m.arch["typology"].as_str()? };
    shapes::ground(own)?;
    let typology = if public { shapes::public(own, m.role)? } else { own };
    let [(shape, "building")] = m.parts else { return None };
    let &[a, b, c, d] = shape.outer.as_slice() else { return None };
    if !shape.holes.is_empty() { return None; }
    let ring = if ring_area(&shape.outer) < 0.0 { [d, c, b, a] } else { [a, b, c, d] };
    // Its side on the street: the one whose middle stands nearest to it, else its longest.
    let side = |i: usize| (ring[i], ring[(i + 1) % 4]);
    let long = |i: usize| { let (p, q) = side(i); (q.x - p.x).hypot(q.y - p.y) };
    let away = |i: usize| {
        let (p, q) = side(i);
        let mid = Point { x: (p.x + q.x) / 2.0, y: (p.y + q.y) / 2.0 };
        m.fronts.iter().map(|&[a, b]| super::super::geometry::distance(mid, a, b).0).fold(f64::INFINITY, f64::min)
    };
    let street = (0..4).min_by(|&i, &j| if m.fronts.is_empty() { long(j).total_cmp(&long(i)) } else { away(i).total_cmp(&away(j)) })?;
    let ground = std::array::from_fn(|i| ring[(street + i) % 4]);
    let storeys = super::super::forms::kit::storey_cap(m.culture, m.population, m.user_core).unwrap_or(u32::MAX);
    // The house of all is the best that is built there.
    let wealth = if public { m.wealth.max(0.85) } else { m.wealth };
    let mut home = shapes::draw(typology, &shapes::Site { ground, seed: m.seed, wealth, body, storeys })?;
    if public { home.plan["public"] = json!([round2(0.5 * long(street)), round2(0.5 * long((street + 1) % 4))]); }
    let tone = round2(Rng::new(m.seed).fork("massing-tone").float());
    let volumes: Vec<Value> = home.masses.iter().enumerate().map(|(i, mass)| {
        let ridges = mass.spine.windows(2).map(|w| seg(w[0], w[1])).collect::<Vec<_>>();
        let mut v = json!({"ring": ring_json(&mass.outline), "floors": (mass.eave / (2.9 * body)).round().max(1.0) as u32, "eave_m": round2(mass.eave), "rise_m": round2(mass.rise), "roof": mass.roof, "ridges": ridges,
            "cover": mass.cover, "wall": home.wall, "tone": tone, "openings": "none"});
        // The first carries the plan; the solid of the others is part of it.
        if i == 0 { v["plan"] = home.plan.clone(); } else { v["of_plan"] = json!(true); }
        v
    }).collect();
    let mut entry = volumes[0].clone();
    entry.as_object_mut()?.retain(|key, _| !matches!(key.as_str(), "ring" | "plan" | "openings"));
    // A tower over a wide foot counts the storeys of the tower.
    entry["floors"] = json!(volumes.iter().filter_map(|v| v["floors"].as_u64()).max());
    if public { entry["own"] = json!(true); }
    entry["volumes"] = json!(volumes);
    Some(json!([entry]))
}
