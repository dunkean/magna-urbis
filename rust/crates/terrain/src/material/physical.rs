use super::{
    HeightEncoding, LandInputs, MaterialError, Tile,
    climate::Season,
    forest::CrownCache,
    planes::write_rows,
    variants::{Appearance, ForestAppearance, finish_light_land},
    water::{self, WaterMaterial},
};

pub(super) fn render(
    land: &LandInputs<'_>,
    season: Season,
    appearance: Option<&Appearance>,
    forest: ForestAppearance,
    water: &WaterMaterial<'_>,
    tile: Tile,
    encoding: HeightEncoding,
    planes: [&mut [u8]; 3],
    parallel: bool,
    cancelled: impl Fn() -> bool + Sync,
) -> Result<(), MaterialError> {
    let sampler = land
        .tile_with_season(tile, season)
        .with_appearance(appearance, forest)
        .with_rivers(water.rivers());
    let autumn = (-(std::f32::consts::TAU * season.date).sin()).max(0.0);
    let floor_only = forest.floor && !forest.crowns;
    write_rows(
        planes,
        tile,
        encoding,
        parallel,
        cancelled,
        |world, cache: &mut CrownCache| {
            let (site, mut sample, land_class) = sampler.sample(world, cache);
            if site.inside {
                if let Some(appearance) = appearance {
                    appearance.finish_land(
                        site,
                        land_class,
                        land.seed,
                        season.zone,
                        autumn,
                        &mut sample,
                    );
                } else if floor_only {
                    finish_light_land(site, season.zone, &mut sample);
                }
                let mut wet = water::apply(water, site, sample);
                if let Some(appearance) = appearance {
                    appearance.finish_water(sample, &mut wet);
                }
                wet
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
        None,
        ForestAppearance::default(),
        water,
        tile,
        encoding,
        out.slices(),
        parallel,
        || false,
    )
    .unwrap();
}
