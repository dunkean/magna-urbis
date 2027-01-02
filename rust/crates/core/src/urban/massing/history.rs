//! What time does to a street. Houses of one row are often put up together
//! (one builder, one decade: the same walls, roof and eaves), then one of them
//! is rebuilt, another gains a lower end. The draws a
//! campaign shares come from its own seed, everything else from the lot's.
use super::*;
use crate::urban::forms::kit::HouseKit;

/// Share of a campaign's houses rebuilt since, on their own.
const REBUILT: f64 = 0.16;
/// Length of street one campaign may cover (m).
const CAMPAIGN_M: f64 = 26.0;

/// Seed of the building campaign of a lot of `block` whose frontage is `fronts`:
/// the lots of one block that front the same stretch of street share it.
pub(in crate::urban) fn campaign(block: &str, fronts: &[[Point; 2]]) -> String {
    fronts.first().map_or_else(String::new, |[a, b]| {
        let cell = |p: f64, q: f64| ((p + q) / 2.0 / CAMPAIGN_M).floor() as i64;
        format!("{block}:{}:{}", cell(a.x, b.x), cell(a.y, b.y))
    })
}

pub(super) struct History<'a> {
    /// Seed of the draws the whole campaign shares (the lot's own when it stands alone).
    pub(super) seed: &'a str,
    /// Built with its neighbours and still like them.
    pub(super) together: bool,
    /// Storey height against the town's usual one.
    pub(super) storey: f64,
}

/// History of an ordinary home; any other building stands alone, at the town's measures.
pub(super) fn of<'a>(m: &Input<'a>, kit: &HouseKit, home: bool) -> History<'a> {
    let alone = History { seed: m.seed, together: false, storey: 1.0 };
    if !home {
        return alone;
    }
    let together = !m.campaign.is_empty()
        && Rng::new(m.campaign).fork("campaign").chance(kit.together)
        && !Rng::new(m.seed).fork("rebuilt").chance(REBUILT)
        // A house drawn again by hand leaves the row it was built with.
        && super::super::edits::household_seed(m.seed) == m.seed;
    let seed = if together { m.campaign } else { m.seed };
    let mut r = Rng::new(seed).fork("history");
    History { seed, together, storey: r.range(0.93, 1.05) }
}

/// Roof cover of a home: the town's, or one of the kit's others by the means of its household.
pub(super) fn cover(own: &'static str, kit: &'static HouseKit, storeys: u32, wealth: f64, rng: &mut Rng) -> &'static str {
    let mut x = rng.float();
    for c in kit.covers.iter().filter(|c| c.over == own && storeys <= c.storeys && (c.wealth[0]..=c.wealth[1]).contains(&wealth)) {
        if x < c.share {
            return c.cover.as_str();
        }
        x -= c.share;
    }
    own
}
