//! The planned towns of the last requests (`lay_out`), kept between two requests: a gate edit
//! (`fortification::edit_gates`) does not change the plan, so the same town edited again, or edited for
//! the first time, takes its plan from here instead of planning it again (docs/WALLS_ROADS_AUDIT.md §6.4).
//!
//! The key holds the exact bytes of the plan's inputs (seed, sites, configuration without the gate
//! edits, roads) and a 64-bit digest of the ground (heights, water, vector geography): a hit is the
//! layout the plan would give again. Only walled towns are kept, the last `ENTRIES` of them.
//! `URBAN_NO_PLAN_MEMO=1` turns the memo off.
use std::sync::{Arc, Mutex};

use crate::urban::{HeightInterpolation, Layout, LayoutConfig, Site, Street, Surface};

const ENTRIES: usize = 8;
/// A larger plan is not kept (memory).
const MAX_BLOCKS: usize = 6000;

static PLANS: Mutex<Vec<(Vec<u8>, Arc<Layout>)>> = Mutex::new(Vec::new());
#[cfg(test)]
pub(in crate::urban) static HITS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

fn enabled() -> bool {
    !std::env::var("URBAN_NO_PLAN_MEMO").is_ok_and(|v| v.trim() == "1")
}

/// Digest of the ground a request plans on, once per request; `None` with the memo off.
pub(in crate::urban) fn ground(surface: &Surface<'_>) -> Option<u64> {
    if !enabled() {
        return None;
    }
    let mut h = 0x243f_6a88_85a3_08d3u64;
    let mut mix = |v: u64| {
        h = (h ^ v).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        h ^= h >> 29;
    };
    mix(surface.width.to_bits());
    mix(surface.n as u64);
    mix(surface.height.len() as u64);
    for pair in surface.height.chunks(2) {
        mix(pair.iter().fold(0u64, |a, v| a << 32 | u64::from(v.to_bits())));
    }
    mix(surface.water.len() as u64);
    for word in surface.water.chunks(8) {
        mix(word.iter().fold(0u64, |a, &v| a << 8 | u64::from(v)));
    }
    match surface.interpolation {
        HeightInterpolation::Bilinear => mix(0),
        HeightInterpolation::PhysicalBilinear => mix(1),
        HeightInterpolation::BSpline { floor, shore } => {
            mix(2);
            mix(u64::from(floor.to_bits()));
            mix(u64::from(shore));
        }
        HeightInterpolation::PreparedBSpline(_) => mix(3),
    }
    if let Some(geography) = surface.geometry {
        geography.digest(&mut mix);
    }
    Some(h)
}

/// The key of the plan of `site`; `None` when the memo is off or an input does not serialise.
pub(super) fn key(ground: Option<u64>, seed: &str, site: &Site, sites: &[Site], config: &LayoutConfig, roads: &[Street]) -> Option<Vec<u8>> {
    let ground = ground?;
    let site_bytes = |s: &Site| serde_json::to_vec(&(&s.key, &s.name, s.population, &s.culture, s.center, s.radius.to_bits(), &s.neighbours));
    let mut key = Vec::with_capacity(8192);
    let mut put = |bytes: &[u8]| {
        key.extend_from_slice(&(bytes.len() as u64).to_le_bytes());
        key.extend_from_slice(bytes);
    };
    put(&ground.to_le_bytes());
    put(seed.as_bytes());
    for s in std::iter::once(site).chain(sites) {
        put(&site_bytes(s).ok()?);
    }
    // Serde omits some internal settings (`quarters::RetryMemo`): their bits are in the key.
    put(&serde_json::to_vec(&(
        config, config.capacity_yield.to_bits(), config.capacity_floor.to_bits(), config.hillside_groups,
        config.organic_branch_variation.to_bits(), config.ribbon_width_variation.to_bits(), config.programme.slope_relax.to_bits(),
    )).ok()?);
    put(&serde_json::to_vec(roads).ok()?);
    Some(key)
}

/// The plan kept under `key`.
pub(super) fn get(key: &[u8]) -> Option<Layout> {
    let mut plans = PLANS.lock().unwrap_or_else(|e| e.into_inner());
    let at = plans.iter().position(|(k, _)| k == key)?;
    // The most recent use goes last: the oldest is dropped first.
    let entry = plans.remove(at);
    let layout = (*entry.1).clone();
    plans.push(entry);
    #[cfg(test)]
    HITS.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    #[cfg(not(target_arch = "wasm32"))]
    if std::env::var_os("URBAN_PROFILE").is_some() {
        eprintln!("  town.plan_memo.hit");
    }
    Some(layout)
}

/// Keep the plan of a walled town under `key`.
pub(super) fn put(key: Vec<u8>, layout: &Layout) {
    if layout.enclosures.is_empty() || layout.blocks.len() > MAX_BLOCKS {
        return;
    }
    let mut plans = PLANS.lock().unwrap_or_else(|e| e.into_inner());
    plans.retain(|(k, _)| *k != key);
    if plans.len() == ENTRIES {
        plans.remove(0);
    }
    plans.push((key, Arc::new(layout.clone())));
}

#[cfg(test)]
pub(in crate::urban) fn clear() {
    PLANS.lock().unwrap_or_else(|e| e.into_inner()).clear();
}
