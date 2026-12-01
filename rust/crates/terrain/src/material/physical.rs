use super::{
    HeightEncoding, LandInputs, MaterialError, Tile,
    climate::Season,
    forest::CrownCache,
    planes::write_rows,
    water::{self, WaterMaterial},
};

pub(super) fn render(
    land: &LandInputs<'_>,
    season: Season,
    water: &WaterMaterial<'_>,
    tile: Tile,
    encoding: HeightEncoding,
    planes: [&mut [u8]; 3],
    parallel: bool,
    cancelled: impl Fn() -> bool + Sync,
) -> Result<(), MaterialError> {
    let sampler = land
        .tile_with_season(tile, season)
        .with_rivers(water.rivers());
    write_rows(
        planes,
        tile,
        encoding,
        parallel,
        cancelled,
        |world, cache: &mut CrownCache| {
            let (site, sample) = sampler.sample(world, cache);
            if site.inside {
                water::apply(water, site, sample)
            } else {
                sample
            }
        },
    )
}

#[cfg(test)]
pub fn bake_land_tile(
    land: &LandInputs<'_>,
    tile: Tile,
    encoding: HeightEncoding,
    out: &mut super::MaterialPlanes,
    parallel: bool,
) {
    let sampler = land.tile(tile);
    write_rows(
        out.slices(),
        tile,
        encoding,
        parallel,
        || false,
        |world, cache: &mut CrownCache| sampler.sample(world, cache).1,
    )
    .unwrap();
}

#[cfg(test)]
pub fn bake_water_tile(
    land: &LandInputs<'_>,
    water: &WaterMaterial<'_>,
    tile: Tile,
    encoding: HeightEncoding,
    out: &mut super::MaterialPlanes,
    parallel: bool,
) {
    render(
        land,
        Season::new(land.season),
        water,
        tile,
        encoding,
        out.slices(),
        parallel,
        || false,
    )
    .unwrap();
}
