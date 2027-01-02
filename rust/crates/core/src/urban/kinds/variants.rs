use super::{LayoutConfig, precinct};
use crate::urban::functions;

pub(in crate::urban) fn is_variant(form: &str) -> bool {
    matches!(
        form,
        "garrison-fort"
            | "castle-village"
            | "monastic-village"
            | "caravanserai"
            | "caravan-village"
            | "caravan-hamlet"
            | "mill-hamlet"
            | "landing-hamlet"
            | "market-village"
    )
}

pub(super) fn configure(original: &LayoutConfig, population: u32) -> Option<LayoutConfig> {
    let variant = original.settlement_form.as_str();
    // The place of power of a castle village is the one its people builds: a castle, a kasbah, a hill fort; no second one beside it.
    let hold = functions::equivalent("defence.castle", &original.culture);
    let castles: Vec<(&str, u32)> = functions::built_for("hold").filter(|role| *role != hold).map(|role| (role, 0)).chain([(hold, 1)]).collect();
    let roles: &[(&str, u32)] = match variant {
        "garrison-fort" | "caravanserai" => {
            let mut cfg = original.clone();
            cfg.settlement_form = "single".into();
            cfg.programme.intent = "activity".into();
            cfg.programme.template = if variant == "garrison-fort" {
                "garrison_fort"
            } else {
                super::super::activities::CARAVAN_PRECINCT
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
        "castle-village" => &castles,
        "monastic-village" => &[(precinct::ABBEY, 1), (functions::equivalent("worship.cathedral", &original.culture), 0)],
        "caravan-village" => &[(precinct::KHAN, 1)],
        "caravan-hamlet" => &[(precinct::INN, 1)],
        "mill-hamlet" => &[("craft.mill", 1)],
        "landing-hamlet" => &[(precinct::HALL, 1), ("commerce.warehouse", 1)],
        "market-village" => &[(precinct::HALL, 1)],
        _ => return None,
    };
    let mut cfg = original.clone();
    if variant == "castle-village" {
        cfg.old_enclosure_citadel = true;
    }
    cfg.settlement_form = if variant != "castle-village" && population < 150 {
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
