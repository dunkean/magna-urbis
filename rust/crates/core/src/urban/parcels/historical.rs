//! One extra house on a broad, already served frontage. Both sides of
//! the split must still pass the original cadastral tests. The additional
//! lot must also admit a house of the later culture.
use super::contacts::{Front, boundary_contacts, street_runs, support_spans};
use super::cut_geometry::{dot, half, length, sub, unit};
use super::identity::parcel;
use super::qualification::seat;
use super::{compact_fallback, lot_envelopes, tidy};
use crate::urban::{Layout, Parcel, Shape, culture, geometry as g};
use culture::UrbanAdmissibility;

pub(in crate::urban) const INFILL: &str = "growth-frontage-infill";

fn child(
    parent: &Parcel,
    shape: Shape,
    fronts: &[Front],
    l: &Layout,
    floor: f64,
    primary: &UrbanAdmissibility,
    fallback: Option<&UrbanAdmissibility>,
) -> Option<Parcel> {
    if !g::simple(&shape) || tidy::solidity(&shape) < floor {
        return None;
    }
    let contacts = boundary_contacts(&shape, fronts);
    let spans = support_spans(&contacts);
    let mut p = parcel(shape, parent.block, parent.axis, fronts, "plot");
    p.family.clone_from(&parent.family);
    for rule in std::iter::once(primary).chain(fallback) {
        if g::area(&p.shape) < rule.min_area {
            continue;
        }
        seat(&mut p, &contacts, &spans, rule, false, l);
        if p.access.as_ref().is_none_or(|a| a.kind != "public") {
            continue;
        }
        p.envelope = lot_envelopes::parcel_envelope(&p, rule.min_frontage, rule.min_depth, rule.min_access_width);
        if p.envelope.is_some() {
            return Some(p);
        }
    }
    None
}

fn admits_incoming(l: &Layout, p: &Parcel, culture: &str) -> bool {
    let Some(mapping) = culture::parcel_mapping(l, p, culture, "domestic") else {
        return false;
    };
    let period = l.programme.as_ref().map_or("any", |pr| pr.context.period.as_str());
    let fits = |a: &UrbanAdmissibility| {
        g::area(&p.shape) >= a.min_area
            && p.access
                .as_ref()
                .is_some_and(|access| access.front_length >= a.min_frontage)
            && lot_envelopes::has_parcel_envelope(p, a.min_frontage, a.min_depth, a.min_access_width)
    };
    fits(&mapping.admissibility)
        || compact_fallback(&mapping.architecture_pack, period, &mapping.admissibility)
            .as_ref()
            .is_some_and(fits)
}

fn split(
    l: &Layout,
    parent: &Parcel,
    fronts: &[Front],
    culture: &str,
    floor: f64,
    primary: &UrbanAdmissibility,
    fallback: Option<&UrbanAdmissibility>,
) -> Option<(Parcel, Parcel)> {
    let witness = parent.envelope.as_ref()?;
    // Use the entire frontage even if a junction split its street into
    // short segments. Disconnected contacts cannot justify a split.
    let contacts = boundary_contacts(&parent.shape, fronts);
    let runs = street_runs(&contacts);
    let run = runs.iter().find(|r| r.iter().all(|f| !f.shared && !f.gate))?;
    let a = run.first()?.a;
    let delta = sub(run.last()?.b, a);
    let width = length(delta);
    if width < 2. * fallback.unwrap_or(primary).min_frontage {
        return None;
    }
    let axis = unit(delta);
    let at = dot(a, axis) + width * 0.5;
    let held = dot(g::centroid(witness), axis) <= at;
    let cut = |below| {
        let mut pieces = half(&parent.shape, axis, at, below);
        if pieces.len() != 1 {
            return None;
        }
        child(parent, pieces.pop()?, fronts, l, floor, primary, fallback)
    };
    let mut retained = cut(held)?;
    let mut new = cut(!held)?;
    let area = g::area(&parent.shape);
    if (g::area(&retained.shape) + g::area(&new.shape) - area).abs() > 1e-6 * area || !admits_incoming(l, &new, culture)
    {
        return None;
    }
    // Preserve the birth identity on the side of the original witness.
    // Only the new sibling can take the incoming architecture.
    retained.id.clone_from(&parent.id);
    retained.parent_ids.clone_from(&parent.parent_ids);
    retained.provenance.push("growth-retained-frontage".into());
    new.parent_ids = vec![parent.id.clone()];
    new.provenance.push(INFILL.into());
    Some((retained, new))
}

pub(super) fn split_frontages(
    lots: &mut Vec<Parcel>,
    l: &Layout,
    fronts: &[Front],
    culture: &str,
    floor: f64,
    primary: &UrbanAdmissibility,
    fallback: Option<&UrbanAdmissibility>,
) {
    let mut candidates: Vec<_> = lots
        .iter()
        .enumerate()
        .filter_map(|(i, p)| {
            let f = p.access.as_ref()?;
            (p.use_kind == "plot"
                && f.kind == "public"
                && f.front_length >= 8.
                && !matches!(p.family.as_str(), "courtyard" | "compound")
                && p.shape.holes.is_empty()
                && p.envelope.is_some())
            .then_some((i, f.front_length))
        })
        .collect();
    candidates.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
    // A block keeps its character. Test the broadest frontages first
    // and add at most one dwelling per eight lots, rounded up.
    let mut budget = lots.len().div_ceil(8);
    for (i, _) in candidates {
        if let Some((old, new)) = split(l, &lots[i], fronts, culture, floor, primary, fallback) {
            lots[i] = old;
            lots.push(new);
            budget -= 1;
            if budget == 0 {
                break;
            }
        }
    }
}
