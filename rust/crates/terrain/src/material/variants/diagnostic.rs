use serde::{Deserialize, Serialize};

use super::super::{Color, MaterialSample, land::mineral_palette, mix_color, smooth};

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Diagnostic {
    Substrate,
    Moisture,
    Vegetation,
    Snow,
}

#[derive(Clone, Copy, Default)]
pub(in crate::material) struct DiagnosticSample {
    pub temperature: f32,
    pub sand: f32,
    pub clay: f32,
    pub organic: f32,
    pub mineral: f32,
    pub rock: f32,
    pub moisture: f32,
    pub grass: f32,
    pub woody: f32,
    pub leaf: f32,
    pub needle: f32,
    pub glacier: f32,
}

fn ramp<const N: usize>(value: f32, stops: [(f32, Color); N]) -> Color {
    let (mut previous, mut color) = stops[0];
    for (stop, target) in stops.into_iter().skip(1) {
        color = mix_color(color, target, smooth(previous, stop, value));
        if value <= stop {
            break;
        }
        previous = stop;
    }
    color
}

pub(super) fn land(channel: Diagnostic, env: DiagnosticSample, snow: f32) -> Color {
    match channel {
        Diagnostic::Substrate => {
            let mineral = mineral_palette(env.mineral);
            let sand = mix_color(mineral, [0.80, 0.70, 0.49], env.sand);
            let soil = mix_color(sand, [0.22, 0.18, 0.13], env.organic);
            let clay = mix_color(soil, [0.62, 0.38, 0.26], 0.45 * smooth(0.35, 0.7, env.clay));
            mix_color(clay, [0.52, 0.52, 0.55], 0.7 * env.rock.clamp(0.0, 1.0))
        }
        Diagnostic::Moisture => ramp(
            env.moisture,
            [
                (0.0, [0.72, 0.42, 0.12]),
                (0.5, [0.86, 0.72, 0.44]),
                (1.2, [0.45, 0.62, 0.30]),
                (2.2, [0.10, 0.48, 0.52]),
                (3.4, [0.05, 0.22, 0.50]),
            ],
        ),
        Diagnostic::Vegetation => [
            env.grass * 0.55,
            env.woody * env.leaf,
            0.16 + env.needle * 0.6,
        ],
        Diagnostic::Snow => {
            let ground = ramp(
                env.temperature,
                [
                    (-10.0, [0.30, 0.36, 0.46]),
                    (0.0, [0.20, 0.26, 0.30]),
                    (10.0, [0.30, 0.34, 0.26]),
                    (25.0, [0.55, 0.38, 0.22]),
                ],
            );
            let frost = env.glacier.max(0.5 * smooth(-1.8, -8.0, env.temperature));
            mix_color(
                mix_color(ground, [0.62, 0.86, 0.96], frost),
                [0.90, 0.96, 1.0],
                snow,
            )
        }
    }
}

pub(super) fn water(channel: Diagnostic, land: MaterialSample, wet: &mut MaterialSample) {
    let open = match channel {
        Diagnostic::Vegetation if wet.liquid > 0.0 => [0.0, 0.0, 0.13],
        Diagnostic::Snow => [0.08, 0.17, 0.24],
        _ => return,
    };
    let cover = (wet.liquid + wet.ice).min(1.0);
    if cover > 0.0 {
        let surface = mix_color(open, [0.85, 0.94, 1.0], wet.ice / cover);
        wet.albedo = mix_color(land.albedo, surface, cover);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn palettes_use_sampled_environment_and_seasonal_cover() {
        let env = DiagnosticSample {
            moisture: 2.2,
            grass: 0.4,
            woody: 0.6,
            leaf: 0.5,
            needle: 0.8,
            ..DiagnosticSample::default()
        };
        let close = |actual: Color, expected: Color| {
            assert!(
                actual
                    .into_iter()
                    .zip(expected)
                    .all(|(a, b)| (a - b).abs() < 1e-6)
            );
        };
        close(land(Diagnostic::Moisture, env, 0.0), [0.10, 0.48, 0.52]);
        let vegetation = land(Diagnostic::Vegetation, env, 0.0);
        assert!((vegetation[0] - 0.22).abs() < 1e-6);
        assert!((vegetation[1] - 0.30).abs() < 1e-6);
        assert!((vegetation[2] - 0.64).abs() < 1e-6);
        close(land(Diagnostic::Snow, env, 1.0), [0.90, 0.96, 1.0]);
    }

    #[test]
    fn snow_diagnostic_keeps_water_and_ice_planes() {
        let land = MaterialSample::default();
        let mut wet = MaterialSample { ice: 1.0, ..land };
        water(Diagnostic::Snow, land, &mut wet);
        assert_eq!(wet.albedo, [0.85, 0.94, 1.0]);
        assert_eq!((wet.liquid, wet.ice), (0.0, 1.0));
    }
}
