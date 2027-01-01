//! Bare plans of a rectangular street house or shop: what the workshop draws at once, without the search of `solve`.
//! The finished plan is verified here, whatever was chosen while dividing the site.
mod house;
mod walk;
pub use walk::check_edit;
#[cfg(test)]
mod tests;

use crate::geometry::{contains, dist, edges, overlap, signed_area, step, to_segment, within};
use crate::{Card, Plan, Point, Room, Storey, Use};

pub fn plan(card: &Card, seed: &str) -> Result<Plan, String> {
    let point_ok =
        |p: &Point| p.x.is_finite() && p.y.is_finite() && p.x.abs().max(p.y.abs()) <= 10_000.;
    if !point_ok(&card.entrance)
        || card.bodies.len() != 1
        || card.bodies.iter().any(|b| {
            b.outline.len() != 4
                || !b.outline.iter().all(point_ok)
                || edges(&b.outline).any(|(a, b)| !(1.0..=100.0).contains(&dist(a, b)))
        })
    {
        return Err("Not a street house".into());
    }
    if !matches!(
        card.role.as_str(),
        "dwelling" | "dwelling.house" | "commerce.shop"
    ) {
        return Err("Not a house nor a shop".into());
    }
    let p = house::generate(card, seed)?;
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
                if d.front {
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
    Ok(())
}
