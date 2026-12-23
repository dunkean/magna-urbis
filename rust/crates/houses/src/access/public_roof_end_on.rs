//! End-on routes: the terrace closes the short side of the last landing, so
//! the ladders run away from the wall instead of along it.
//!
//! A storey entirely covered by the next one keeps an eaves ledge all around
//! (see `roofs::body_sources`). The four posts of a landing must stand beyond
//! that ledge. Along the wall, the landing may only span `TRANSVERSE_MAX` from
//! its posts; along the ladders it may span `LONGITUDINAL_MAX`, which clears a
//! deeper ledge with the same declared bearing limits.
use super::*;

const MARKER: &str = ":end-on";
/// The outer post row stands 0.1 m inside the edge of the landing.
const REACH_MAX: f64 = bridge::LONGITUDINAL_MAX - 0.1;
/// Lateral inset and width of the passage on the short side of the landing.
const INSET: f64 = 0.025;
const CLEAR: f64 = 0.85;
/// The passage bears this much on the terrace and on the landing.
const BEARING: f64 = 0.2;

pub(super) fn is(id: &str) -> bool {
    id.contains(":end-on:")
}

/// The third landing of a route stands above the first one: its posts leave
/// the first landing free, exactly as in the outboard frame.
pub(super) fn mode(slab: &Feature) -> outboard::BearingMode {
    if slab.id.ends_with(":end-on:landing:3") {
        outboard::BearingMode::Outboard
    } else {
        outboard::BearingMode::Legacy
    }
}

/// Frame abscissa of a point at `reach` metres beyond the short side of the
/// last landing, towards the terrace. Negative values are on the landing.
fn abscissa(flights: usize, reach: f64) -> f64 {
    if flights % 2 == 1 {
        RUN + PAD + reach
    } else {
        -reach
    }
}

fn band(frame: Frame, flights: usize, from: f64, to: f64, y: f64, depth: f64) -> Surface {
    let (a, b) = (abscissa(flights, from), abscissa(flights, to));
    frame.rect(a.min(b), y, (b - a).abs(), depth)
}

fn floor(frame: Frame, flights: usize) -> Surface {
    let reach = frame.distance;
    // Keep the lane of the arriving ladder open, as `bridge::floor` does.
    let (near, far) = if flights % 2 == 1 {
        ([(-0.8, 0.0), (-0.8, 0.9)], [(-0.9, 0.9), (-0.9, DEPTH)])
    } else {
        ([(-0.9, 0.0), (-0.9, 1.0)], [(-0.8, 1.0), (-0.8, DEPTH)])
    };
    let mut ring = vec![(reach, INSET), (0.0, INSET), (0.0, 0.0)];
    if flights == 3 {
        ring.extend([
            (-0.03, 0.0),
            (-0.03, -outboard::SHIFT),
            (-0.31, -outboard::SHIFT),
            (-0.31, 0.0),
        ]);
    }
    ring.extend(near);
    ring.extend(far);
    if flights == 3 {
        ring.extend([
            (-0.31, DEPTH),
            (-0.31, DEPTH + outboard::SHIFT),
            (-0.03, DEPTH + outboard::SHIFT),
            (-0.03, DEPTH),
        ]);
    }
    ring.extend([(0.0, DEPTH), (0.0, INSET + CLEAR), (reach, INSET + CLEAR)]);
    let mut outer: Vec<_> = ring
        .into_iter()
        .map(|(r, y)| frame.at(abscissa(flights, r), y))
        .collect();
    if signed_area(&outer) < 0.0 {
        outer.reverse();
    }
    vec![Polygon {
        outer,
        holes: vec![],
    }]
}

fn passage(frame: Frame, flights: usize) -> ([Point; 2], Surface) {
    let x = abscissa(flights, 0.0);
    (
        [frame.at(x, INSET), frame.at(x, INSET + CLEAR)],
        band(
            frame,
            flights,
            -BEARING,
            frame.distance + BEARING,
            INSET,
            CLEAR,
        ),
    )
}

fn vertices(unit: &HouseUnit, face: &RoofFace) -> Result<Vec<Vertex3>, String> {
    face.vertices
        .iter()
        .map(|&i| {
            unit.roofs
                .vertices
                .get(i as usize)
                .cloned()
                .ok_or_else(|| "Route d'about : indice de toiture invalide.".into())
        })
        .collect()
}

/// Smallest gap between terrace and landing that leaves the real eaves below
/// the terrace free, or none beyond the declared bearing span.
fn reach(
    profile: &HouseUnit,
    edge: Point,
    along: Point,
    normal: Point,
    flights: usize,
    low: f64,
    high: f64,
) -> Result<Option<f64>, String> {
    let (y0, y1) = if flights == 3 {
        (-outboard::SHIFT, DEPTH + outboard::SHIFT)
    } else {
        (0.0, DEPTH)
    };
    let at = |x: f64, y: f64| {
        point(
            edge.x + normal.x * x + along.x * y,
            edge.y + normal.y * x + along.y * y,
        )
    };
    let far = REACH_MAX + 0.1;
    let strip = quad([at(0.0, y0), at(far, y0), at(far, y1), at(0.0, y1)]);
    let mut ledge = f64::NEG_INFINITY;
    for face in &profile.roofs.faces {
        let clipped = bridge::clip(&vertices(profile, face)?, &strip)?;
        let (min, max) = clipped
            .iter()
            .map(|v| v.z)
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), z| {
                (a.min(z), b.max(z))
            });
        if clipped.is_empty() || max <= low + CONTACT || min >= high - CONTACT {
            continue;
        }
        for v in clipped {
            ledge = ledge.max((v.x - edge.x) * normal.x + (v.y - edge.y) * normal.y);
        }
    }
    if !ledge.is_finite() {
        return Ok(Some(GAP));
    }
    // Posts start 0.03 m inside the landing. The first landing of a
    // three-flight route projects 0.05 m towards the wall.
    let margin = if flights == 3 { 0.05 } else { -0.03 };
    let reach = snap(libm::ceil((ledge + margin) / GRID_M) * GRID_M + GRID_M).max(GAP);
    Ok((reach <= REACH_MAX + 1e-9).then_some(reach))
}

pub(super) fn add_route(
    unit: &mut HouseUnit,
    bases: &[AccessNode],
    target: &AccessNode,
) -> Result<bool, String> {
    let budget = crate::engine::MAX_BATCH_FACES as usize;
    let mut profile = unit.clone();
    crate::roofs::build_roofs_with_budget(&mut profile, budget)?;
    for minimal in [false, true] {
        for base in bases {
            let heights = stops(unit, base.z_m, target.z_m, minimal);
            let flights = heights.len();
            if !(1..=3).contains(&flights)
                || (minimal && heights == stops(unit, base.z_m, target.z_m, false))
            {
                continue;
            }
            for polygon in &target.floor {
                for (&a, &b) in polygon
                    .outer
                    .iter()
                    .zip(polygon.outer.iter().cycle().skip(1))
                    .take(polygon.outer.len())
                {
                    let length = libm::hypot(b.x - a.x, b.y - a.y);
                    let play = length - CLEAR - 2.0 * GAP;
                    if play < 0.0 {
                        continue;
                    }
                    let tangent = Point {
                        x: (b.x - a.x) / length,
                        y: (b.y - a.y) / length,
                    };
                    let normal = Point {
                        x: tangent.y,
                        y: -tangent.x,
                    };
                    for ratio in [0.5, 0.0, 1.0, 0.25, 0.75] {
                        for sign in [1.0, -1.0] {
                            let along = Point {
                                x: tangent.x * sign,
                                y: tangent.y * sign,
                            };
                            let start = GAP + play * ratio;
                            let start = if sign > 0.0 {
                                start - INSET
                            } else {
                                start + CLEAR + INSET
                            };
                            let edge = point(a.x + tangent.x * start, a.y + tangent.y * start);
                            let Some(distance) = reach(
                                &profile, edge, along, normal, flights, base.z_m, target.z_m,
                            )?
                            else {
                                continue;
                            };
                            // The frame always starts under the even landings.
                            let odd = flights % 2 == 1;
                            let offset = distance + if odd { RUN + PAD } else { 0.0 };
                            let frame = Frame {
                                origin: point(
                                    edge.x + normal.x * offset,
                                    edge.y + normal.y * offset,
                                ),
                                tangent: if odd {
                                    Point {
                                        x: -normal.x,
                                        y: -normal.y,
                                    }
                                } else {
                                    normal
                                },
                                outward: along,
                                distance,
                            };
                            let Some(candidate) = candidate(unit, base, target, frame, &heights)
                            else {
                                continue;
                            };
                            let mut built = candidate.clone();
                            crate::roofs::build_roofs_with_budget(&mut built, budget)?;
                            if validate_geometry(&built, true).is_err() {
                                continue;
                            }
                            *unit = candidate;
                            return Ok(true);
                        }
                    }
                }
            }
        }
    }
    Ok(false)
}

fn candidate(
    unit: &HouseUnit,
    base: &AccessNode,
    target: &AccessNode,
    frame: Frame,
    heights: &[f64],
) -> Option<HouseUnit> {
    let flights = heights.len();
    let plan = if flights == 3 {
        frame.rect(
            0.0,
            -outboard::SHIFT,
            RUN + PAD,
            DEPTH + 2.0 * outboard::SHIFT,
        )
    } else {
        frame.rect(0.0, 0.0, RUN + PAD, DEPTH)
    };
    if area(&difference(&plan, &base.floor)) > AREA_EPS || blocked(unit, &plan, base.z_m) {
        return None;
    }
    let top = floor(frame, flights);
    let (opening, passage) = passage(frame, flights);
    if area(&difference(&top, &unit.lot)) > AREA_EPS
        || area(&difference(&passage, &union(&top, &target.floor))) > AREA_EPS
        || !bridge::clear(unit, &top, target.z_m, None, None, None)
        || !bridge::clear(unit, &passage, target.z_m, None, None, None)
    {
        return None;
    }
    let mut candidate = unit.clone();
    install_mode(
        &mut candidate,
        base,
        target,
        frame,
        heights,
        opening,
        passage,
        top,
        RouteMode::EndOn,
    )
    .and_then(|_| validate_geometry(&candidate, false))
    .ok()?;
    Some(candidate)
}

struct Route<'a> {
    key: &'a str,
    flights: usize,
    head: &'a Feature,
    base: &'a AccessNode,
    arrival: &'a Portal,
}

/// The complete native chain of one route: every piece, landing and portal.
fn route<'a>(unit: &'a HouseUnit, key: &'a str) -> Result<Route<'a>, String> {
    let serial = key
        .strip_suffix(MARKER)
        .and_then(|k| k.strip_prefix(&format!("{}:public-roof:", unit.id)))
        .and_then(|k| k.parse::<usize>().ok())
        .ok_or("Route d'about sans marqueur natif exact.")?;
    let pieces: Vec<&'a Feature> = unit
        .features
        .iter()
        .filter(|f| f.id.starts_with(&format!("{key}:")))
        .collect();
    let piece = |id: String, kind: FeatureKind| -> Result<&'a Feature, String> {
        let found: Vec<&'a Feature> = pieces.iter().copied().filter(|f| f.id == id).collect();
        if found.len() != 1 || found[0].kind != kind {
            return Err(format!("Route d'about sans pièce unique {id}."));
        }
        Ok(found[0])
    };
    let flights = pieces
        .iter()
        .filter(|f| f.id.starts_with(&format!("{key}:flight:")))
        .count();
    // One departure, then a flight, a landing and four posts per storey.
    if !(1..=3).contains(&flights) || pieces.len() != 1 + 6 * flights {
        return Err("Route d'about avec pièce ajoutée ou manquante.".into());
    }
    let mut portals: Vec<&'a Portal> = vec![];
    for i in 0..flights + 2 {
        let id = format!("{}:portal:{}", unit.id, serial + i);
        let found: Vec<&'a Portal> = unit.access.portals.iter().filter(|p| p.id == id).collect();
        if found.len() != 1 {
            return Err("Route d'about sans portails natifs ordonnés.".into());
        }
        portals.push(found[0]);
    }
    if portals.windows(2).any(|p| p[0].to != p[1].from) {
        return Err("Route d'about avec une chaîne rompue.".into());
    }
    for i in 0..=flights {
        let slab = piece(format!("{key}:landing:{i}"), FeatureKind::Landing)?;
        let node = unit
            .access
            .nodes
            .iter()
            .find(|n| n.id == portals[i].to)
            .ok_or("Route d'about sans nœud de palier.")?;
        if node.kind != AccessKind::StairLanding
            || node.household_id.is_some()
            || (node.z_m - slab.z_m).abs() > 1e-9
            || (slab.height_m - 0.15).abs() > 1e-9
            || area(&difference(&node.floor, &slab.surface))
                + area(&difference(&slab.surface, &node.floor))
                > AREA_EPS
        {
            return Err("Route d'about sans sols natifs identiques.".into());
        }
        if i == 0 {
            continue;
        }
        for post in 0..4 {
            piece(format!("{key}:landing:{i}:post:{post}"), FeatureKind::Post)?;
        }
        let flight = piece(format!("{key}:flight:{}", i - 1), FeatureKind::Ladder)?;
        if portals[i].kind != PortalKind::Ladder || portals[i].feature_ids != [flight.id.clone()] {
            return Err("Route d'about sans chaîne unique de volées.".into());
        }
    }
    let head = piece(format!("{key}:landing:{flights}"), FeatureKind::Landing)?;
    let arrival = portals[flights + 1];
    let base = unit
        .access
        .nodes
        .iter()
        .find(|n| n.id == portals[0].from)
        .ok_or("Route d'about sans base.")?;
    if portals[0].kind != PortalKind::Passage
        || arrival.kind != PortalKind::Passage
        || arrival.feature_ids != [head.id.clone()]
        || !public_reachable(unit).contains(&base.id)
        || !unit.access.nodes.iter().any(|n| {
            n.id == arrival.to && n.kind == AccessKind::Terrace && n.household_id.is_none()
        })
    {
        return Err("Route d'about sans départ public et arrivée uniques.".into());
    }
    Ok(Route {
        key,
        flights,
        head,
        base,
        arrival,
    })
}

/// Every element against the real roof mesh. The part of the last landing in
/// the passage is certified by `bridge::validate`.
fn certify_roofs(unit: &HouseUnit, route: &Route<'_>) -> Result<(), String> {
    let (centres, u, w, _) = bridge::bearings(unit, route.head)?;
    let row = if route.flights == 3 {
        -outboard::ROW_OFFSET
    } else {
        0.1
    };
    // Origin on the short side of the landing, tangent towards the terrace.
    let frame = Frame {
        origin: point(
            centres[0].x + w.x * 0.1 - u.x * row,
            centres[0].y + w.y * 0.1 - u.y * row,
        ),
        tangent: w,
        outward: u,
        distance: 0.0,
    };
    let mut masks = vec![
        frame.rect(-BEARING, 0.0, BEARING, INSET),
        frame.rect(-BEARING, INSET + CLEAR, BEARING, DEPTH - INSET - CLEAR),
        frame.rect(-0.8, 0.0, 0.8 - BEARING, DEPTH),
        if route.flights % 2 == 1 {
            frame.rect(-0.9, 0.9, 0.1, 1.0)
        } else {
            frame.rect(-0.9, 0.0, 0.1, 1.0)
        },
    ];
    if route.flights == 3 {
        masks.push(frame.rect(-0.31, -outboard::SHIFT, 0.28, outboard::SHIFT));
        masks.push(frame.rect(-0.31, DEPTH, 0.28, outboard::SHIFT));
    }
    let covered = union(&unite(&masks), &route.arrival.passage);
    if area(&difference(&route.head.surface, &covered)) > AREA_EPS {
        return Err("Route d'about : palier final hors de ses masques de toiture.".into());
    }
    for mask in &masks {
        route_roofs::prism(unit, &route.head.id, mask, route.head.z_m, None)?;
    }
    for piece in unit
        .features
        .iter()
        .filter(|f| f.id.starts_with(&format!("{}:", route.key)))
    {
        match piece.kind {
            FeatureKind::Post => route_roofs::post(unit, piece)?,
            FeatureKind::Ladder => route_roofs::flight(unit, piece)?,
            FeatureKind::Landing if piece.id != route.head.id => {
                let departure = piece.id.ends_with(":landing:0").then_some(route.base);
                route_roofs::prism(unit, &piece.id, &piece.surface, piece.z_m, departure)?;
            }
            _ => {}
        }
    }
    Ok(())
}

pub(super) fn validate(unit: &HouseUnit, check_roofs: bool) -> Result<(), String> {
    let keys: BTreeSet<&str> = unit
        .features
        .iter()
        .filter_map(|f| {
            f.id.find(":end-on:")
                .map(|start| &f.id[..start + MARKER.len()])
        })
        .collect();
    for key in keys {
        let route = route(unit, key)?;
        if check_roofs {
            certify_roofs(unit, &route)?;
        }
    }
    Ok(())
}
