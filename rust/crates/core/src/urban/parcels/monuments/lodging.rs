//! Additional roadside and urban lodgings. A declined draw leaves the original
//! coaching court, fortified khan or plain local court to its own generator.
//! Only a whole precinct participates: a clipped lot could sever the lane.
use super::super::lot_envelopes::rect_within;
use super::{Brief, Site, utility};
use crate::rng::Rng;
use crate::urban::Shape;

#[cfg(test)]
mod tests;

fn whole(x: &Site, width: f64, depth: f64, front: f64) -> bool {
    rect_within(
        &Shape { outer: x.b.to_vec(), holes: vec![] },
        x.at(x.mid() - width * 0.5, front),
        x.f.u,
        x.f.n,
        width,
        depth,
    )
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Inn {
    Coaching,
    Side,
    Relay,
    Return,
}

fn inn_plan(q: &Brief, rng: &Rng) -> Inn {
    // Tight urban fabrics and courtyard traditions favour enclosed yards.
    // On the road, leave room for a team to pull out beside the stable.
    let enclosed = q.zone == "core" || matches!(q.family, "persian" | "maghreb" | "chinese");
    let weights = if enclosed {
        [31, 24, 18, 27]
    } else if q.wealth < 0.4 {
        [19, 30, 30, 21]
    } else {
        [25, 25, 25, 25]
    };
    let i = rng.fork("inn/parti").weighted_index(&weights).unwrap();
    [Inn::Coaching, Inn::Side, Inn::Relay, Inn::Return][i]
}

pub(super) fn inn(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    let (a, b, front, back) = utility::edges(x);
    let w = (b - a).min(34.0);
    let d = (back - front).min(1.5 * w).min(42.0);
    if w < 21.0 || d < 23.0 {
        return false;
    }
    let plan = inn_plan(q, rng);
    if plan == Inn::Coaching || !whole(x, w, d, front) {
        return false;
    }
    // Preserve the single orientation draw used by utility::inn. The spans
    // use a different stream so a dimension change cannot alter the parti.
    let mut draw = rng.clone();
    let left = draw.chance(0.5);
    let mut sizes = rng.fork("inn/spans");
    let hall = (d * sizes.range(0.27, 0.32)).clamp(7.0, 10.0);
    let wing = (w * sizes.range(0.26, 0.32)).clamp(6.0, 9.0);
    let stable = (w * 0.23).clamp(5.0, 7.0);
    let lane = (w * 0.16).clamp(3.6, 5.0);
    let a = x.mid() - w * 0.5;
    let b = a + w;
    let ok = utility::laid(x, |x| {
        let mut range = |s: f64, end: f64, t: f64, rear: f64, label| {
            let (lo, hi) = if left { (a + s, a + end) } else { (b - end, b - s) };
            x.rect(lo, hi, front + t, front + rear, label)
        };
        match plan {
            // C-shaped inn: team enters at the end of the hall. The rear
            // stable stops short of the lane, keeping a second exit.
            Inn::Side => {
                range(0.0, w - lane, 0.0, hall, "inn-front")
                    && range(0.0, wing, hall, d - stable, "inn-range")
                    && range(0.0, w - lane, d - stable, d, "stable-range")
            }
            // Road relay: a detached stable faces the long lodging wing
            // across a through yard. Both have a direct side on that yard.
            Inn::Relay => {
                range(0.0, w - stable - lane, 0.0, hall, "inn-front")
                    && range(0.0, wing, hall, d, "inn-range")
                    && range(w - stable, w, 0.0, d * 0.85, "stable-range")
            }
            // U-shaped lodging. A short stable closes the fourth side,
            // leaving an open street throat and a service gap at the rear.
            Inn::Return => {
                let rear = d - (d * 0.25).clamp(6.0, 9.0);
                range(0.0, w - stable - lane, 0.0, hall, "inn-front")
                    && range(0.0, wing, hall, rear, "inn-range")
                    && range(0.0, w, rear, d, "inn-range")
                    && range(w - stable, w, 0.0, rear - lane, "stable-range")
            }
            Inn::Coaching => unreachable!(),
        }
    });
    if ok {
        *rng = draw;
    }
    ok
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Khan {
    Traditional,
    Forecourt,
    Service,
    Double,
}

fn khan_plan(q: &Brief, depth: f64, rng: &Rng) -> Khan {
    let town = q.is("commerce.funduq") || q.zone == "core";
    let weights = [
        if town { 4 } else { 3 },
        if town { 4 } else { 3 },
        if depth >= 35.0 { if town { 2 } else { 4 } } else { 0 },
        if depth >= 59.0 && !town { 4 } else { 0 },
    ];
    let i = rng.fork("khan/parti").weighted_index(&weights).unwrap();
    [Khan::Traditional, Khan::Forecourt, Khan::Service, Khan::Double][i]
}

/// The strong gate *flanks* the opening. The street, main yard and service
/// yard share a straight 4 m passage. In Persia it ends at the rear iwan.
/// Local courts outside these families retain plain ranges and no towers.
pub(super) fn khan(x: &mut Site, q: &Brief, rng: &Rng) -> bool {
    let w = (x.width() - 1.0).min(54.0);
    let d = (x.depth() - 1.0).min(70.0);
    if w < 23.0 || d < 23.0 {
        return false;
    }
    let plan = khan_plan(q, d, rng);
    let c = x.ta + 0.5;
    if plan == Khan::Traditional || !whole(x, w, d, c) {
        return false;
    }
    let persian = q.family == "persian";
    let fortified = persian || q.family == "maghreb";
    let label = if fortified { "khan-range" } else { "range" };
    let m = x.mid();
    let (a, b, e) = (m - w * 0.5, m + w * 0.5, c + d);
    let r = (w.min(d) * 0.18).clamp(4.5, 7.5);
    let (l, h) = (a + r, b - r);
    let (f, t) = (c + r, e - r);
    utility::laid(x, |x| {
        // The forecourt has a pair of flanking towers on the road only.
        // On a through site the rear corners anchor the animal enclosure.
        let towered_back = fortified && plan != Khan::Forecourt;
        if fortified {
            for s in [a, h] {
                for y in [c, t] {
                    if y == t && !towered_back {
                        continue;
                    }
                    let ok = if persian {
                        x.disk(s + r * 0.5, y + r * 0.5, r * 0.5, "khan-tower")
                    } else {
                        x.rect(s, s + r, y, y + r, "khan-tower")
                    };
                    if !ok {
                        return false;
                    }
                }
            }
        }
        let (g0, g1) = if fortified { (l, h) } else { (a, b) };
        let (b0, b1) = if towered_back { (l, h) } else { (a, b) };
        let gate_start = if fortified && m - 2.0 - g0 >= 10.0 { m - 7.5 } else { g0 };
        if (gate_start > g0 && !x.rect(g0, gate_start, c, f, label))
            || !x.rect(gate_start, m - 2.0, c, f, if fortified { "khan-gate" } else { label })
            || !x.rect(m + 2.0, g1, c, f, label)
        {
            return false;
        }
        if persian {
            if !x.rect(b0, m - 2.5, t, e, label)
                || !x.rect(m - 2.5, m + 2.5, t, e, "iwan")
                || !x.rect(m + 2.5, b1, t, e, label)
            {
                return false;
            }
        } else if !x.rect(b0, b1, t, e, label) {
            return false;
        }

        if plan == Khan::Forecourt {
            // A forecourt open laterally at the street, then two long
            // guest wings set back an equal distance from the entrance.
            let setback = ((t - f) * 0.25).clamp(3.5, 7.0);
            return x.rect(a, l, f + setback, t, label) && x.rect(h, b, f + setback, t, label);
        }
        let divider = if plan == Khan::Double { (f + t - r) * 0.5 } else { t - (d * 0.22).clamp(7.0, 12.0) - r };
        // A low stable faces the animal yard. Only a full second court
        // continues the outer galleries past the cross range.
        let side_end = if plan == Khan::Double { t } else { divider + r };
        x.rect(a, l, f, side_end, label)
            && x.rect(h, b, f, side_end, label)
            && x.rect(l, m - 2.0, divider, divider + r, label)
            && x.rect(m + 2.0, h, divider, divider + r, label)
            && (plan != Khan::Service || x.rect(h, b, divider + r, t, "stable-range"))
    })
}
