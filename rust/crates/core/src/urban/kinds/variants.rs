use super::{Layout, LayoutConfig, Point, dist, g};

pub(in crate::urban) fn is_variant(form: &str) -> bool {
    matches!(
        form,
        "garrison-fort"
            | "castle-village"
            | "monastic-village"
            | "caravanserai"
            | "caravan-hamlet"
            | "mill-hamlet"
            | "landing-hamlet"
            | "market-village"
    )
}

pub(super) fn configure(original: &LayoutConfig, population: u32) -> Option<LayoutConfig> {
    let variant = original.settlement_form.as_str();
    let roles: &[(&str, u32)] = match variant {
        "garrison-fort" | "caravanserai" => {
            let mut cfg = original.clone();
            cfg.settlement_form = "single".into();
            cfg.programme.intent = "activity".into();
            cfg.programme.template = if variant == "garrison-fort" {
                "garrison_fort"
            } else {
                "caravan_waystation"
            }
            .into();
            cfg.fortification = "none".into();
            cfg.fortification_style = "auto".into();
            cfg.old_enclosure_citadel = false;
            cfg.power_high_ground = false;
            cfg.suburbs = "none".into();
            cfg.hillside_groups = 0;
            if cfg.footprint.mechanism == "legacy" {
                cfg.footprint.mechanism = "auto".into();
            }
            cfg.programme.counts.clear();
            return Some(cfg);
        }
        "castle-village" => &[
            ("defence.castle", 1),
            ("defence.keep", 0),
            ("defence.kasbah", 0),
        ],
        "monastic-village" => &[
            ("worship.monastery", 1),
            ("storage.barn", 1),
            ("worship.cathedral", 0),
        ],
        "caravan-hamlet" => &[("commerce.caravanserai", 1)],
        "mill-hamlet" => &[("craft.mill", 1)],
        "landing-hamlet" => &[("commerce.market", 1), ("commerce.warehouse", 1)],
        "market-village" => &[("commerce.market", 1)],
        _ => return None,
    };
    let mut cfg = original.clone();
    if variant == "castle-village" {
        cfg.old_enclosure_citadel = true;
    }
    cfg.settlement_form = if variant.ends_with("-hamlet") && population < 150 {
        "hamlet"
    } else {
        "nucleated-village"
    }
    .into();
    cfg.programme.intent = "settlement".into();
    cfg.programme.template.clear();
    cfg.programme.count_mode = "force".into();
    cfg.programme
        .counts
        .extend(roles.iter().map(|(role, count)| ((*role).into(), *count)));
    Some(cfg)
}

/// A garrison has one yard with internal circulation. Add its perimeter after
/// the yard has been allocated, so town-wall access rules cannot cut off its frontage.
pub(in crate::urban) fn finish_garrison(layout: &mut Layout) {
    use super::super::{Enclosure, activities::GARRISON_FORT};
    let Some(programme) = layout
        .programme
        .as_ref()
        .filter(|p| p.context.template == GARRISON_FORT)
    else {
        return;
    };
    let Some(reservation) = programme.reservations.iter().find(|r| {
        programme
            .demands
            .iter()
            .any(|d| d.id == r.demand_id && d.role == "craft.activity")
    }) else {
        return;
    };
    let mut path = reservation.shape.outer.clone();
    if path.len() < 3 {
        return;
    }
    if path.first() != path.last() {
        path.push(path[0]);
    }
    let approach = layout
        .streets
        .get(reservation.street)
        .and_then(|s| s.path.last())
        .copied();
    let gates = approach
        .and_then(|front| {
            path.windows(2)
                .map(|pair| Point {
                    x: (pair[0].x + pair[1].x) * 0.5,
                    y: (pair[0].y + pair[1].y) * 0.5,
                })
                .min_by(|a, b| dist(*a, front).total_cmp(&dist(*b, front)))
        })
        .into_iter()
        .collect();
    let center = g::centroid(&reservation.shape);
    let towers = [(-1., -1.), (1., -1.), (1., 1.), (-1., 1.)]
        .into_iter()
        .filter_map(|(x, y)| {
            path[..path.len() - 1].iter().copied().max_by(|a, b| {
                let score = |p: Point| (p.x - center.x) * x + (p.y - center.y) * y;
                score(*a).total_cmp(&score(*b))
            })
        })
        .collect();
    layout.enclosures.push(Enclosure {
        path,
        gates,
        towers,
        kind: "wall".into(),
        style: "curtain".into(),
        material: "stone".into(),
        purpose: "castle".into(),
        curtain_width_m: 2.5,
        height_m: 7.0,
        ..Default::default()
    });
}
