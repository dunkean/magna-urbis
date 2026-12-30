//! Opt-in bare plans. Keep the existing planner and its fallback policy untouched.
//! These builders only admit rectangular bodies. Verify the realised plan here,
//! independently of the choices made while dividing the site.
mod house;
mod khan;
mod walk;
pub use walk::check_edit;
#[cfg(test)]
mod tests;

use crate::geometry::{contains, dist, edges, overlap, signed_area, step, to_segment, within};
use crate::{Card, Plan, Point, Room, Storey, Use};

pub fn plan(card: &Card, seed: &str) -> Result<Plan, String> {
    reroll(card, seed, seed, Vec::new())
}

/// Extend a supported shaft without drawing another street entrance.
pub fn extension(
    card: &Card,
    seed: &str,
    core_seed: &str,
    floor: i32,
    top: bool,
) -> Result<Storey, String> {
    if card.role == "commerce.caravanserai" {
        return khan::extension(card, seed, core_seed, floor, top);
    }
    let extra = format!("{seed}/extra/{floor}");
    let mut plan = house::generate_with_core(card, &extra, core_seed)?;
    if plan.storeys.len() != 2 {
        return Err("Étage non pris en charge".into());
    }
    let mut s = plan.storeys.pop().unwrap();
    for r in &mut s.rooms {
        if matches!(r.kind, Use::Hall | Use::Landing | Use::Passage) {
            r.kind = Use::Landing;
        } else if floor < 0 {
            r.kind = Use::Store;
        } else if r.kind == Use::Kitchen {
            r.kind = Use::Chamber;
        }
    }
    if floor < 0 {
        s.windows.clear();
    }
    Ok(s)
}

/// Retain the vertical circulation of the original draw while a floor is
/// locked. Check the actual combined building, including the edited floors.
pub fn reroll(
    card: &Card,
    seed: &str,
    core_seed: &str,
    fixed: Vec<Option<Storey>>,
) -> Result<Plan, String> {
    let point_ok =
        |p: &Point| p.x.is_finite() && p.y.is_finite() && p.x.abs().max(p.y.abs()) <= 10_000.;
    if !point_ok(&card.entrance)
        || card.bodies.is_empty()
        || card.bodies.len() > 5
        || card.bodies.iter().any(|b| {
            !(1..=3).contains(&b.floors)
                || b.outline.len() != 4
                || !b.outline.iter().all(point_ok)
                || edges(&b.outline).any(|(a, b)| !(1.0..=100.0).contains(&dist(a, b)))
        })
    {
        return Err("Emprise hors du domaine du prototype".into());
    }
    let mut p = match card.role.as_str() {
        "commerce.caravanserai" if !fixed.is_empty() => {
            khan::generate_with_core(card, seed, core_seed)?
        }
        "dwelling" | "dwelling.house" | "commerce.shop" if !fixed.is_empty() => {
            house::generate_with_core(card, seed, core_seed)?
        }
        "commerce.caravanserai" => khan::generate(card, seed)?,
        "dwelling" | "dwelling.house" | "commerce.shop" => house::generate(card, seed)?,
        _ => return Err("Fonction non prise en charge par le prototype".into()),
    };
    if !fixed.is_empty() && fixed.len() != p.storeys.len() {
        return Err("Nombre de niveaux différent du plan protégé".into());
    }
    for (floor, locked) in p.storeys.iter_mut().zip(fixed) {
        let Some(mut s) = locked else { continue };
        if s.rooms
            .iter()
            .any(|r| r.outline.len() < 3 || !r.outline.iter().all(point_ok))
            || s.stairs
                .iter()
                .any(|t| t.outline.len() < 3 || !t.outline.iter().all(point_ok))
        {
            return Err("G1 · Contour protégé invalide".into());
        }
        // The shared walk checker compares flight polygons exactly. Reading
        // JSON can move a coordinate by one ulp. Canonicalise that noise in
        // the validation copy only, without accepting a moved stair.
        for stair in &mut s.stairs {
            if let Some(native) = floor.stairs.iter().find(|f| {
                dist(stair.foot, f.foot) < 1e-8
                    && dist(stair.head, f.head) < 1e-8
                    && stair.outline.len() == f.outline.len()
                    && stair
                        .outline
                        .iter()
                        .zip(&f.outline)
                        .all(|(&a, &b)| dist(a, b) < 1e-8)
            }) {
                *stair = native.clone();
            }
        }
        *floor = s;
    }
    validate(card, &p)?;
    if let Some(fault) = crate::check::walk(&p).first() {
        return Err(format!("R2 · Chemin impraticable ({fault:?})"));
    }
    Ok(p)
}

fn transit(kind: Use) -> bool {
    matches!(
        kind,
        Use::Passage
            | Use::Porch
            | Use::Gallery
            | Use::Landing
            | Use::Gateway
            | Use::Hall
            | Use::Shop
    )
}

fn supported(room: &Room, at: Point, along: Point, width: f64) -> bool {
    width.is_finite()
        && width > 0.
        && (along.x.hypot(along.y) - 1.).abs() < 1e-5
        && edges(&room.outline).any(|(a, b)| {
            [-0.5, 0.5]
                .iter()
                .all(|t| to_segment(step(at, along, t * width), a, b) < 0.002)
        })
}

fn locate(s: &Storey, p: Point) -> Result<usize, String> {
    s.rooms
        .iter()
        .position(|r| contains(&r.outline, p))
        .ok_or_else(|| "R2 · Palier hors du bâtiment".to_string())
}

fn validate(card: &Card, p: &Plan) -> Result<(), String> {
    let khan = card.role == "commerce.caravanserai";
    let levels = card
        .bodies
        .iter()
        .map(|b| b.floors as usize)
        .max()
        .unwrap_or(0);
    if p.storeys.len() != levels || levels == 0 {
        return Err("G1 · Nombre de niveaux incorrect".into());
    }
    let mut offsets = vec![];
    let mut uses = vec![];
    for s in &p.storeys {
        offsets.push(uses.len());
        uses.extend(s.rooms.iter().map(|r| r.kind));
    }
    let mut graph = vec![vec![]; uses.len()];
    let mut roots = vec![];
    let mut front = 0;
    for (level, s) in p.storeys.iter().enumerate() {
        let base = offsets[level];
        let mut area = vec![0.; card.bodies.len()];
        for (i, r) in s.rooms.iter().enumerate() {
            let body = card.bodies.get(r.body).ok_or("G1 · Corps inconnu")?;
            let gross = signed_area(&r.outline).abs();
            if level >= body.floors as usize
                || !within(&body.outline, &r.outline)
                || !r.area.is_finite()
                || r.area <= 0.
                || r.area > gross + 0.001
                || s.rooms[..i]
                    .iter()
                    .any(|other| overlap(&r.outline, &other.outline, 0.001))
            {
                return Err(format!(
                    "G1 · Géométrie invalide au niveau {level}, pièce {i}"
                ));
            }
            area[r.body] += gross;
        }
        for (i, b) in card.bodies.iter().enumerate() {
            if level < (b.floors as usize)
                && (area[i] - signed_area(&b.outline).abs()).abs() > 0.002
            {
                return Err(format!("G1 · Sol incomplet au niveau {level}, corps {i}"));
            }
        }
        for w in &s.windows {
            if !s
                .rooms
                .get(w.room)
                .is_some_and(|r| supported(r, w.at, w.along, w.width))
            {
                return Err(format!("G2 · Fenêtre hors mur au niveau {level}"));
            }
        }
        for d in &s.doors {
            let (a, b) = d.rooms;
            let on = |i: usize| {
                s.rooms
                    .get(i)
                    .is_some_and(|r| supported(r, d.at, d.along, d.width))
            };
            if d.width < 0.7 || !on(a) || b.is_some_and(|i| i == a || !on(i)) {
                return Err(format!(
                    "G2 · Porte hors mur ou trop étroite au niveau {level} ({a}, {b:?})"
                ));
            }
            if d.front {
                front += 1;
                if level > 0 || b.is_some() || !transit(uses[base + a]) {
                    return Err("R1 · Entrée principale incompatible".into());
                }
            }
            if let Some(b) = b {
                graph[base + a].push(base + b);
                graph[base + b].push(base + a);
            } else if level == 0 {
                // In the supported khan envelope, the ground-level entrances
                // all face the one open court, reached through the front gap.
                if khan || d.front {
                    roots.push(base + a)
                }
            } else {
                return Err("R2 · Porte dans le vide".into());
            }
        }
        for t in &s.stairs {
            let paired = |other: &Storey| {
                other.stairs.iter().any(|u| {
                    dist(t.foot, u.foot) < 0.001
                        && dist(t.head, u.head) < 0.001
                        && u.outline == t.outline
                })
            };
            if level > 0 && paired(&p.storeys[level - 1]) {
                let a = offsets[level - 1] + locate(&p.storeys[level - 1], t.foot)?;
                let b = base + locate(s, t.head)?;
                if !transit(uses[a]) || !transit(uses[b]) {
                    return Err("R2 · Escalier dans une pièce privée".into());
                }
                graph[a].push(b);
                graph[b].push(a);
            } else if !p.storeys.get(level + 1).is_some_and(paired) {
                return Err("R2 · Volée sans correspondance".into());
            }
        }
    }
    if front != 1 {
        return Err("R1 · Entrée principale manquante ou multiple".into());
    }
    let mut reached = vec![false; uses.len()];
    while let Some(i) = roots.pop() {
        if reached[i] {
            continue;
        }
        reached[i] = true;
        for &j in &graph[i] {
            if transit(uses[i])
                || matches!(
                    (uses[i], uses[j]),
                    (Use::Kitchen, Use::Store | Use::Buttery)
                        | (Use::Stable, Use::Tack | Use::Store)
                )
            {
                roots.push(j)
            }
        }
    }
    if let Some(i) = reached.iter().position(|v| !*v) {
        return Err(format!(
            "R1 · Accès indirect interdit vers {:?} ({i})",
            uses[i]
        ));
    }
    if !uses.contains(&Use::Privy)
        || !uses
            .iter()
            .any(|u| matches!(u, Use::Chamber | Use::Host | Use::Dormitory))
    {
        return Err("P1 · Couchage ou latrines manquants".into());
    }
    let ground = &p.storeys[0].rooms;
    let fits = |kind, min| ground.iter().any(|r| r.kind == kind && r.area >= min);
    if khan && !(fits(Use::Kitchen, 0.) && khan::fits_stalls(ground) && fits(Use::Hall, 24.)) {
        return Err(
            "P2 · Cuisine absente ou capacité de la salle ou de l’écurie insuffisante".into(),
        );
    }
    Ok(())
}
