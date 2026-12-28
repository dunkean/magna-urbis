//! One table per kind of building: which rooms, what share of the floor, how large, where, and beside what. The cutting,
//! the doors and the checks are the same for all of them, so a new kind of building is a new table.
use crate::Use::{self, *};

/// Where a room goes when the building has several bodies.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Spot {
    /// On the street, with the front door.
    Front,
    /// Service: behind, but joined to the front.
    Near,
    /// In a wing, when there is one.
    Far,
    /// Where there is most room left.
    Wide,
}
use Spot::*;

/// A room of the list. It exists from `from` m² of floor (stairs left out), with this chance; `must`: no plan without it.
pub struct Ask {
    pub kind: Use,
    pub share: f64,
    /// Floor wished, at least and at most (m²).
    pub size: (f64, f64),
    pub from: f64,
    pub chance: f64,
    pub must: bool,
    pub spot: Spot,
}
const fn must(kind: Use, share: f64, lo: f64, hi: f64, spot: Spot) -> Ask {
    Ask { kind, share, size: (lo, hi), from: 0.0, chance: 1.0, must: true, spot }
}
const fn may(kind: Use, share: f64, lo: f64, hi: f64, spot: Spot, from: f64, chance: f64) -> Ask {
    Ask { kind, share, size: (lo, hi), from, chance, must: false, spot }
}

pub struct Recipe {
    pub name: &'static str,
    /// The room everything else is measured against, and the largest another room may be beside it.
    pub lead: Use,
    pub ratio: f64,
    pub ground: &'static [Ask],
    /// Floor left over on the ground: lodgings, or stores.
    pub lodges: bool,
    /// Upstairs, before the chambers.
    pub first: &'static [Ask],
    /// Rooms that want a door between them, and how much.
    pub near: &'static [(Use, Use, f64)],
    /// What stands apart in the yard.
    pub apart: Use,
    /// Who sleeps under the roof: the family in a small house, servants or apprentices elsewhere.
    pub servants: bool,
    /// The stairs climb out of the leading room, without a passage, up to this floor area (m²).
    pub open: f64,
}

const INN: Recipe = Recipe {
    name: "inn",
    lead: Hall,
    ratio: 0.6,
    ground: &[
        must(Hall, 0.30, 24.0, 68.0, Front),
        must(Kitchen, 0.13, 9.0, 24.0, Near),
        must(Store, 0.06, 4.0, 11.0, Near),
        must(Privy, 0.02, 1.8, 3.2, Far),
        may(Buttery, 0.055, 4.0, 9.0, Front, 45.0, 1.0),
        may(Stable, 0.18, 45.0, 85.0, Wide, 230.0, 1.0),
        may(Gateway, 0.06, 20.0, 30.0, Wide, 230.0, 1.0),
        may(Tack, 0.02, 4.0, 8.0, Wide, 230.0, 1.0),
        may(Parlour, 0.10, 10.0, 15.0, Front, 85.0, 0.85),
        may(Host, 0.08, 9.5, 13.0, Near, 115.0, 0.9),
        may(Brewhouse, 0.09, 13.0, 28.0, Far, 165.0, 1.0),
        may(Parlour, 0.06, 12.0, 17.0, Near, 270.0, 1.0),
        may(Privy, 0.01, 1.8, 3.0, Far, 200.0, 1.0),
    ],
    lodges: true,
    first: &[may(Dormitory, 0.2, 22.0, 32.0, Front, 120.0, 0.8), may(Closet, 0.03, 3.0, 5.0, Front, 60.0, 0.9), may(Privy, 0.02, 1.8, 3.0, Front, 40.0, 1.0)],
    near: &[(Hall, Kitchen, 6.0), (Hall, Buttery, 5.0), (Kitchen, Store, 4.0), (Hall, Parlour, 2.0), (Stable, Tack, 3.0)],
    apart: Brewhouse,
    servants: true,
    open: 60.0,
};
const TAVERN: Recipe = Recipe {
    name: "tavern",
    lead: Hall,
    ratio: 0.6,
    ground: &[
        must(Hall, 0.42, 22.0, 62.0, Front),
        must(Kitchen, 0.15, 8.0, 20.0, Near),
        must(Store, 0.07, 4.0, 12.0, Near),
        must(Privy, 0.02, 1.8, 3.2, Far),
        may(Buttery, 0.07, 4.0, 9.0, Front, 45.0, 1.0),
        may(Parlour, 0.11, 9.5, 14.0, Front, 75.0, 0.8),
        may(Brewhouse, 0.13, 13.0, 26.0, Far, 115.0, 1.0),
        may(Host, 0.09, 9.5, 13.0, Near, 135.0, 0.8),
    ],
    lodges: false,
    first: &[may(Host, 0.18, 12.0, 17.0, Front, 0.0, 1.0), may(Closet, 0.04, 2.5, 5.0, Front, 55.0, 0.8), may(Privy, 0.03, 1.8, 3.0, Front, 40.0, 1.0)],
    near: &[(Hall, Kitchen, 6.0), (Hall, Buttery, 6.0), (Kitchen, Store, 4.0), (Hall, Parlour, 2.0)],
    apart: Brewhouse,
    servants: true,
    open: 70.0,
};
const HOUSE: Recipe = Recipe {
    name: "house",
    lead: Hall,
    ratio: 0.8,
    ground: &[
        must(Hall, 0.46, 12.0, 34.0, Front),
        may(Kitchen, 0.21, 7.0, 16.0, Near, 34.0, 1.0),
        may(Store, 0.10, 2.8, 8.0, Near, 28.0, 1.0),
        may(Privy, 0.03, 1.5, 2.5, Far, 26.0, 0.8),
        may(Buttery, 0.07, 3.0, 6.0, Near, 55.0, 0.7),
        may(Parlour, 0.16, 9.0, 14.0, Front, 80.0, 0.8),
        may(Workshop, 0.18, 10.0, 18.0, Far, 90.0, 0.5),
        may(Servants, 0.09, 7.0, 11.0, Far, 120.0, 0.8),
    ],
    lodges: false,
    first: &[may(Closet, 0.05, 2.0, 5.0, Front, 40.0, 0.8), may(Privy, 0.03, 1.5, 2.5, Front, 60.0, 0.7)],
    near: &[(Hall, Kitchen, 6.0), (Kitchen, Store, 4.0), (Kitchen, Buttery, 2.0), (Hall, Parlour, 3.0)],
    apart: Store,
    servants: false,
    open: 95.0,
};
const SHOP: Recipe = Recipe {
    name: "shop",
    lead: Shop,
    ratio: 1.0,
    ground: &[
        must(Shop, 0.34, 10.0, 42.0, Front),
        may(Hall, 0.30, 11.0, 26.0, Near, 32.0, 1.0),
        may(Kitchen, 0.17, 7.0, 14.0, Near, 48.0, 1.0),
        may(Store, 0.13, 3.0, 14.0, Near, 22.0, 1.0),
        may(Privy, 0.03, 1.5, 2.5, Far, 26.0, 0.8),
        may(Workshop, 0.18, 10.0, 20.0, Far, 80.0, 0.7),
        may(Closet, 0.06, 4.0, 7.0, Near, 95.0, 0.8),
    ],
    lodges: false,
    first: &[may(Parlour, 0.22, 15.0, 26.0, Front, 60.0, 0.85), may(Closet, 0.05, 2.0, 5.0, Front, 40.0, 0.8), may(Privy, 0.03, 1.5, 2.5, Front, 60.0, 0.7)],
    near: &[(Shop, Hall, 5.0), (Shop, Store, 5.0), (Hall, Kitchen, 5.0), (Shop, Workshop, 4.0)],
    apart: Store,
    servants: true,
    open: 80.0,
};
const CRAFT: Recipe = Recipe {
    name: "craft",
    lead: Workshop,
    ratio: 0.9,
    ground: &[
        must(Workshop, 0.50, 14.0, 70.0, Front),
        must(Store, 0.13, 4.0, 20.0, Near),
        may(Hall, 0.22, 11.0, 22.0, Near, 48.0, 1.0),
        may(Kitchen, 0.12, 7.0, 13.0, Near, 70.0, 0.9),
        may(Privy, 0.03, 1.5, 2.5, Far, 26.0, 0.8),
        may(Shop, 0.12, 8.0, 14.0, Front, 85.0, 0.6),
    ],
    lodges: false,
    first: &[may(Parlour, 0.22, 15.0, 26.0, Front, 60.0, 0.85), may(Closet, 0.05, 2.0, 5.0, Front, 40.0, 0.8), may(Privy, 0.03, 1.5, 2.5, Front, 60.0, 0.7)],
    near: &[(Workshop, Store, 6.0), (Workshop, Shop, 5.0), (Hall, Kitchen, 5.0), (Workshop, Hall, 2.0)],
    apart: Store,
    servants: true,
    open: 80.0,
};
const MANSION: Recipe = Recipe {
    name: "mansion",
    lead: Hall,
    ratio: 0.6,
    ground: &[
        must(Hall, 0.26, 26.0, 72.0, Front),
        must(Kitchen, 0.12, 11.0, 28.0, Near),
        must(Store, 0.05, 4.0, 12.0, Near),
        must(Privy, 0.02, 1.8, 3.2, Far),
        must(Buttery, 0.05, 4.0, 10.0, Near),
        may(Parlour, 0.11, 13.0, 24.0, Front, 70.0, 1.0),
        may(Closet, 0.04, 5.0, 7.0, Front, 100.0, 0.8),
        may(Servants, 0.08, 9.0, 18.0, Far, 120.0, 1.0),
        may(Parlour, 0.09, 13.0, 20.0, Front, 190.0, 0.9),
        may(Stable, 0.14, 25.0, 60.0, Wide, 230.0, 1.0),
        may(Host, 0.06, 10.0, 15.0, Far, 250.0, 1.0),
    ],
    lodges: true,
    first: &[may(Host, 0.2, 18.0, 30.0, Front, 0.0, 1.0), may(Closet, 0.04, 3.0, 7.0, Front, 50.0, 1.0), may(Privy, 0.02, 1.8, 3.0, Front, 40.0, 1.0)],
    near: &[(Hall, Buttery, 5.0), (Hall, Parlour, 5.0), (Kitchen, Buttery, 3.0), (Kitchen, Store, 4.0), (Parlour, Closet, 3.0)],
    apart: Store,
    servants: true,
    open: 0.0,
};
const FARM: Recipe = Recipe {
    name: "farm",
    lead: Hall,
    ratio: 1.0,
    ground: &[
        must(Hall, 0.36, 14.0, 34.0, Front),
        may(Kitchen, 0.16, 7.0, 16.0, Near, 50.0, 1.0),
        must(Store, 0.11, 3.0, 14.0, Near),
        may(Buttery, 0.08, 3.5, 8.0, Near, 45.0, 0.9),
        may(Privy, 0.02, 1.5, 2.5, Far, 26.0, 0.7),
        may(Stable, 0.28, 16.0, 60.0, Wide, 75.0, 0.8),
        may(Chamber, 0.12, 8.0, 14.0, Far, 60.0, 0.8),
    ],
    lodges: false,
    first: &[may(Closet, 0.05, 2.0, 5.0, Front, 50.0, 0.7)],
    near: &[(Hall, Kitchen, 6.0), (Kitchen, Buttery, 4.0), (Kitchen, Store, 3.0)],
    apart: Stable,
    servants: false,
    open: 120.0,
};

/// The table of a role of the town, `None` for a building without one yet. `area`: its floor on the ground (m²).
pub fn of(role: &str, area: f64) -> Option<&'static Recipe> {
    if let Some((family, _)) = crate::families::of(role) {
        return match family {
            "inn" => Some(&INN),
            "tavern" => Some(&TAVERN),
            "mansion" if area > 130.0 => Some(&MANSION),
            "house" | "mansion" => Some(&HOUSE),
            "farm" => Some(&FARM),
            "shop" => Some(&SHOP),
            "craft" => Some(&CRAFT),
            _ => None,
        };
    }
    let has = |names: &[&str]| names.iter().any(|n| role.contains(n));
    Some(if has(&["inn"]) {
        &INN
    } else if has(&["tavern", "alehouse"]) {
        &TAVERN
    } else if has(&["mansion"]) && area > 130.0 {
        &MANSION
    } else if has(&["dwelling.farm"]) {
        &FARM
    } else if has(&["dwelling.shop", "tenement", "insula"]) {
        &SHOP
    } else if role.starts_with("craft.") {
        &CRAFT
    } else if role.starts_with("dwelling.") {
        &HOUSE
    } else {
        return None;
    })
}
