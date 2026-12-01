use super::super::{Color, MaterialSample, mix, mix_color, smooth, unit};
use super::LandContext;

/// Neural Earth's macro pigment, with continuous canopy, sediment and snow shares.
pub(super) fn macro_color(land: &LandContext, snow: f32) -> Color {
    let vegetation = mix_color(land.open, land.closed, land.woods);
    let flats = mix_color(vegetation, land.sediment.map(|v| v * 0.9), land.flats);
    let coast = mix_color(flats, land.sediment, land.beach * 0.8);
    let valley = smooth(0.0, -0.12, land.site.tpi);
    mix_color(coast, [0.94, 0.96, 0.97], snow).map(|v| v * (1.0 - 0.06 * valley))
}

pub(super) fn apply(land: LandContext, material: &mut MaterialSample) {
    material.albedo = macro_color(&land, material.snow);
    material.normal = unit([
        -land.site.surface.gradient[0],
        -land.site.surface.gradient[1],
        1.0,
    ]);
    material.roughness = 0.88;
    material.canopy = 0.0;
}

/// Neural Earth keeps its macro ground visible through the gaps between physical crowns.
pub(in crate::material) fn blend_forest(
    ground: MaterialSample,
    forest: &mut MaterialSample,
    footprint: f32,
) {
    let cover = forest.canopy * (1.0 - smooth(0.9, 4.0, footprint));
    forest.albedo = mix_color(ground.albedo, forest.albedo, cover);
    forest.normal = unit(mix_color(ground.normal, forest.normal, cover));
    forest.height = mix(ground.height, forest.height, cover);
    forest.roughness = mix(ground.roughness, forest.roughness, cover);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::material::{land::Site, relief::Surface};

    #[test]
    fn neural_uses_the_macro_normal_and_seasonal_snow() {
        let context = LandContext {
            site: Site {
                world: [0.0; 2],
                surface: Surface {
                    height: 850.0,
                    gradient: [0.3, -0.2],
                },
                tpi: 0.0,
                footprint: 2.0,
                shore: 850.0,
                openness: 0.0,
            },
            seed: 2,
            temperature: 7.0,
            rainfall: 800.0,
            open: [0.4, 0.5, 0.2],
            closed: [0.1, 0.2, 0.1],
            woods: 0.3,
            flats: 0.0,
            beach: 0.0,
            sediment: [0.8, 0.7, 0.6],
            diagnostic: Default::default(),
        };
        let mut sample = MaterialSample {
            snow: 1.0,
            canopy: 0.5,
            ..Default::default()
        };
        apply(context, &mut sample);
        assert!(
            sample
                .albedo
                .into_iter()
                .zip([0.94, 0.96, 0.97])
                .all(|(a, b)| (a - b).abs() < 1e-6)
        );
        assert_eq!(sample.normal, unit([-0.3, 0.2, 1.0]));
        assert_eq!(sample.canopy, 0.0);
    }
}
