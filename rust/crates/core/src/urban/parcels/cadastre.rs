//! Block cut results and their reuse across probe cadastres.

use super::camp;
use super::contacts::{Front, access_kind};
use crate::urban::{Layout, Morph, Parcel, ParcelConfig, Point, Shape, warnings};

/// One block's lots, warnings and unserved land, merged in block order.
#[derive(Default, Clone)]
pub(super) struct BlockCut {
    pub(super) parcels: Vec<Parcel>,
    pub(super) warnings: Vec<String>,
    pub(super) diagnostics: crate::urban::PartitionDiagnostics,
}

/// Memoised cuts of ordinary blocks across the probes of one quarters run.
static BLOCK_CUTS: crate::urban::probe_cache::Memo<std::sync::Arc<StoredCut>> =
    crate::urban::probe_cache::Memo::new();
/// The same odd-ground search is used during a block cut and when allocating
/// uses to the resulting properties. Cache the search after contacts have
/// been clipped and checked for access. At that point only their ordered
/// endpoints affect the search, even when street numbers or roles changed.
static FREE_WITNESSES: crate::urban::probe_cache::Memo<Option<Shape>> =
    crate::urban::probe_cache::Memo::new();

/// The cuts of the last published cadastres. An edit cuts the town it edits
/// again, and most of its blocks come out as they were: unlike the probe memo,
/// these outlive the request. A run keeps the cuts it used, nothing older.
static PUBLISHED: std::sync::Mutex<Vec<(String, std::sync::Arc<CutTable>)>> = std::sync::Mutex::new(Vec::new());
type CutTable = std::collections::HashMap<std::sync::Arc<crate::urban::probe_cache::Key>, std::sync::Arc<StoredCut>>;
/// Published runs kept, and those of one town: its plan and the one an edit
/// left, which undo or the next edit asks for again.
const KEPT_RUNS: usize = 4;
const KEPT_RUNS_OF_A_TOWN: usize = 2;
/// A larger town is cut again: its cuts would weigh too much for a phone.
const KEPT_BLOCKS: usize = 1500;

/// The cuts one published run finds and leaves.
pub(super) struct PublishedCuts {
    town: String,
    before: Vec<std::sync::Arc<CutTable>>,
    now: std::sync::Mutex<CutTable>,
}
impl PublishedCuts {
    pub(super) fn open(layout: &Layout) -> Option<Self> {
        if layout.blocks.len() > KEPT_BLOCKS || !crate::urban::probe_cache::allowed() {
            return None;
        }
        let kept = PUBLISHED.lock().unwrap_or_else(|e| e.into_inner());
        let before = kept.iter().rev().filter(|(town, _)| *town == layout.key).map(|(_, cuts)| cuts.clone()).collect();
        Some(Self { town: layout.key.clone(), before, now: Default::default() })
    }
    fn get(&self, key: &crate::urban::probe_cache::Key) -> Option<std::sync::Arc<StoredCut>> {
        let (key, cut) = self.before.iter().find_map(|cuts| cuts.get_key_value(key))?;
        self.put(key.clone(), cut.clone());
        crate::urban::probe_cache::count_hit();
        Some(cut.clone())
    }
    fn put(&self, key: std::sync::Arc<crate::urban::probe_cache::Key>, cut: std::sync::Arc<StoredCut>) {
        self.now.lock().unwrap_or_else(|e| e.into_inner()).insert(key, cut);
    }
    pub(super) fn close(self) {
        let cuts = self.now.into_inner().unwrap_or_else(|e| e.into_inner());
        let mut kept = PUBLISHED.lock().unwrap_or_else(|e| e.into_inner());
        let mut same = 0;
        for i in (0..kept.len()).rev() {
            if kept[i].0 == self.town {
                same += 1;
                if same >= KEPT_RUNS_OF_A_TOWN {
                    kept.remove(i);
                }
            }
        }
        if kept.len() >= KEPT_RUNS {
            kept.remove(0);
        }
        kept.push((self.town, std::sync::Arc::new(cuts)));
    }
}

fn free_witness_key(
    shape: &Shape,
    served: &[(Point, Point)],
    width: f64,
    depth: f64,
    reach: f64,
) -> crate::urban::probe_cache::Key {
    let mut key = crate::urban::probe_cache::Key::new("parcels.free_witness/v1");
    key.shape(shape).f64(width).f64(depth).f64(reach).usize(served.len());
    for &(a, b) in served {
        key.point(a).point(b);
    }
    key
}

pub(super) fn memo_free_witness(
    shape: &Shape,
    served: &[(Point, Point)],
    width: f64,
    depth: f64,
    reach: f64,
    search: impl FnOnce() -> Option<Shape>,
) -> Option<Shape> {
    use crate::urban::probe_cache;

    if !probe_cache::enabled() {
        return search();
    }
    let key = free_witness_key(shape, served, width, depth, reach);
    if let Some(hit) = FREE_WITNESSES.get(&key) {
        FREE_HITS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        if probe_cache::verify() {
            let exact = |value: &Option<Shape>| {
                let mut key = probe_cache::Key::new("witness");
                if let Some(shape) = value {
                    key.shape(shape);
                }
                key
            };
            assert!(exact(&hit) == exact(&search()), "MEMO MISMATCH free cadastral witness");
        }
        return hit;
    }
    FREE_MISSES.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let found = search();
    FREE_WITNESSES.put_bounded(key, found.clone(), 16_384, 4_096);
    found
}

/// Block cuts served by the memo and block cuts computed since the last
/// `URBAN_PROFILE` line.
static MEMO_HITS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
static MEMO_MISSES: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
static FREE_HITS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
static FREE_MISSES: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// The number of a settlement as its camp reads it: equal settlements have the same one.
pub(super) fn settlement(layout: &Layout) -> u64 {
    static SEEN: crate::urban::probe_cache::Interned = crate::urban::probe_cache::Interned::new();
    let lanes = layout.structure.as_ref().map(|s| &s.gate_village_lanes);
    // Of the measures, a camp's figure and its trial allocation read the population and the densification.
    // The others follow each pass, and differ between two cuts that are the same.
    let mut structure = layout.structure.clone();
    if let Some(s) = &mut structure {
        s.metrics = crate::urban::UrbanMetrics {
            planned_population: s.metrics.planned_population,
            capacity: s.metrics.capacity.as_ref().map(|c| crate::urban::CapacityPlan { densify: c.densify, ..Default::default() }),
            ..Default::default()
        };
    }
    let mut k = crate::urban::probe_cache::Key::new("parcels.settlement/v1");
    k.json(&(&layout.config, &layout.programme, &layout.culture, &layout.center, &layout.quarters, &layout.streets,
        &layout.blocks, &layout.enclosures, &layout.phases, &layout.archetype, &structure, lanes));
    SEEN.number(k)
}

/// Everything the cut of a block reads, after its morphology has been
/// resolved. But for a camp, the layout is only read through these: the
/// block itself, its pressure, its wall faces, the organic budget, and its
/// street contacts (`frontages` of the outline) with the roles of their
/// streets (access kinds and gates read those roles).
pub(super) struct ProbeInputs<'a> {
    pub(super) seed: &'a str,
    pub(super) cfg: &'a ParcelConfig,
    pub(super) layout: &'a Layout,
    pub(super) fronts: &'a [Front],
    pub(super) bi: usize,
    pub(super) block: &'a crate::urban::Block,
    pub(super) block_id: &'a str,
    pub(super) fork_label: &'a str,
    pub(super) culture: &'a str,
    pub(super) block_culture: &'a str,
    pub(super) period: &'a str,
    pub(super) route_op: &'a str,
    pub(super) operator: &'a str,
    pub(super) zone: &'a str,
    pub(super) dense_souk: bool,
    pub(super) occupation: f64,
    pub(super) morph: &'a Morph,
    pub(super) faces: &'a [(Point, Point)],
    pub(super) plan: Option<&'a crate::urban::CapacityPlan>,
    pub(super) borrowed: bool,
    /// A camp, whose figure is laid over the whole settlement: the number of that settlement (`settlement`).
    pub(super) camp: Option<u64>,
}
impl ProbeInputs<'_> {
    /// The exact key, and the global indices of the streets it names (sorted):
    /// streets enter the key by their rank in that list, so a block whose
    /// streets were renumbered by a pruning elsewhere still hits.
    fn key(&self) -> (crate::urban::probe_cache::Key, Vec<usize>) {
        let (layout, block) = (self.layout, self.block);
        let mut k = crate::urban::probe_cache::Key::new("parcels.block/v1");
        // A camp reads the whole settlement, streets under their own numbers.
        k.bool(self.camp.is_some());
        if let Some(settlement) = self.camp {
            k.usize(self.bi).u64(settlement);
        }
        // Of the parcel options the cut reads directly, only this one; every other
        // option reaches it through the resolved values keyed below (culture,
        // period, operator, zone, morphology), so the probe options and the
        // request's equivalent spelling share their cuts.
        k.str(self.seed).str(&layout.key).bool(self.cfg.street_aligned_homes);
        // The lots are named after the place where the town was drawn.
        match layout.config.as_ref().and_then(|c| c.moved) {
            Some(moved) => k.bool(true).point(moved),
            None => k.bool(false),
        };
        k.shape(&block.shape).str(&block.kind).str(&block.zone).point(block.axis).usize(block.quarter);
        match block.phase {
            Some(p) => k.bool(true).usize(p),
            None => k.bool(false),
        };
        k.str(self.block_id).str(self.fork_label).str(self.culture).str(self.block_culture)
            .str(self.period).str(self.route_op).str(self.operator).str(self.zone)
            .bool(self.dense_souk).f64(self.occupation).json(&self.morph.value);
        k.usize(self.faces.len());
        for &(a, b) in self.faces {
            k.point(a).point(b);
        }
        match self.plan {
            Some(c) => k.bool(true).f64(c.densify).f64(c.vacancy).f64(c.garden_share),
            None => k.bool(false),
        };
        k.bool(self.borrowed);
        match camp::organic_budget(layout, self.bi) {
            Some(n) => k.bool(true).usize(n),
            None => k.bool(false),
        };
        // The cut reads the network only through the block's street contacts
        // and the roles of their streets (access kinds, gates).
        let mut streets: Vec<usize> = self.fronts.iter().map(|f| f.street).collect();
        streets.sort_unstable();
        streets.dedup();
        if self.camp.is_some() {
            streets = (0..layout.streets.len()).collect();
        }
        // A front without a recorded street falls back to street 0.
        k.bool(streets.first() == Some(&0));
        // Only its kind of access is read there: the last stages put another street first, most often as public as the one before.
        k.str(fallback_access(layout));
        k.usize(streets.len());
        for &si in &streets {
            k.str(&layout.streets[si].role);
        }
        k.usize(self.fronts.len());
        for f in self.fronts {
            let local = streets.binary_search(&f.street).expect("listed street");
            k.point(f.a).point(f.b).usize(f.rank).usize(local).bool(f.shared).bool(f.gate);
        }
        (k, streets)
    }
}

/// The access a front without a recorded street gives: the kind of street 0.
fn fallback_access(layout: &Layout) -> &'static str {
    let nowhere = Point { x: 0.0, y: 0.0 };
    layout.streets.first().map_or("", |s| access_kind(&Front { a: nowhere, b: nowhere, street: 0, rank: s.rank, shared: false, gate: false }, layout))
}

/// A memoised cut with the block and street numbering it was computed under.
struct StoredCut {
    bi: usize,
    streets: Vec<usize>,
    cut: BlockCut,
}
impl StoredCut {
    fn indices(cut: &mut BlockCut) -> impl Iterator<Item = &mut usize> {
        cut.parcels.iter_mut().flat_map(|p| {
            p.contacts.iter_mut().map(|c| &mut c.street)
                .chain(p.access.as_mut().and_then(|a| a.street.as_mut()))
        })
    }
    fn store(key: crate::urban::probe_cache::Key, streets: Vec<usize>, cut: &BlockCut, bi: usize, published: Option<&PublishedCuts>, camp: Option<&str>) {
        // The block number is not part of the key: it must be recoverable from
        // the cut (every lot's `block`, the warnings' prefix) to be renumbered.
        if cut.parcels.iter().any(|p| p.block != bi)
            || cut.warnings.iter().any(|w| warnings::block_warning_index(w, bi).is_none())
        {
            return;
        }
        let mut cut = cut.clone();
        // Only streets of the key (or the literal fallback 0) may be named.
        if !Self::indices(&mut cut).all(|s| *s == 0 || streets.binary_search(s).is_ok()) {
            return;
        }
        let stored = std::sync::Arc::new(StoredCut { bi, streets, cut });
        if let Some(published) = published {
            published.put(std::sync::Arc::new(key.clone()), stored.clone());
        } else if let Some(town) = camp {
            // The count of a finished camp's households cuts it once more, after the last published run.
            let mut kept = PUBLISHED.lock().unwrap_or_else(|e| e.into_inner());
            if let Some((_, cuts)) = kept.iter_mut().rev().find(|(t, _)| t == town) {
                std::sync::Arc::make_mut(cuts).insert(std::sync::Arc::new(key.clone()), stored.clone());
            }
        }
        BLOCK_CUTS.put(key, stored);
    }
    /// The cut renumbered onto the current block and streets (same key, so same
    /// street count).
    fn replay(&self, streets: &[usize], bi: usize) -> Option<BlockCut> {
        if streets.len() != self.streets.len() {
            return None;
        }
        let mut cut = self.cut.clone();
        for s in Self::indices(&mut cut) {
            if let Ok(r) = self.streets.binary_search(s) {
                *s = streets[r];
            } else if *s != 0 {
                return None;
            }
        }
        if bi != self.bi {
            for p in &mut cut.parcels {
                p.block = bi;
            }
            for w in &mut cut.warnings {
                let index = warnings::block_warning_index(w, self.bi)?;
                w.replace_range(index, &bi.to_string());
            }
        }
        Some(cut)
    }
}

pub(super) fn cut_with_memo(
    inputs: ProbeInputs<'_>,
    memoise: bool,
    published: Option<&PublishedCuts>,
    run: impl FnOnce() -> BlockCut,
) -> BlockCut {
    let bi = inputs.bi;
    let camp = (inputs.camp.is_some() && crate::urban::probe_cache::allowed()).then_some(inputs.layout.key.as_str());
    let probe = memoise.then(|| inputs.key());
    let mut replayed = None;
    if let Some((key, streets)) = &probe {
        let hit = published.and_then(|p| p.get(key)).or_else(|| {
            let hit = BLOCK_CUTS.get(key)?;
            if let Some(p) = published { p.put(std::sync::Arc::new(key.clone()), hit.clone()); }
            Some(hit)
        });
        if let Some(hit) = hit && let Some(cut) = hit.replay(streets, bi) {
            MEMO_HITS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            if !crate::urban::probe_cache::verify() {
                return cut;
            }
            replayed = Some(cut);
        } else {
            MEMO_MISSES.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        }
    }
    let cut = run();
    if let Some(r) = replayed {
        let text = |c: &BlockCut| serde_json::to_string(&(&c.parcels, &c.warnings, &c.diagnostics)).unwrap();
        assert!(text(&r) == text(&cut), "MEMO MISMATCH block {bi}");
    }
    if let Some((key, streets)) = probe {
        StoredCut::store(key, streets, &cut, bi, published, camp);
    }
    cut
}

pub(super) fn clear_block_cache() {
    BLOCK_CUTS.clear();
    FREE_WITNESSES.clear();
}

pub(super) fn profile_memo() {
    eprintln!("  parcels.cut.memo: hits={} misses={}", MEMO_HITS.swap(0, std::sync::atomic::Ordering::Relaxed), MEMO_MISSES.swap(0, std::sync::atomic::Ordering::Relaxed));
    eprintln!("  parcels.free_witness.memo: hits={} misses={}", FREE_HITS.swap(0, std::sync::atomic::Ordering::Relaxed), FREE_MISSES.swap(0, std::sync::atomic::Ordering::Relaxed));
}

#[cfg(test)]
mod key_tests {
    use super::*;

    /// The key of a block no street of which is the first of the town.
    fn key(first: &str, occupation: f64) -> crate::urban::probe_cache::Key {
        let street = |role: &str, y: f64| serde_json::json!({"role": role, "rank": 1, "path": [{"x": 0.0, "y": y}, {"x": 40.0, "y": y}], "widths": [6.0, 6.0]});
        let layout: Layout = serde_json::from_value(serde_json::json!({
            "key": "town", "culture": "european-organic", "center": {"x": 0.0, "y": 0.0}, "quarters": [], "warnings": [],
            "streets": [street(first, 900.0), street("street", -3.0)],
            "blocks": [{"id": 0, "quarter": 0, "zone": "core", "kind": "block", "axis": {"x": 1.0, "y": 0.0},
                "shape": {"outer": [{"x": 0.0, "y": 0.0}, {"x": 40.0, "y": 0.0}, {"x": 40.0, "y": 30.0}, {"x": 0.0, "y": 30.0}], "holes": []}}]
        }))
        .unwrap();
        let (cfg, morph) = (ParcelConfig::default(), Morph { value: serde_json::json!({}) });
        let fronts = [Front { a: Point { x: 0.0, y: 0.0 }, b: Point { x: 40.0, y: 0.0 }, street: 1, rank: 1, shared: false, gate: false }];
        ProbeInputs {
            seed: "s", cfg: &cfg, layout: &layout, fronts: &fronts, bi: 0, block: &layout.blocks[0], block_id: "b", fork_label: "f",
            culture: "european-organic", block_culture: "european-organic", period: "", route_op: "", operator: "culture", zone: "core",
            dense_souk: false, occupation, morph: &morph, faces: &[], plan: None, borrowed: false, camp: None,
        }
        .key()
        .0
    }

    #[test]
    fn a_cut_is_kept_when_another_public_street_comes_first() {
        let kept = key("regional", 0.5);
        assert!(kept == key("street", 0.5));
        assert!(kept != key("close", 0.5) && kept != key("derb", 0.5));
        assert!(kept != key("street", 0.51));
    }
}

#[cfg(test)]
mod free_witness_tests {
    use super::*;

    #[test]
    fn free_witness_key_retains_exact_shape_order_access_and_dimensions() {
        let mut shape = crate::urban::geometry::rectangle(-0.0, 0.0, 20.0, 10.0);
        shape.holes.push(crate::urban::geometry::rectangle(5.0, 2.0, 6.0, 3.0).outer);
        let mut served = [(shape.outer[0], shape.outer[1]), (shape.outer[1], shape.outer[2])];
        let original = free_witness_key(&shape, &served, 4.0, 5.0, 3.0);
        assert!(original != free_witness_key(&shape, &served, 5.0, 4.0, 3.0));
        assert!(original != free_witness_key(&shape, &served, 4.0, 5.0, 3.0_f64.next_up()));
        served.swap(0, 1);
        assert!(original != free_witness_key(&shape, &served, 4.0, 5.0, 3.0));
        served.swap(0, 1);
        shape.holes[0].rotate_left(1);
        assert!(original != free_witness_key(&shape, &served, 4.0, 5.0, 3.0));
        shape.holes[0].rotate_right(1);
        shape.outer[0].x = -shape.outer[0].x;
        assert!(original != free_witness_key(&shape, &served, 4.0, 5.0, 3.0));
    }
}
