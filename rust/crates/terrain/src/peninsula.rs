//! A drowned ridge with tributary valleys. Coordinates are fractions of the map,
//! measured from the attached edge. The procedural and neural sketches share it.
use crate::{Rng, smooth};

#[derive(Clone, Debug)]
pub struct Peninsula {
    side: usize,
    length: f64,
    root: f64,
    tip: f64,
    bend: f64,
    hook: f64,
    breadth: f64,
    neck: f64,
    waist: f64,
    bulb: f64,
    taper: f64,
    flanks: Vec<Flank>,
}

/// A broad spur or a drowned valley opening off one side of the main ridge.
#[derive(Clone, Debug)]
struct Flank {
    along: f64,
    reach: f64,
    side: f64,
    relief: f64,
    skew: f64,
}

impl Peninsula {
    pub fn from_seed(seed: u64) -> Self {
        Self::new(&mut Rng::new(&format!("peninsula-{seed}")))
    }

    pub(crate) fn new(rng: &mut Rng) -> Self {
        let side = (rng.float() * 4.0) as usize % 4;
        let turn = if rng.float() < 0.5 { -1.0 } else { 1.0 };
        // Continuous variation within each geological setting. A narrow isthmus
        // leads to a broad massif, a sand spit curves into its sheltered bay,
        // resistant ridges trail into the sea, and broad plateaux admit deep rias.
        let (breadth, neck, bulb, hook, taper) = match (rng.float() * 5.0) as usize {
            0 => (rng.range(0.10, 0.15), rng.range(0.50, 0.70), rng.range(0.11, 0.18), 0.0, 0.44),
            1 => (rng.range(0.09, 0.15), 0.0, rng.range(0.00, 0.05), turn * rng.range(0.17, 0.31), 0.74),
            2 => (rng.range(0.16, 0.25), 0.0, 0.0, 0.0, rng.range(0.88, 1.45)),
            3 => (rng.range(0.19, 0.27), rng.range(0.0, 0.30), rng.range(0.04, 0.10), 0.0, 0.37),
            _ => (rng.range(0.12, 0.19), rng.range(0.1, 0.5), rng.range(0.02, 0.12), turn * rng.range(-0.15, 0.12), 0.62),
        };
        let count = 5 + (rng.float() * 7.0) as usize;
        let flanks = (0..count).map(|k| Flank {
            along: rng.range(0.08, 0.96),
            reach: rng.range(0.06, 0.23),
            side: if k % 2 == 0 { turn } else { -turn },
            relief: rng.range(-0.10, 0.13),
            skew: rng.range(-1.0, 1.0),
        }).collect();
        Self {
            side,
            length: rng.range(0.66, 0.89),
            root: rng.range(-0.16, 0.16),
            tip: rng.range(-0.18, 0.18) - hook * 0.5,
            bend: -turn * rng.range(0.02, 0.16),
            hook, breadth, neck,
            waist: rng.range(0.28, 0.49),
            bulb, taper, flanks,
        }
    }

    /// Continuous land potential. The coast raster is re-distanced before the
    /// relief fit, so even steeply dipping spurs get natural shore slopes.
    pub fn land(&self, x: f64, y: f64) -> f64 {
        let (u, v) = match self.side {
            0 => (y, x - 0.5),
            1 => (1.0 - x, y - 0.5),
            2 => (1.0 - y, 0.5 - x),
            _ => (x, 0.5 - y),
        };
        let t = (u / self.length).clamp(0.0, 1.0);
        let axis = self.root * (1.0 - t) + self.tip * t + 4.0 * self.bend * t * (1.0 - t)
            + self.hook * smooth((t - 0.60) / 0.40);
        let across = v - axis;
        let bell = |a: f64| (1.0 - a * a).max(0.0).powi(2);
        let mut width = self.breadth * (1.0 - self.neck * bell((t - self.waist) / 0.28))
            + self.bulb * bell((t - 0.77) / 0.34);
        // Each side erodes independently. Oblique valleys cut back inland,
        // leaving asymmetric promontories between their mouths.
        for f in &self.flanks {
            let flank = smooth(across * f.side / 0.06);
            width += flank * f.relief * bell((t - f.along + f.skew * across) / f.reach);
        }
        // Let the ridge broaden into the mainland and keep an unbroken divide.
        let foot = 0.13 * smooth(1.0 - u / 0.19);
        let width = width.max(0.065) * (1.0 - t * t).powf(self.taper) + foot;
        let flank = width - across.abs();
        // Bound by the other three shores with a soft transition. Continue
        // seaward beyond the tip so the neural sketch has no zero plateau.
        let clearance = 0.415 - v.abs();
        let join = (0.09 - (clearance - flank).abs()).max(0.0);
        flank.min(clearance) - join * join / 0.36 - (u - self.length).max(0.0)
    }
}
