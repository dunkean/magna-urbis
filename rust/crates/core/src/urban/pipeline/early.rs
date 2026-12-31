//! The plan offered while its town is still being finished (`urban::with_early_plan`): the city preview
//! draws the streets, blocks and walls some seconds before the layout is returned. The receiver only
//! reads the plan. No preview geometry is built without a receiver.
use std::cell::RefCell;

use super::ladders::{HOUSED_BELOW, housable_share};
use super::plan::Attempt;
use crate::urban::{Layout, profiles};

type Receiver = Box<dyn FnOnce(&Layout)>;

thread_local! {
    static RECEIVER: RefCell<Option<Receiver>> = const { RefCell::new(None) };
}

/// Runs `lay_out`; the first drawing on this thread goes to `receiver`, at most once.
pub(in crate::urban) fn with_receiver<R>(receiver: impl FnOnce(&Layout) + 'static, lay_out: impl FnOnce() -> R) -> R {
    struct Clear;
    impl Drop for Clear {
        fn drop(&mut self) {
            RECEIVER.set(None);
        }
    }
    let _clear = Clear;
    RECEIVER.set(Some(Box::new(receiver)));
    lay_out()
}

/// Take before drawing so later capacity attempts never redraw the preview.
pub(in crate::urban) fn draft(key: &str, draw: impl FnOnce() -> Layout) {
    if key == "main" && let Some(receiver) = RECEIVER.take() {
        receiver(&draw());
    }
}

/// Other layouts may still offer their settled plan.
pub(super) fn offer(at: &Attempt<'_, '_>, layout: &Layout) {
    if RECEIVER.with_borrow(Option::is_none) || !settled(at, layout) {
        return;
    }
    if let Some(receiver) = RECEIVER.take() {
        receiver(layout);
    }
}

/// The town's own strict rung, on ground that houses it (`ladders::relax_slopes` then stops there), large
/// enough to skip the household ladder. Edited towns and stilt towns run their finish on other drawings.
fn settled(at: &Attempt<'_, '_>, layout: &Layout) -> bool {
    let (town, config) = (at.town, at.config);
    town.site.population >= HOUSED_BELOW
        && town.stilt.is_none()
        && config.overrides.quarters.is_empty()
        && config.overrides.walls.is_empty()
        && config.quarter_edits.is_none()
        && config.programme.slope_relax == town.config.programme.slope_relax
        && housable_share(layout) >= profiles::SLOPE_RELAX_GOAL
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, rc::Rc};

    use crate::urban::{Layout, LayoutConfig, Point, Site, Street, Surface, pipeline, probe_cache};

    #[test]
    fn only_the_first_main_drawing_is_built_and_only_with_a_receiver() {
        let draw = || -> Layout { panic!("unexpected preview work") };
        super::draft("main", draw);
        super::with_receiver(|_| panic!("wrong town"), || super::draft("farm", draw));
        super::draft("main", draw);
    }

    #[test]
    fn villages_also_show_streets_before_programme_allocation() {
        let n = 128;
        let (height, water) = (vec![10.0; n * n], vec![0; n * n]);
        let surface = Surface { geometry: None, width: 1500.0, n, height: &height, water: &water, interpolation: Default::default() };
        let site = Site {
            key: "main".into(), name: "Village".into(), population: 300, culture: "european-organic".into(),
            center: Point { x: 750.0, y: 750.0 }, radius: 150.0, neighbours: vec![],
        };
        let received = Rc::new(std::cell::Cell::new(false));
        let seen = received.clone();
        let generate = || {
            let _probes = probe_cache::Scope::open();
            pipeline::lay_out("early", &site, std::slice::from_ref(&site), &LayoutConfig::default(), surface, &[], None).unwrap()
        };
        let plan = super::with_receiver(move |draft| {
            assert!(!draft.streets.is_empty() && !draft.blocks.is_empty());
            assert!(draft.programme.is_none());
            seen.set(true);
        }, generate);
        assert!(received.get());
        assert_eq!(serde_json::to_string(&plan).unwrap(), serde_json::to_string(&generate()).unwrap());
    }

    /// The early plan holds the town's streets, blocks and wall, comes once, and leaves the layout unchanged.
    #[test]
    fn an_early_plan_leaves_the_layout_unchanged() {
        let (n, width) = (256, 3000.0);
        let (height, water) = (vec![10.0f32; n * n], vec![0u8; n * n]);
        let surface = Surface { geometry: None, width, n, height: &height, water: &water, interpolation: Default::default() };
        let center = Point { x: 1500.0, y: 1500.0 };
        let site = Site {
            key: "main".into(), name: "Main".into(), population: 3000, culture: "european-organic".into(),
            center, radius: 400.0, neighbours: vec![],
        };
        let road = |x: f64| Street {
            path: (0..=24i32).map(|i| Point { x: x + (center.x - x) * f64::from(i) / 24.0, y: center.y }).collect(),
            widths: vec![7.0; 25], rank: 0, role: "regional".into(),
        };
        let roads = [road(100.0), road(2900.0)];
        let config = LayoutConfig { fortification: "wall".into(), ..Default::default() };
        // Without a ground digest the second run cannot take the first one's plan from the memo.
        let lay_out = || {
            let _probes = probe_cache::Scope::open();
            pipeline::lay_out("early", &site, std::slice::from_ref(&site), &config, surface, &roads, None).unwrap()
        };
        let plain = lay_out();
        let plans: Rc<RefCell<Vec<Layout>>> = Rc::default();
        let kept = Rc::clone(&plans);
        let offered = super::with_receiver(move |plan| kept.borrow_mut().push(plan.clone()), lay_out);
        assert_eq!(serde_json::to_string(&offered).unwrap(), serde_json::to_string(&plain).unwrap());
        let plans = plans.borrow();
        let [plan] = plans.as_slice() else { panic!("{} early plans", plans.len()) };
        assert!(plan.key == "main" && !plan.streets.is_empty() && !plan.blocks.is_empty() && !plan.enclosures.is_empty());
        lay_out();
        assert_eq!(plans.len(), 1, "the receiver is dropped with its run");
    }
}
