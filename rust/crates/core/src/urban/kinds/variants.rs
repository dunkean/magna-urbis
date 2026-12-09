use super::LayoutConfig;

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
