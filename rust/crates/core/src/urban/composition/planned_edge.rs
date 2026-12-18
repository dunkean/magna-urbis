//! The ragged edge of a planned town (`plannedEdge`): outside its circuits, the outermost blocks of a
//! gridded tissue are less pressed and cut as inherited lots, the way the blocks of a gate faubourg are
//! (`composition_faubourgs`). Neither land nor streets move, and the blocks inside a circuit keep
//! their plan.
use crate::rng::Rng;
use crate::urban::{Layout, LayoutConfig, Morph, Point, Shape, geometry as g};

/// A sample this far (m) outside a block side lands in the next block, beyond any street.
const REACH: f64 = 25.0;
/// Share of its pressure an edge block keeps at full strength, its whole outline on open land.
const FLOOR: f64 = 0.3;
/// Edge share from which a block is cut as inherited lots rather than by the plan's module.
const INHERITED: f64 = 0.35;

pub(in crate::urban) fn planned_edge_strength(cfg: &LayoutConfig) -> f64 {
    if cfg.planned_edge.is_finite() { cfg.planned_edge.clamp(0.0, 1.0) } else { 0.0 }
}

/// The edge share of every block: 0 inside the town and inside a circuit, up to 1 for a block of a
/// planned tissue (`planned(block)`) whose outline looks onto open land: twice the share of its outline
/// with no built block or place `REACH` m beyond it, times the `plannedEdge` strength and a draw per block
/// keyed by its place, so the edge is ragged at block scale and no belt. Empty when the setting is off
/// or the town holds no planned block.
pub(in crate::urban) fn planned_edge_shares(layout: &Layout, planned: impl Fn(usize) -> bool) -> Vec<f64> {
    let strength = layout.config.as_ref().map_or(0.0, planned_edge_strength);
    if strength <= 0.0 {
        return vec![];
    }
    let n = layout.blocks.len();
    let candidates: Vec<usize> = (0..n).filter(|&i| layout.blocks[i].kind == "block" && layout.blocks[i].shape.outer.len() >= 3 && planned(i)).collect();
    if candidates.is_empty() {
        return vec![];
    }
    let walls: Vec<g::ContainmentIndex> = layout
        .enclosures
        .iter()
        .filter(|e| e.purpose.is_empty() && e.path.len() >= 3)
        .map(|e| g::ContainmentIndex::new(&Shape { outer: e.path.clone(), holes: vec![] }))
        .collect();
    let walled = |p: Point| walls.iter().any(|w| w.contains(p));
    // Built land (blocks and places) on a grid of boxes, for point queries.
    const CELL: f64 = 120.0;
    let built: Vec<usize> = (0..n).filter(|&i| matches!(layout.blocks[i].kind.as_str(), "block" | "place") && layout.blocks[i].shape.outer.len() >= 3).collect();
    let boxes: Vec<(f64, f64, f64, f64)> = built.iter().map(|&i| g::bbox(&layout.blocks[i].shape)).collect();
    let mut grid: std::collections::HashMap<(i64, i64), Vec<usize>> = std::collections::HashMap::new();
    for (k, b) in boxes.iter().enumerate() {
        for x in (b.0 / CELL).floor() as i64..=(b.2 / CELL).floor() as i64 {
            for y in (b.1 / CELL).floor() as i64..=(b.3 / CELL).floor() as i64 {
                grid.entry((x, y)).or_default().push(k);
            }
        }
    }
    let covered = |p: Point| {
        walled(p)
            || grid.get(&((p.x / CELL).floor() as i64, (p.y / CELL).floor() as i64)).is_some_and(|ids| {
                ids.iter().any(|&k| {
                    let b = boxes[k];
                    p.x >= b.0 && p.x <= b.2 && p.y >= b.1 && p.y <= b.3 && g::contains(&layout.blocks[built[k]].shape, p)
                })
            })
    };
    let mut shares = vec![0.0; n];
    for i in candidates {
        let shape = &layout.blocks[i].shape;
        let c = g::interior_point(shape);
        if walled(c) {
            continue;
        }
        let r = &shape.outer;
        let ccw = g::signed(r) > 0.0;
        let (mut open, mut total) = (0.0, 0.0);
        for k in 0..r.len() {
            let (a, b) = (r[k], r[(k + 1) % r.len()]);
            let l = (b.x - a.x).hypot(b.y - a.y);
            if l < 1.0 {
                continue;
            }
            // Outward normal at the middle of the side.
            let (nx, ny) = if ccw { ((b.y - a.y) / l, -(b.x - a.x) / l) } else { (-(b.y - a.y) / l, (b.x - a.x) / l) };
            total += l;
            if !covered(Point { x: (a.x + b.x) / 2.0 + nx * REACH, y: (a.y + b.y) / 2.0 + ny * REACH }) {
                open += l;
            }
        }
        if total <= 0.0 || open <= 0.0 {
            continue;
        }
        // Keyed by place, not by index: redrawing one quarter leaves the others.
        let draw = Rng::new(&layout.key).fork(&format!("planned-edge:{:.0}:{:.0}", c.x / 2.0, c.y / 2.0)).range(0.35, 1.0);
        shares[i] = (2.0 * open / total).min(1.0) * strength * draw;
    }
    shares
}

/// The occupation pressure of an edge block: it falls toward garden plots with the edge share.
pub(in crate::urban) fn planned_edge_pressure(pressure: f64, share: f64) -> f64 {
    pressure * (1.0 - share.clamp(0.0, 1.0) * (1.0 - FLOOR))
}

/// A block well on the edge is cut as inherited lots, like a faubourg block, not by the plan's module.
pub(in crate::urban) fn planned_edge_morph(share: f64, morph: &mut Morph) {
    if share >= INHERITED {
        super::faubourgs::inherited_lots(morph);
    }
}

#[cfg(test)]
mod tests {
    use super::planned_edge_shares;
    use crate::urban::{Layout, LayoutConfig};

    #[test]
    fn only_the_outer_blocks_of_a_planned_town_soften() {
        // Nine blocks of 40 m on a 50 m lattice.
        let blocks: Vec<serde_json::Value> = (0..9)
            .map(|i| {
                let (x, y) = (100.0 + 50.0 * (i % 3) as f64, 100.0 + 50.0 * (i / 3) as f64);
                serde_json::json!({"shape":{"outer":[{"x":x,"y":y},{"x":x+40.0,"y":y},{"x":x+40.0,"y":y+40.0},{"x":x,"y":y+40.0}],"holes":[]},
                    "quarter":0,"kind":"block","axis":{"x":1.0,"y":0.0}})
            })
            .collect();
        let mut layout: Layout = serde_json::from_value(serde_json::json!({
            "key":"planned-edge", "culture":"bastide", "center":{"x":170.0,"y":170.0},
            "quarters":[],"streets":[],"warnings":[],"blocks":blocks
        }))
        .unwrap();
        layout.config = Some(LayoutConfig::default());
        assert!(planned_edge_shares(&layout, |_| true).is_empty(), "off by default");
        layout.config = Some(LayoutConfig { planned_edge: 1.0, ..Default::default() });
        let shares = planned_edge_shares(&layout, |_| true);
        assert_eq!(shares[4], 0.0, "the block inside keeps its plan: {shares:?}");
        assert!((0..9).filter(|&i| i != 4).all(|i| shares[i] > 0.0 && shares[i] <= 1.0), "{shares:?}");
        assert!(planned_edge_shares(&layout, |_| false).is_empty(), "no planned tissue, no edge");
    }
}
