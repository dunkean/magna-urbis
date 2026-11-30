//! A cheap impossibility test before routing the approaches to a bridge.
//! Each tile groups four by four lattice nodes. A move changes either coordinate
//! by at most two nodes, so it stays within one tile or enters one of its eight
//! neighbours. Traversal through all unproven tiles overestimates connectivity.
use super::{Point, RoutePlanner};

const TILE: usize = 4;

impl RoutePlanner<'_> {
    /// Used on a fresh planner dedicated to one pair of bridge endpoints.
    /// A proof discards all grade retries on this planner together.
    pub(in crate::urban) fn bank_barrier(&self, start: Point, end: Point) -> bool {
        let Some(geometry) = self.surface.geometry else { return false };
        let (cols, rows) = (self.nx.div_ceil(TILE), self.ny.div_ceil(TILE));
        if cols * rows < 16 { return false; }
        // Include every possible cell in the router's 5x5 endpoint anchor box.
        let anchor_tiles = |p: Point| {
            let extent = |coordinate: f64, origin: f64, n: usize| {
                let i = ((coordinate - origin) / self.step).round() as isize;
                let tile = |offset| (i.saturating_add(offset)).clamp(0, n as isize - 1) as usize / TILE;
                (tile(-2), tile(2))
            };
            let (x0, x1) = extent(p.x, self.x0, self.nx);
            let (y0, y1) = extent(p.y, self.y0, self.ny);
            (x0, y0, x1, y1)
        };
        let origins = anchor_tiles(start);
        let goals = anchor_tiles(end);
        if origins.0 <= goals.2 && goals.0 <= origins.2 && origins.1 <= goals.3 && goals.1 <= origins.3 {
            return false;
        }
        // If a tile and the entire reach of any incident step lie under water,
        // the ordinary inspector rejects the segment. A raised bank cannot
        // rescue it either as both endpoints are wet. Extra cells cover
        // rounding of lattice positions and endpoints on a tile boundary.
        let flooded = |x: usize, y: usize| {
            let low = self.position((y * TILE) * self.nx + x * TILE);
            let high = self.position(((y * TILE + TILE - 1).min(self.ny - 1)) * self.nx
                + (x * TILE + TILE - 1).min(self.nx - 1));
            let pad = 3.0 * self.step;
            geometry.wet_box(
                Point { x: low.x - pad, y: low.y - pad },
                Point { x: high.x + pad, y: high.y + pad },
            )
        };
        // Start from the landing. A channel can enclose a small dry pocket
        // here while the street belongs to a much larger land component.
        let mut seen = vec![false; cols * rows];
        let mut open = Vec::new();
        for y in goals.1..=goals.3 {
            for x in goals.0..=goals.2 {
                seen[y * cols + x] = true;
                open.push((x, y));
            }
        }
        while let Some((x, y)) = open.pop() {
            if flooded(x, y) { continue; }
            if (origins.0..=origins.2).contains(&x) && (origins.1..=origins.3).contains(&y) {
                return false;
            }
            for ny in y.saturating_sub(1)..=(y + 1).min(rows - 1) {
                for nx in x.saturating_sub(1)..=(x + 1).min(cols - 1) {
                    let visited = &mut seen[ny * cols + nx];
                    if !*visited {
                        *visited = true;
                        open.push((nx, ny));
                    }
                }
            }
        }
        // The router also tries a direct segment, independently of its anchors.
        // Preserve that escape even on a degenerate grid and across a short seam.
        let blocked = self.inspect(start, end).is_none();
        if blocked && std::env::var_os("URBAN_PROFILE").is_some() {
            eprintln!("  bridge_barrier.reject: {}x{} seam={}", self.nx, self.ny, self.seam);
        }
        blocked
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::urban::{Geography, Surface, VectorGeography, geometry as g};

    #[test]
    fn only_a_closed_water_barrier_discards_bank_planners() {
        let p = |x, y| Point { x, y };
        let (width, n) = (320.0, 32);
        let heights = vec![2.0; n * n];
        let raster = vec![0; n * n];
        for (bottom, expected) in [(290.0, true), (135.0, false)] {
            let geography = Geography::new(VectorGeography {
                land: vec![g::rectangle(0.0, 0.0, width, width).outer],
                water: vec![vec![g::rectangle(92.0, 10.0, 182.0, bottom).outer]],
                ..Default::default()
            }, width).unwrap();
            let surface = Surface { width, n, height: &heights, water: &raster,
                geometry: Some(&geography), interpolation: Default::default() };
            for planner in [RoutePlanner::new, RoutePlanner::bank, RoutePlanner::raised_bank] {
                let mut route = planner(surface, (48.0, 62.0, 237.0, 183.0));
                let (left, right) = (p(65.0, 103.0), p(211.0, 110.0));
                assert_eq!(route.bank_barrier(left, right), expected);
                assert_eq!(route.bank_barrier(right, left), expected);
                assert_eq!(route.route(left, right, 0.35).is_none(), expected);
            }
        }
    }
}
