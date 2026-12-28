//! Exact names shared by the card, roof removal and planner. Site parts use the raw catalogue
//! name, sometimes qualified with "rural.". Look up full roles first (notably dwelling.platform).
use std::{collections::HashMap, sync::LazyLock};

type Group = HashMap<&'static str, Vec<&'static str>>;
type Family = (&'static str, bool);
static INDEX: LazyLock<HashMap<&'static str, Family>> = LazyLock::new(|| {
    let groups: HashMap<&str, Group> = serde_json::from_str(include_str!("families.json")).expect("interior families");
    let mut index = HashMap::new();
    for (group, families) in groups {
        for (family, roles) in families {
            for role in roles {
                assert!(index.insert(role, (family, group == "sites")).is_none(), "duplicate role {role}");
            }
        }
    }
    index
});

/// The family and whether the plan describes the grounds themselves.
pub fn of(role: &str) -> Option<Family> {
    let tail = role.rsplit('.').next()?;
    if matches!(tail, "ruin" | "abandoned") {
        return Some(("ruin", true));
    }
    INDEX.get(role).or_else(|| INDEX.get(role.strip_prefix("rural.")?)).or_else(|| INDEX.get(tail)).copied().or_else(|| {
        if tail.ends_with("kiln") {
            Some(("kiln", true))
        } else if role.starts_with("open.") {
            Some(("common", true))
        } else if role.starts_with("funerary.") {
            Some(("tomb", false))
        } else {
            None
        }
    })
}
