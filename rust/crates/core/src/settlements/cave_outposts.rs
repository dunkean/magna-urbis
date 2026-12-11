// A last placement pass for a single farm or outpost. The regional 40 m lattice can skip a
// whole shelf. Check a 12 m square of usable floor for its yard and dwelling at native cells.
use super::grid::Fields;

pub(super) struct Shelves {
    pub centers: Vec<usize>,
    dry: Vec<bool>,
}
impl Shelves {
    /// Compressed native-cell runs of this flood-safe island within the urban catchment.
    pub fn floor(&self, f: &Fields, center: usize, radius: f64) -> Vec<[f64; 4]> {
        let n = f.r.n;
        let origin = f.pos(center);
        let mut stack = vec![center];
        let mut visited = std::collections::BTreeSet::from([center]);
        while let Some(i) = stack.pop() {
            let (x, y) = (i % n, i / n);
            for j in [
                (x > 0).then(|| i - 1),
                (x + 1 < n).then(|| i + 1),
                (y > 0).then(|| i - n),
                (y + 1 < n).then(|| i + n),
            ]
            .into_iter()
            .flatten()
            {
                if self.dry[j] && f.pos(j).distance(origin) <= radius && visited.insert(j) {
                    stack.push(j);
                }
            }
        }
        let mut runs = Vec::new();
        let mut indices = visited.into_iter().peekable();
        while let Some(first) = indices.next() {
            let mut last = first;
            while indices
                .peek()
                .is_some_and(|&i| i == last + 1 && i / n == first / n)
            {
                last = indices.next().unwrap();
            }
            let y = first / n;
            runs.push([
                (first % n) as f64 * f.cell,
                y as f64 * f.cell,
                (last % n + 1) as f64 * f.cell,
                (y + 1) as f64 * f.cell,
            ]);
        }
        runs
    }
}
pub(super) fn sites(f: &Fields) -> Shelves {
    let n = f.r.n;
    let mut water: Vec<_> = (0..n * n)
        .filter(|&i| f.r.water[i] != 0 && !f.is_rock(i))
        .collect();
    // Visit the highest flood first: a lower source cannot extend a higher flood through a sill.
    water.sort_unstable_by(|&a, &b| f.r.water_level[b].total_cmp(&f.r.water_level[a]));
    let mut flooded = vec![false; n * n];
    let mut stack = Vec::new();
    for source in water {
        if flooded[source] {
            continue;
        }
        let level = f.r.water_level[source] + 1.0;
        flooded[source] = true;
        stack.push(source);
        while let Some(i) = stack.pop() {
            let x = i % n;
            let y = i / n;
            for j in [
                (x > 0).then(|| i - 1),
                (x + 1 < n).then(|| i + 1),
                (y > 0).then(|| i - n),
                (y + 1 < n).then(|| i + n),
            ]
            .into_iter()
            .flatten()
            {
                if !flooded[j] && !f.is_rock(j) && f.r.height[j] < level {
                    flooded[j] = true;
                    stack.push(j);
                }
            }
        }
    }
    // Include every raster cell the yard touches. Use the same dry, buildable grade and
    // one-metre freeboard as the normal settlement field, in the connected cave only.
    let stride = n + 1;
    let mut blocked = vec![0_u32; stride * stride];
    for y in 0..n {
        let mut row = 0;
        for x in 0..n {
            let i = y * n + x;
            row += u32::from(
                f.r.water[i] != 0
                    || flooded[i]
                    || !f.reached(i)
                    || f.slope[i] >= 0.2
                    || f.place_hab(i) < 1.0,
            );
            blocked[(y + 1) * stride + x + 1] = blocked[y * stride + x + 1] + row;
        }
    }
    let half = (6.0 / f.cell - 0.5).ceil().max(0.0) as usize;
    let mut result = Vec::new();
    for y in half..n.saturating_sub(half) {
        for x in half..n - half {
            let (x0, x1, y0, y1) = (x - half, x + half + 1, y - half, y + half + 1);
            if blocked[y1 * stride + x1] - blocked[y1 * stride + x0]
                == blocked[y0 * stride + x1] - blocked[y0 * stride + x0]
            {
                result.push(y * n + x);
            }
        }
    }
    let dry = flooded
        .into_iter()
        .enumerate()
        .map(|(i, flood)| !flood && f.r.water[i] == 0 && f.reached(i))
        .collect();
    Shelves {
        centers: result,
        dry,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settlements::Raster;

    #[test]
    fn outpost_yards_stay_above_the_flood_and_in_the_connected_cave() {
        let n = 64;
        let mut h = vec![18.0_f32; n * n];
        let mut w = vec![2_u8; n * n];
        let mut level = vec![-982.0_f32; n * n];
        for y in 2..62 {
            for x in 2..44 {
                let i = y * n + x;
                h[i] = if x < 23 { 3.7 } else { 8.0 };
                w[i] = if x < 5 { 3 } else { 0 };
                level[i] = if w[i] == 3 { 3.5 } else { h[i] };
            }
        }
        // A dry room sealed off from the main gallery by four cells of cave rock.
        for y in 14..46 {
            for x in 48..63 {
                let i = y * n + x;
                h[i] = 8.0;
                w[i] = 0;
                level[i] = h[i];
            }
        }
        let f = Fields::new(Raster {
            width: n as f64,
            n,
            height: &h,
            water: &w,
            water_level: &level,
            river_width: &vec![0.0; n * n],
            river_ids: &vec![-1; n * n],
        });
        let shelves = sites(&f);
        let floor = shelves.floor(&f, 32 * n + 34, 90.0);
        assert!(!floor.is_empty() && floor.iter().all(|r| r[0] >= 23.0 && r[2] <= 44.0));
        let sites = shelves.centers;
        assert!(sites.contains(&(32 * n + 34)));
        assert!(!sites.contains(&(32 * n + 15)));
        assert!(!sites.contains(&(32 * n + 55)));
    }
}
