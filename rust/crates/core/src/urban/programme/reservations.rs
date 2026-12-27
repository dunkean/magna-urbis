//! Whole-block reservation, including footing, access and the budget for enclosed open ground.

use crate::urban::{Layout, ParcelContact, Point, Shape, Surface, geometry::{area, centroid},
    roles::{self, Frame}, warnings};
use std::collections::BTreeSet;

use super::{BlockEnvironment, Demand, ProgrammeContext, Reservation, camps, dist,
    demand::capacity, environment::{block_culture, function_class, profile_pack}};

/// Share of the town plan's block area (inside the wall; without a wall, the
/// core and middle zones) that may be open ground: the squares the plan drew
/// plus the housing blocks reservations turn into markets, commons, parks or
/// cemeteries.
const PLAN_OPEN: f64 = 0.03;

/// A quarter edit creates one precinct on an admitted cadastral block. Its
/// buildings supply the useful area rather than a residential envelope.
pub(in crate::urban) fn reserve_urban_garrison(
    layout: &mut Layout, block: usize, street: usize, population: u32, built_area: f64,
) {
    let pr = layout.programme.as_mut().expect("programme finished");
    let mut need = super::demand::demand(
        &layout.key, "collective", built_area, false,
        format!("Garrison of {population} in explicitly fortified quarter {}", layout.blocks[block].quarter),
    );
    need.id = format!("{}/demand/urban-garrison/{block}", layout.key);
    need.role = "defence.fort".into();
    need.sites = 1;
    need.landmark = true;
    need.placement = "block".into();
    need.explicit = true;
    let shape = layout.blocks[block].shape.clone();
    if let Some(structure) = &mut layout.structure {
        structure.metrics.reserved_area += area(&shape);
    }
    pr.reservations.push(Reservation {
        id: format!("{}/reserve/collective/{block}", layout.key), demand_id: need.id.clone(),
        block, shape, street, frontage: 0.0,
    });
    pr.demands.push(need);
}

/// Inscribed-square admission of a block outline (`deep_blocks`), shared
/// across the programme probes of one quarters run.
static SQUARES: crate::urban::probe_cache::Memo<bool> = crate::urban::probe_cache::Memo::new();
pub(in crate::urban) fn clear_probe_cache() {
    SQUARES.clear();
}
fn facility_square(shape: &Shape, area: f64) -> bool {
    use crate::urban::{deep_blocks, probe_cache};

    let minimum = 0.3 * area;
    if !probe_cache::enabled() {
        return deep_blocks::inscribed_square_reaches(shape, minimum);
    }
    let mut key = probe_cache::Key::new("programme.inscribed_square/v1");
    key.shape(shape).f64(minimum);
    if let Some(fits) = SQUARES.get(&key) {
        return fits;
    }
    let fits = deep_blocks::inscribed_square_reaches(shape, minimum);
    SQUARES.put(key, fits);
    fits
}

/// Smallest citadel block (m²) that seats the town's castle (a lone keep in its yard).
const SEAT_MIN: f64 = 800.0;

/// Cost of each growth epoch between the founding quarters and the block of a
/// seat of power sited at the centre (`site: seat`): as much as 90 m off the heart.
const SEAT_EPOCH: f64 = 2.0;

#[allow(clippy::too_many_arguments)]
pub(super) fn reserve_blocks(
    layout: &mut Layout,
    population: u32,
    context: &ProgrammeContext,
    surface: Surface<'_>,
    environment: &[BlockEnvironment],
    block_contacts: &[Vec<ParcelContact>],
    demands: &mut [Demand],
    warnings: &mut Vec<String>,
    isolated: bool,
    navigable: bool,
    redrawn: &std::collections::BTreeMap<usize, f64>,
) -> Vec<Reservation> {
    let district_roles: Vec<String> = layout.structure.as_ref().map_or_else(Vec::new, |s| {
        s.districts.iter().map(|d| d.role.clone()).collect()
    });
    let mut frame = Frame::new(layout, environment);
    // Centre invariant: the first central role to reserve a block makes it the
    // town's heart; the other central roles then gather round it.
    let mut anchored = false;
    let mut reservations = vec![];
    let mut used = BTreeSet::new();
    let mut reservation_order = demands
        .iter()
        .enumerate()
        .filter(|(_, d)| {
            isolated
                || d.placement == "block"
                || (d.sites == 0
                    && matches!(
                        d.function.as_str(),
                        "market" | "collective" | "warehouse" | "common"
                    ))
                || (d.function == "workshop"
                    && d.requires.iter().any(|r| r.starts_with("knownResource:")))
        })
        .map(|(i, _)| i)
        .collect::<Vec<_>>();
    // Forced counts choose first. Existing markets and constrained built
    // functions then retain first choice; open commons use remaining public
    // land, never private rear gardens.
    reservation_order.sort_by_key(|&i| {
        (
            !demands[i].explicit,
            match demands[i].function.as_str() {
                "market" => 0,
                "warehouse" => 1,
                "collective" => 2,
                "workshop" => 3,
                "common" => 4,
                _ => 5,
            },
            !demands[i].landmark,
        )
    });
    // Block module, admission and contact envelope are pure per (block,
    // function class): memoised once, shared by the per-block parallel scan.
    use std::sync::OnceLock;
    let class_index = |c: &str| match c {
        "domestic" => 0,
        "mixed" => 1,
        _ => 2,
    };
    let modules: Vec<OnceLock<Option<f64>>> =
        layout.blocks.iter().map(|_| OnceLock::new()).collect();
    type Admission = OnceLock<Option<crate::urban::UrbanAdmissibility>>;
    let admissions: Vec<[Admission; 3]> = layout
        .blocks
        .iter()
        .map(|_| std::array::from_fn(|_| OnceLock::new()))
        .collect();
    let envelopes: Vec<[OnceLock<bool>; 3]> = layout
        .blocks
        .iter()
        .map(|_| std::array::from_fn(|_| OnceLock::new()))
        .collect();
    let foundable: Vec<[OnceLock<bool>; 3]> = layout
        .blocks
        .iter()
        .map(|_| std::array::from_fn(|_| OnceLock::new()))
        .collect();
    let squares: Vec<OnceLock<bool>> = layout.blocks.iter().map(|_| OnceLock::new()).collect();
    type Frontage = OnceLock<Option<(usize, f64, bool)>>;
    let frontages: Vec<[Frontage; 2]> = layout
        .blocks
        .iter()
        .map(|_| std::array::from_fn(|_| OnceLock::new()))
        .collect();
    let centroids: Vec<Point> = crate::urban::par::map(&layout.blocks, |_, b| centroid(&b.shape));
    let areas: Vec<f64> = crate::urban::par::map(&layout.blocks, |_, b| area(&b.shape));
    // A town keeping a citadel seats its castle in it (`fortification::castle_in_citadel`): on any
    // free block of the citadel, its compound fitted to the block (a lone keep on a small one).
    let citadels = crate::urban::fortification::citadels(layout);
    let seat_castle = !citadels.is_empty() && crate::urban::fortification::castle_in_citadel(&layout.key, layout.center);
    let in_citadel: Vec<bool> = if seat_castle {
        centroids.iter().map(|&c| citadels.iter().any(|z| crate::urban::geometry::contains(z, c))).collect()
    } else {
        vec![false; layout.blocks.len()]
    };
    // The town plan is built land: inside the wall, or without a wall in the
    // core and middle zones, the open ground (the squares the plan drew, and
    // the housing blocks turned into a market, a common, a park or a cemetery)
    // totals at most `PLAN_OPEN` of the plan's block area. Past it a common,
    // a park or a cemetery lies outside the plan, or takes a parcel. Nucleus
    // figures (a plaza, a kraal) are the town's own form.
    let rings: Vec<crate::urban::geometry::ContainmentIndex> = layout
        .enclosures
        .iter()
        .map(|e| crate::urban::geometry::ContainmentIndex::new(&Shape { outer: e.path.clone(), holes: vec![] }))
        .collect();
    let mut enclosed: Vec<bool> = if isolated {
        vec![false; layout.blocks.len()]
    } else if rings.is_empty() {
        layout.blocks.iter().map(|b| matches!(b.zone.as_str(), "core" | "middle")).collect()
    } else {
        crate::urban::par::map(&layout.blocks, |_, b| {
            let at = crate::urban::geometry::interior_point(&b.shape);
            rings.iter().any(|r| r.contains(at))
        })
    };
    // A place that is all plan (a hamlet, a wall without a suburb) has no
    // outside to send them to: its commons stay among its houses.
    if !enclosed.iter().zip(&layout.blocks).any(|(e, b)| !*e && b.kind == "block") {
        enclosed.fill(false);
    }
    let open_budget = PLAN_OPEN * enclosed.iter().zip(&areas).filter(|(e, _)| **e).map(|(_, a)| a).sum::<f64>();
    let mut open_taken: f64 = layout.blocks.iter().enumerate()
        .filter(|(bi, b)| enclosed[*bi] && matches!(b.kind.as_str(), "place" | "market" | "common" | "reserve:market" | "reserve:common"))
        .map(|(bi, _)| areas[bi])
        .sum();
    // The culture of each block, as a slot in the list of distinct cultures:
    // facts that depend on the culture alone are resolved once per culture.
    let (block_cultures, culture_slot): (Vec<String>, Vec<usize>) = {
        let mut names: Vec<String> = vec![];
        let slots = (0..layout.blocks.len())
            .map(|bi| {
                let culture = block_culture(layout, bi);
                names.iter().position(|n| n == culture).unwrap_or_else(|| {
                    names.push(culture.to_owned());
                    names.len() - 1
                })
            })
            .collect();
        (names, slots)
    };
    // Whether the town is a camp does not change while blocks are reserved.
    let camp = camps::camp(layout, population);
    let functional_mode = match context.mode.as_str() {
        "strict" => "historical_strict",
        "fantasy" => "fantasy_mix",
        _ => "historical_inspired",
    };
    let precincts: std::collections::BTreeMap<_, _> = layout.blocks.iter().enumerate()
        .filter_map(|(i, b)| crate::urban::kinds::precinct::role(&b.kind).map(|role| (role.to_string(), i))).collect();
    for di in reservation_order {
        let d = &mut demands[di];
        let central = roles::central_site(&d.site, d.sites);
        if let Some(bi) = precincts.get(&d.role).copied().filter(|i| !used.contains(i)) {
            let block = &layout.blocks[bi];
            let contact = block_contacts[bi].iter().max_by(|a, b| a.length.total_cmp(&b.length));
            let street = contact.map(|c| c.street).or_else(|| layout.streets.iter().enumerate().filter_map(|(i, s)| {
                s.path.windows(2).map(|w| crate::urban::geometry::distance(centroids[bi], w[0], w[1]).0).min_by(f64::total_cmp).map(|dist| (i, dist))
            }).min_by(|a, b| a.1.total_cmp(&b.1)).map(|(i, _)| i));
            if let Some(street) = street {
                used.insert(bi);
                if central && !anchored {
                    frame.heart = centroids[bi];
                    anchored = true;
                }
                reservations.push(Reservation { id: format!("{}/reserve/{}/{}", layout.key, d.function, bi), demand_id: d.id.clone(), block: bi,
                    shape: block.shape.clone(), street, frontage: contact.map_or(0.0, |c| c.length) });
                continue;
            }
        }
        if d.requires.iter().any(|r| r == "navigableAccess") && !navigable {
            d.reasons
                .push("No measured navigable quay frontage; a declaration or water proximity is insufficient".into());
            continue;
        }
        let needs_water = d
            .requires
            .iter()
            .any(|r| r == "navigableAccess" || r == "waterfront");
        let class = function_class(&d.function);
        // A missing functional source is not an unsuccessful domestic footing.
        // Query the same versioned coverage decision as site production before
        // reserving land through a residential admission profile. Other roles
        // retain the cached envelope/foundation path and its performance.
        // Both facts below depend on the block's culture alone (its pack is the
        // culture's), so each is resolved once per distinct culture.
        let missing_source:Vec<bool> = if !isolated && crate::urban::culture::requires_functional_source(&d.role,&d.function) {
            let gaps: Vec<bool> = block_cultures.iter().map(|culture|
                crate::urban::culture::functional_source_gap(culture,
                    crate::urban::culture::architecture_pack(culture).unwrap_or_default(),&d.role,&d.function,&context.period,functional_mode).is_some()
            ).collect();
            culture_slot.iter().map(|&slot| gaps[slot]).collect()
        } else { Vec::new() };
        let functional_profiles: Vec<Option<crate::urban::culture::CultureMapping>> = block_cultures.iter().map(|culture|
            crate::urban::culture::functional_mapping(culture,&d.role,&d.function,&context.period,functional_mode)).collect();
        let source_missing_count=missing_source.iter().filter(|&&missing|missing).count();
        if source_missing_count>0 {
            d.reasons.push(format!("source_absente: Functional architectural source coverage missing in {source_missing_count} block context(s); no residential recipe certifies or excludes this facility's footing"));
        }
        if !missing_source.is_empty() && source_missing_count==missing_source.len() { continue; }
        let seating = seat_castle && crate::urban::fortification::castle_role(&d.role);
        let (layout_ref, used_ref, demand, frame_ref) = (&*layout, &used, &*d, &frame);
        let mut options = crate::urban::par::map(&layout_ref.blocks, |bi, b| {
            let (layout, used, d, frame) = (layout_ref, used_ref, demand, frame_ref);
            let seat = seating && in_citadel[bi] && areas[bi] >= SEAT_MIN;
            if camp && !camps::supported(layout, population, bi, d, context) { return None; }
            if missing_source.get(bi)==Some(&true) { return None; }
            if needs_water && !environment[bi].waterfront {
                return None;
            }
            let existing_open = match d.function.as_str() {
                "market" => matches!(b.kind.as_str(), "place" | "market" | "reserve:market"),
                "common" => matches!(b.kind.as_str(), "place" | "common" | "reserve:common"),
                _ => false,
            };
            if (!existing_open && b.kind != "block") || used.contains(&bi) || environment[bi].wet {
                return None;
            }
            let isolated_profile;
            let functional_profile=&functional_profiles[culture_slot[bi]];
            let profile = if isolated {
                isolated_profile = crate::urban::culture::isolated_mapping(
                    block_culture(layout, bi),
                    &context.period,
                    &context.intent,
                )?
                .admissibility;
                &isolated_profile
            } else if let Some(functional) = functional_profile { &functional.admissibility } else {
                admissions[bi][class_index(class)]
                    .get_or_init(|| {
                        crate::urban::culture::block_mapping(
                            layout,
                            block_culture(layout, bi),
                            bi,
                            &d.function,
                            &context.period,
                        )
                        .map(|c| c.admissibility)
                    })
                    .as_ref()?
            };
            // An activity site stands where its resource is (a hill for a windmill): no house slope limit.
            if context.intent != "activity" && environment[bi].slope > crate::urban::profiles::house_slope(block_culture(layout, bi), profile.max_slope, context.slope_relax) {
                return None;
            }
            // The longest contact, its street and the continuous frontage are
            // the block's own, for the contacts a common may use or for all.
            let (street, front, shared_door) = (*frontages[bi][(d.function == "common") as usize].get_or_init(|| {
                let filtered;
                let public_contacts: &[_] = if d.function == "common" {
                    filtered = block_contacts[bi]
                        .iter()
                        .filter(|c| matches!(c.kind.as_str(), "public" | "collective"))
                        .cloned()
                        .collect::<Vec<_>>();
                    &filtered
                } else {
                    &block_contacts[bi]
                };
                let contact = public_contacts.iter().max_by(|a, b| {
                    a.length
                        .total_cmp(&b.length)
                        .then_with(|| b.street.cmp(&a.street))
                })?;
                Some((
                    contact.street,
                    crate::urban::parcels::continuous_frontage(public_contacts),
                    matches!(contact.kind.as_str(), "private" | "collective"),
                ))
            }))?;
            let a = areas[bi];
            // The institutions of the town leave most of a quarter drawn again to its houses: another culture may cut it
            // in a few large blocks, and a hall and a common would take half of it.
            if !isolated && !d.explicit && b.kind == "block" && let Some(share) = redrawn.get(&b.quarter) {
                let land = |held: bool| layout_ref.blocks.iter().enumerate()
                    .filter(|(_, o)| o.quarter == b.quarter && (if held { o.kind == "reserve:programme" } else { o.kind == "block" || o.kind == "reserve:programme" }))
                    .map(|(i, _)| areas[i]).sum::<f64>();
                if land(true) + a > share * land(false) {
                    return None;
                }
            }
            let minimum = if d.function == "common" || shared_door {
                profile.min_access_width
            } else {
                d.target_frontage
            };
            if front < minimum {
                return None;
            }
            let activity = context.intent == "activity";
            if activity && crate::urban::activities::retained_yard(layout, &context.template, bi, &b.shape, &surface).is_empty() {
                return None;
            }
            let envelope = || {
                crate::urban::parcels::contact_envelope(
                    &b.shape,
                    &block_contacts[bi],
                    profile.min_frontage,
                    profile.min_depth,
                    profile.min_access_width,
                )
                .is_some()
            };
            // A shrine or farm yard need not hold the culture's residential
            // courtyard/compound. Its actual bodies above are the witness.
            let facility = matches!(d.function.as_str(), "warehouse" | "collective" | "workshop");
            if !activity && !seat && (isolated || facility)
                && !if isolated {
                    envelope()
                } else {
                    *envelopes[bi][class_index(class)].get_or_init(envelope)
                }
            {
                return None;
            }
            // A facility pins its block's native admission recipe: the block
            // must found it (houses' foundation step at a pose along one of its
            // streets), else the reservation only yields a refused building
            // and keeps the block from the tissue. Roles houses resolves from
            // its own functional registry pin nothing and are not tested here.
            let check_foundation = !isolated
                && facility
                && crate::urban::building_sites::round7()
                && !crate::urban::culture::functional_role_resolved(
                    block_culture(layout, bi),
                    &profile_pack(layout, bi, &d.function, &context.period),
                    &d.role,
                    &d.function,
                );
            let footing = &foundable[bi][class_index(class)];
            if check_foundation && !seat && footing.get() == Some(&false) {
                return None;
            }
            // One facility follows the tissue's existing block module;
            // total metropolitan demand is served by several real sites.
            let module = modules[bi]
                .get_or_init(|| {
                    crate::urban::culture::block_morph(layout, block_culture(layout, bi), bi).map(
                        |(zone, m)| {
                            let r = m.block_size(zone);
                            (r[0] + r[1]) * 0.5
                        },
                    )
                })
                .unwrap_or(profile.min_area)
                .max(profile.min_area);
            let target = if isolated || seat {
                d.target_area.max(profile.min_area)
            } else {
                module.min(d.target_area.max(profile.min_area))
            };
            // Do not consume an oversized housing block for a tiny market
            // or workshop. Existing places and explicit isolated estates
            // retain their real geometry independently of this heuristic.
            if !isolated && !existing_open && a > target * 4.0 {
                return None;
            }
            // A landmark can take a larger precinct. Ordinary facilities
            // outside this size band fall to a plot of the tissue.
            if !isolated && facility && !d.landmark && (a > 2.0 * target || a < 0.5 * target) {
                return None;
            }
            // The unregistered roles that reach the footing scan all read
            // the same native admission slot, even if an earlier demand's
            // size gate skipped initialising the footing.
            if check_foundation && !seat && !*footing.get_or_init(|| {
                debug_assert!(functional_profile.is_none());
                let dirs: Vec<Point> = block_contacts[bi]
                    .iter()
                    .filter(|c| c.length > 1.0)
                    .map(|c| Point {
                        x: (c.b.x - c.a.x) / c.length.max(1e-9),
                        y: (c.b.y - c.a.y) / c.length.max(1e-9),
                    })
                    .collect();
                crate::urban::building_sites::recipe_foundable(
                    surface,
                    &b.shape,
                    &dirs,
                    &profile.recipe_id,
                )
            }) {
                return None;
            }
            // A built facility stands whole on land it uses; the rest of a
            // reserved block stays bare among the houses. A crescent or a strip
            // (inscribed square under 30 % of the block) holds houses along its
            // street, not a compound.
            if !isolated && facility && !seat && !*squares[bi].get_or_init(|| facility_square(&b.shape, a)) {
                return None;
            }
            // A small common or cemetery takes a parcel, not a whole ward. A
            // remnant block under half the tissue's module is no ward: it may
            // hold a common up to two and a half times its size.
            let slack = if d.role == "open.common" && a < module * 0.5 { 2.5 } else { 1.5 };
            if !isolated && !existing_open && !layout.enclosures.is_empty()
                && d.function == "common" && a > d.target_area.max(30.0) * slack {
                return None;
            }
            if !existing_open && enclosed[bi] && d.function == "common" && d.site != "nucleus" && !d.explicit
                && open_taken + a > open_budget {
                return None;
            }
            let c = centroids[bi];
            let score = if d.sites > 0 {
                let facts = frame.facts(c, environment.get(bi));
                let facts = if central { frame.central(facts, c) } else { facts };
                // A harbour's port roles stand only on quay-served blocks.
                if !roles::site_admissible(&d.site, &facts) {
                    return None;
                }
                let district = environment[bi]
                    .district
                    .and_then(|i| district_roles.get(i))
                    .is_some_and(|r| !d.district.is_empty() && r.starts_with(&d.district));
                // The seat a town grew round stands on its oldest ground: a
                // block of a later growth epoch (`growth::grown_at`) would
                // make the castle appear after the town it founded.
                let later = if d.site == "seat" {
                    SEAT_EPOCH * b.phase.or_else(|| layout.quarters.get(b.quarter).map(|q| q.phase)).unwrap_or(0) as f64
                } else {
                    0.0
                };
                (if existing_open { -3.0 } else { 0.0 })
                    + (a / target).ln().abs() * 0.7
                    + roles::site_cost(&d.site, &facts)
                    + later
                    - if district { 1.0 } else { 0.0 }
            } else {
                (if existing_open { -1_000_000.0 } else { 0.0 })
                    + (a / target).ln().abs()
                    + dist(c, layout.center) / 1000.0
            };
            Some((
                bi,
                street,
                front,
                score + crate::urban::fortification::service_cost(layout, d, c)
                    + (d.target_frontage - front).max(0.0) / d.target_frontage.max(1.0),
            ))
        })
        .into_iter()
        .flatten()
        .collect::<Vec<_>>();
        options.sort_by(|a, b| a.3.total_cmp(&b.3).then(a.0.cmp(&b.0)));
        if seating && options.iter().any(|o| in_citadel[o.0]) {
            options.retain(|o| in_citadel[o.0]);
        }
        // Site demands pick distinct, spread blocks; legacy demands fill area.
        let picks: Vec<(usize, usize, f64)> = if d.sites > 0 {
            let spacing = frame.radius * 1.6 / (d.sites as f64).sqrt();
            // Crowding of each option by the sites already chosen, summed in
            // choice order as they are picked (one pass per pick, not per
            // option and pick). Started from an empty `sum` (-0.0), as the
            // former per-option sum, so the scores stay bit-identical.
            let mut crowd = vec![std::iter::empty::<f64>().sum::<f64>(); options.len()];
            let mut taken = vec![false; options.len()];
            let mut chosen: Vec<(usize, usize, f64)> = vec![];
            // The first building of a mother role (`centreFirst`) is sited by
            // the nucleus rule round the heart; the following ones spread.
            let to_heart: Vec<f64> = if roles::centre_first(&d.role, &d.site) {
                options.iter().map(|o| {
                    let c = centroids[o.0];
                    let facts = frame.facts(c, environment.get(o.0));
                    roles::site_cost("nucleus", &frame.central(facts, c)) - roles::site_cost(&d.site, &facts)
                }).collect()
            } else {
                vec![]
            };
            for _ in 0..d.sites.min(options.len()) {
                let first = chosen.is_empty();
                let best = options
                    .iter()
                    .enumerate()
                    .filter(|(k, _)| !taken[*k])
                    .map(|(k, o)| (k, o, o.3 + 3.0 * crowd[k] + if first { to_heart.get(k).copied().unwrap_or(0.0) } else { 0.0 }))
                    .min_by(|a, b| a.2.total_cmp(&b.2).then(a.1.0.cmp(&b.1.0)));
                let Some((k, o, _)) = best else { break };
                taken[k] = true;
                chosen.push((o.0, o.1, o.2));
                let c = centroids[o.0];
                for (j, q) in options.iter().enumerate() {
                    crowd[j] += (1.0 - dist(centroids[q.0], c) / spacing).max(0.0);
                }
            }
            chosen
        } else {
            let mut reserved_capacity = 0.0;
            let mut out = vec![];
            for &(bi, street, front, _) in &options {
                if !out.is_empty() && (isolated || reserved_capacity + 0.01 >= d.requested) {
                    break;
                }
                reserved_capacity += capacity(areas[bi], d);
                out.push((bi, street, front));
            }
            out
        };
        // Several sites of one demand share the plan's open budget.
        let picks: Vec<(usize, usize, f64)> = picks
            .into_iter()
            .filter(|&(bi, _, _)| {
                let converted = enclosed[bi] && layout.blocks[bi].kind == "block"
                    && matches!(d.function.as_str(), "market" | "common");
                if converted && d.function == "common" && d.site != "nucleus" && !d.explicit && open_taken + areas[bi] > open_budget {
                    return false;
                }
                if converted {
                    open_taken += areas[bi];
                }
                true
            })
            .collect();
        if central && !anchored && let Some(&(bi, _, _)) = picks.first() {
            frame.heart = centroids[bi];
            anchored = true;
        }
        let mut reserved_capacity = 0.0;
        for &(bi, street, front) in &picks {
            if context.intent == "activity" {
                let yard = crate::urban::activities::retained_yard(layout, &context.template, bi, &layout.blocks[bi].shape, &surface);
                let step = crate::urban::activities::yard_step(&yard, &surface);
                if step > 0.75 {
                    warnings.push(warnings::stepped_activity(step));
                }
            }
            used.insert(bi);
            if layout.blocks[bi].kind == "block" {
                layout.blocks[bi].kind = "reserve:programme".into();
            }
            reservations.push(Reservation {
                id: format!("{}/reserve/{}/{}", layout.key, d.function, bi),
                demand_id: d.id.clone(),
                block: bi,
                shape: layout.blocks[bi].shape.clone(),
                street,
                frontage: front,
            });
            reserved_capacity += capacity(areas[bi], d);
        }
        if picks.is_empty() {
            d.reasons.push(
                "No suitably sized accessible block for reservation before subdivision".into(),
            );
        }
        // Degenerate case only: a lone farm or structure whose plot no gate admits (a plot
        // clipped by its track or a bank, a short frontage) still reserves its own largest
        // dry block, so the place keeps its building (`eligible_memo` admits it there).
        let fallback: Vec<(usize, usize, f64)> = if picks.is_empty() && isolated && context.intent != "activity" {
            (0..layout.blocks.len())
                .filter(|&bi| !used.contains(&bi) && layout.blocks[bi].kind == "block" && environment.get(bi).is_none_or(|e| !e.wet))
                .max_by(|&a, &b| areas[a].total_cmp(&areas[b]).then(b.cmp(&a)))
                .map(|bi| {
                    let street = block_contacts[bi].iter().max_by(|a, b| a.length.total_cmp(&b.length)).map_or(0, |c| c.street);
                    vec![(bi, street, crate::urban::parcels::continuous_frontage(&block_contacts[bi]))]
                })
                .unwrap_or_default()
        } else {
            vec![]
        };
        if !fallback.is_empty() && d.reasons.last().is_some_and(|r| r.starts_with("No suitably sized")) {
            d.reasons.pop();
            warnings.push(warnings::isolated_farm_reserve());
        }
        for &(bi, street, front) in &fallback {
            used.insert(bi);
            if layout.blocks[bi].kind == "block" {
                layout.blocks[bi].kind = "reserve:programme".into();
            }
            reservations.push(Reservation {
                id: format!("{}/reserve/{}/{}", layout.key, d.function, bi),
                demand_id: d.id.clone(),
                block: bi,
                shape: layout.blocks[bi].shape.clone(),
                street,
                frontage: front,
            });
        }
        if picks.is_empty() {
        } else if d.sites > 0 && picks.len() < d.sites {
            d.reasons.push(format!(
                "Only {} of {} sites reserved before subdivision",
                picks.len(),
                d.sites
            ));
        } else if !isolated && d.sites == 0 && reserved_capacity + 0.01 < d.requested {
            d.reasons.push("Accessible reserved sites do not cover the indicative land capacity; built capacity remains unverified".into());
        }
    }
    reservations
}
