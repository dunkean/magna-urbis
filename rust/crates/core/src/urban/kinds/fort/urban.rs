//! A city garrison occupies a cadastral block and takes its access from a city
//! street. The town circuit and existing through streets belong to the city.
use super::{
    Enclosure, Fort, Layout, Point, Street, Surface, at, dist, fortification, g, nearest, perp,
    unit,
};
use crate::rng::Rng;
use crate::urban::{Shape, kinds::precinct, programme, types::GarrisonSite};

pub(in crate::urban) const ROLE: &str = "fortified-garrison";
const PURPOSE: &str = "urban-garrison";
const CASTLES: [&str; 4] = [
    "defence.castle",
    "defence.keep",
    "defence.kasbah",
    "defence.fortress",
];

/// A quarter the user set to `fortified-garrison` gets its fort in any
/// settlement, or a `garrison_no_site` warning; `automatic` lets a town draw
/// one on a castle reservation when no quarter asks for it. `kept`: the forts of
/// the town planned without its drawn curtains (a drawn curtain plans the town
/// again): each stands where it stood, with its plan and so its key, on the
/// block that holds its entry; one the new blocks or the drawn curtain leave no
/// room for goes, with a warning. No other fort is drawn then.
pub(in crate::urban) fn finish(layout: &mut Layout, seed: &str, surface: Surface<'_>, automatic: bool, kept: &[GarrisonSite]) {
    if !kept.is_empty() {
        for site in kept {
            if !keep(layout, site, surface) {
                layout.warnings.push(crate::urban::warnings::garrison_not_kept(site.entry));
            }
        }
        return;
    }
    let Some(pr) = &layout.programme else { return };
    let population = pr.population;
    let Some(config) = &layout.config else { return };
    let requested: Vec<_> = config
        .overrides
        .quarters
        .iter()
        .filter(|(_, o)| o.role.as_deref() == Some(ROLE))
        .filter_map(|(key, _)| key.parse::<usize>().ok())
        .collect();
    let castles: Vec<_> = pr
        .reservations
        .iter()
        .enumerate()
        .filter_map(|(ri, reservation)| {
            let demand = pr.demands.iter().find(|d| d.id == reservation.demand_id)?;
            CASTLES
                .contains(&demand.role.as_str())
                .then_some((reservation.block, ri))
        })
        .collect();
    if !requested.is_empty() {
        for quarter in requested {
            let mut candidates: Vec<_> = layout
                .blocks
                .iter()
                .enumerate()
                .filter(|(i, b)| {
                    b.quarter == quarter
                        && b.kind == "block"
                        && !layout
                            .programme
                            .as_ref()
                            .is_some_and(|p| p.reservations.iter().any(|r| r.block == *i))
                })
                .map(|(i, b)| (i, g::area(&b.shape)))
                .collect();
            candidates.sort_by(|a, b| b.1.total_cmp(&a.1));
            let estates: Vec<_> = castles
                .iter()
                .copied()
                .filter(|&(i, _)| layout.blocks.get(i).is_some_and(|b| b.quarter == quarter))
                .collect();
            let placed = estates
                .into_iter()
                .map(|(b, r)| (b, Some(r)))
                .chain(candidates.into_iter().map(|(b, _)| (b, None)))
                .any(|(b, r)| place(layout, seed, population, b, r, surface));
            if !placed {
                layout
                    .warnings
                    .push(crate::urban::warnings::garrison_no_site(quarter));
            }
        }
    } else if automatic && Rng::new(seed).fork("urban-garrison").chance(0.30) {
        let automatic: Vec<_> = castles
            .into_iter()
            .filter(|&(_, i)| {
                pr.demands
                    .iter()
                    .find(|d| d.id == pr.reservations[i].demand_id)
                    .is_some_and(|d| {
                        !d.explicit
                            && !pr.context.counts.contains_key(&d.role)
                            && !d.provenance.iter().any(|tag| tag.starts_with("style:"))
                    })
            })
            .collect();
        for (block, reservation) in automatic {
            if place(layout, seed, population, block, Some(reservation), surface) {
                break;
            }
        }
    }
}

fn place(
    layout: &mut Layout,
    seed: &str,
    population: u32,
    block: usize,
    reservation: Option<usize>,
    surface: Surface<'_>,
) -> bool {
    let Some(estate) = layout.blocks.get(block) else {
        return false;
    };
    let quarter = estate.quarter;
    let pr = layout.programme.as_ref().expect("programme finished");
    let reserve = reservation.map(|i| &pr.reservations[i]);
    let role = reserve
        .and_then(|r| pr.demands.iter().find(|d| d.id == r.demand_id))
        .map_or("defence.fort", |d| d.role.as_str())
        .to_owned();
    let land = reserve.map_or(&estate.shape, |r| &r.shape);
    let available = g::area(land);
    if available < 1250.0 {
        return false;
    }
    let land = land.clone();
    let old_estate = |e: &Enclosure| {
        e.purpose == "urban-castle"
            && e.path.first().is_some_and(|&p| g::contains(&land, p))
            && e.path
                .windows(2)
                .all(|p| g::segment_within(&land, p[0], p[1]))
    };
    let config = layout.config.as_ref().expect("configured city");
    if layout
        .enclosures
        .iter()
        .any(|e| old_estate(e) && config.overrides.walls.contains_key(&e.edit_key))
    {
        return false;
    }
    let edit = config.overrides.quarters.get(&quarter.to_string());
    let culture = edit
        .and_then(|e| e.culture.as_ref())
        .filter(|s| !s.is_empty() && *s != "site")
        .map(String::as_str)
        .unwrap_or_else(|| programme::garrison_block_culture(layout, block))
        .to_owned();
    let salt = edit.and_then(|e| e.salt).unwrap_or_default();
    let seed = format!("{seed}/urban-garrison/{quarter}/{salt}");
    let desired = (population / 45)
        .clamp(36, 420)
        .min((available / 21.0) as u32);
    let mut population_options = vec![desired, (desired / 2).max(24), (desired / 4).max(24), 24];
    population_options.dedup();
    let frontages = frontages(&land, &layout.streets, reserve.map(|r| r.street));
    // Exhaust the plans with distinct courts before fitting a compact post.
    for compact in [false, true] {
        for &men in &population_options {
            for &(entry, angle, street, junction) in &frontages {
                let site = GarrisonSite {
                    entry,
                    angle,
                    population: men,
                    culture: culture.clone(),
                    seed: seed.clone(),
                    compact,
                };
                if build(layout, block, reservation, &role, &land, site, street, junction, surface) {
                    return true;
                }
            }
        }
    }
    false
}

/// The fort of `site` again (`finish`, `kept`): on the block that holds its
/// entry (on that block's castle reservation when it has one), its entrance from
/// the street its frontage met (`frontages`).
fn keep(layout: &mut Layout, site: &GarrisonSite, surface: Surface<'_>) -> bool {
    // The block may be reserved for the programme by now (`reserve:programme`): the fort takes it as it took its castle.
    let Some(block) = layout.blocks.iter().position(|b| g::contains(&b.shape, site.entry)) else {
        return false;
    };
    let Some(pr) = &layout.programme else { return false };
    let castle = |r: &programme::Reservation| pr.demands.iter().find(|d| d.id == r.demand_id).filter(|d| CASTLES.contains(&d.role.as_str()));
    let reservation = pr.reservations.iter().position(|r| r.block == block && castle(r).is_some());
    let role = reservation.and_then(|i| castle(&pr.reservations[i])).map_or("defence.fort", |d| d.role.as_str()).to_owned();
    let land = reservation.map_or(&layout.blocks[block].shape, |i| &pr.reservations[i].shape).clone();
    let inward = Point { x: -site.angle.sin(), y: site.angle.cos() };
    let Some(near) = [8.0, 15.0, 23.0, 32.0].into_iter().find_map(|setback| nearest(at(site.entry, inward, -setback), &layout.streets, 15.0)) else {
        return false;
    };
    build(layout, block, reservation, &role, &land, site.clone(), near.road, near.point, surface)
}

/// The fort of `site` on the block `block` (its castle `reservation`, else the
/// whole block, is `land`), its entrance from `junction` on street `street`: an
/// enclosure, its lanes, the block marked. False, and nothing changed, when it
/// does not fit.
#[allow(clippy::too_many_arguments)]
fn build(layout: &mut Layout, block: usize, reservation: Option<usize>, role: &str, land: &Shape, site: GarrisonSite, street: usize, junction: Point, surface: Surface<'_>) -> bool {
    let (seed, culture, men) = (site.seed.clone(), site.culture.clone(), site.population);
    let old_estate = |e: &Enclosure| {
        e.purpose == "urban-castle"
            && e.path.first().is_some_and(|&p| g::contains(land, p))
            && e.path
                .windows(2)
                .all(|p| g::segment_within(land, p[0], p[1]))
    };
    let Some(plan) = Fort::urban(&site, &surface) else {
        return false;
    };
    let mut path = plan.perimeter();
    if !fits(
        land,
        &Shape {
            outer: path.clone(),
            holes: vec![],
        },
        surface,
    ) {
        return false;
    }
    let Some(yard) = plan.pack(&culture, &seed, &surface) else {
        return false;
    };
    let mut lanes = plan.lanes();
    let Some(mut entrance) = lanes.next() else {
        return false;
    };
    let gate = entrance[0];
    let approach = unit(junction, gate);
    let run = dist(junction, gate);
    if (0..=8).any(|i| surface.wet(at(junction, approach, run * f64::from(i) / 8.0))) {
        return false;
    }
    entrance.insert(0, junction);
    path.push(path[0]);
    let mut wall = Enclosure {
        path,
        gates: vec![gate],
        kind: "wall".into(),
        purpose: PURPOSE.into(),
        urban_garrison: Some(site),
        ..Default::default()
    };
    let roads_at_start = layout.streets.len();
    let warnings_at_start = layout.warnings.len();
    layout
        .streets
        .extend(std::iter::once(entrance).chain(lanes).map(super::lane));
    fortification::defend_precinct(&mut wall, layout, men, surface, &Rng::new(&seed));
    if wall.reserve.iter().any(|work| !within(land, work)) {
        layout.streets.truncate(roads_at_start);
        layout.warnings.truncate(warnings_at_start);
        return false;
    }
    layout.enclosures.retain(|e| !old_estate(e));
    layout.enclosures.push(wall);
    precinct::mark(&mut layout.blocks[block], role);
    if let Some(i) = reservation {
        layout
            .programme
            .as_mut()
            .expect("programme finished")
            .reservations[i]
            .street = street;
    } else {
        programme::reserve_urban_garrison(layout, block, street, men, yard.area());
    }
    true
}

fn within(land: &Shape, piece: &Shape) -> bool {
    g::difference(piece, land).iter().map(g::area).sum::<f64>() < 0.1
}

fn fits(land: &Shape, piece: &Shape, surface: Surface<'_>) -> bool {
    within(land, piece)
        && g::dry_clip(&surface, piece)
            .iter()
            .map(g::area)
            .sum::<f64>()
            >= g::area(piece) - 0.1
}

/// Keep the entrance just inside a frontage. Shift the gate along long edges
/// to allow the wider parts of an asymmetric fort to use the available land.
fn frontages(
    land: &Shape,
    streets: &[Street],
    preferred: Option<usize>,
) -> Vec<(Point, f64, usize, Point)> {
    let mut sites = vec![];
    let ring = g::simplify(&land.outer, 1.3, |_| false);
    let centre = g::interior_point(land);
    for (&a, &b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
        let length = dist(a, b);
        if length < 9.0 {
            continue;
        }
        let mut u = unit(a, b);
        let mid = at(a, u, length * 0.5);
        if !g::contains(land, at(mid, perp(u), 0.5)) {
            u = unit(b, a);
        }
        let inward = perp(u);
        for fraction in [0.0, -0.22, 0.22] {
            let frontage = at(mid, u, length * fraction);
            let Some(near) = nearest(frontage, streets, 15.0) else {
                continue;
            };
            if matches!(streets[near.road].role.as_str(), "quay" | "boardwalk")
                || g::contains(land, near.point)
                || (near.tangent.x * u.x + near.tangent.y * u.y).abs() < 0.55
            {
                continue;
            }
            let priority = near.distance + fraction.abs() * 5.0 - length.min(100.0) * 0.08
                + if preferred == Some(near.road) {
                    -5.0
                } else {
                    0.0
                };
            // A shallow setback fits a postern. Reserve space for a tower
            // gatehouse or a bab where the culture calls for a deeper gate.
            let toward_centre = unit(near.point, centre);
            // Narrow, tapering blocks can open onto the street at an angle.
            // Turn toward the interior as well as trying the edge's normal.
            for direction in [inward, toward_centre] {
                for setback in [8.0, 15.0, 23.0, 32.0] {
                    let entry = at(frontage, direction, setback);
                    let core = at(entry, direction, 18.0);
                    if !g::contains(land, entry) || !g::segment_within(land, entry, core) {
                        continue;
                    }
                    let clearance = land
                        .outer
                        .iter()
                        .zip(land.outer.iter().cycle().skip(1))
                        .map(|(&s, &t)| g::distance(core, s, t).0)
                        .fold(f64::INFINITY, f64::min);
                    let angle = (-direction.x).atan2(direction.y);
                    sites.push((
                        priority + setback * 0.10 - clearance * 0.75,
                        (entry, angle, near.road, near.point),
                    ));
                }
            }
        }
    }
    sites.sort_by(|a, b| a.0.total_cmp(&b.0));
    sites.into_iter().take(28).map(|(_, site)| site).collect()
}

pub(in crate::urban) fn site(layout: &Layout, block: usize) -> Option<&GarrisonSite> {
    let block = layout.blocks.get(block)?;
    // Both the full site request and CAD trimming ask about many lots. Only a
    // precinct block can own the approach kept in a city garrison's recipe.
    precinct::role(&block.kind)?;
    layout
        .enclosures
        .iter()
        .filter_map(|e| e.urban_garrison.as_ref())
        .find(|site| g::contains(&block.shape, site.entry))
}

pub(in crate::urban) fn buildings(
    site: &GarrisonSite,
    lot: &Shape,
    surface: Surface<'_>,
) -> Vec<crate::settlements::activities::ActivityBuilding> {
    let Some(plan) = Fort::urban(site, &surface) else {
        return vec![];
    };
    let Some(yard) = plan.pack(&site.culture, &site.seed, &surface) else {
        return vec![];
    };
    let body = yard.buildings(&site.culture, &site.seed);
    if body.iter().all(|b| {
        within(
            lot,
            &Shape {
                outer: b.ring.clone(),
                holes: vec![],
            },
        )
    }) {
        body
    } else {
        vec![]
    }
}
