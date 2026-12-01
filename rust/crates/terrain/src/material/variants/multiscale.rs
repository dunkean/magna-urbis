use super::super::{
    LandSite, MaterialSample, Point, ground_detail, land::noise, length, mix, mix_color, smooth,
    tint, unit,
};
use super::{LandClassCover, LandContext, neural};

pub(super) fn apply(land: LandContext, material: &mut MaterialSample) {
    let surface = land.site.surface;
    let grade = length(surface.gradient);
    let temperature = land.temperature - 0.0065 * surface.height.max(0.0);
    let wet = smooth(250.0, 1400.0, land.rainfall);
    let exposed = 1.0 - material.snow;
    let rock = smooth(0.25, 0.9, grade) * exposed;
    let grass = wet
        * smooth(-8.0, 4.0, temperature)
        * (1.0 - smooth(28.0, 42.0, temperature))
        * (exposed - rock);
    let soil = exposed - rock - grass;
    let cover = [rock, soil, grass, material.snow];
    let weight = |values: [f32; 4]| {
        cover
            .into_iter()
            .zip(values)
            .map(|(a, b)| a * b)
            .sum::<f32>()
    };
    let gain = smooth(0.025, 0.18, grade)
        * smooth(0.0, 2.0, surface.height)
        * weight([1.0, 0.16, 0.045, 0.018]);
    let (detail, variance) = ground_detail::field(
        land.site.world,
        land.seed,
        land.site.footprint,
        smooth(-0.5, 0.0, surface.height),
        rock,
    );
    let form = (detail[0] * 18.0).clamp(-1.0, 1.0);
    let cavity = (-detail[0] * 20.0).clamp(0.0, 1.0) * rock;
    let macro_color = neural::macro_color(&LandContext { woods: 0.0, ..land }, material.snow);
    let rock_tone = mix_color(macro_color, material.albedo, 0.7);
    let soil_tone = mix_color(macro_color, material.albedo, 0.18);
    let grass_tone = tint(macro_color, [0.94, 0.94, 0.91]);
    let snow_tone = mix_color(macro_color, [0.87, 0.91, 0.95], 0.35);
    let relief = (1.0 + form * weight([0.12, 0.055, 0.045, 0.012])) * (1.0 - cavity * 0.11);
    material.albedo = std::array::from_fn(|i| {
        (relief * weight([rock_tone[i], soil_tone[i], grass_tone[i], snow_tone[i]]))
            .clamp(0.015, 0.96)
    });
    material.normal = unit([
        -surface.gradient[0] - gain * detail[1],
        -surface.gradient[1] - gain * detail[2],
        1.0,
    ]);
    material.height = surface.height + detail[0] * gain;
    let roughness = weight([0.52, 0.83, 0.91, 0.76]) - wet * exposed * (0.08 * soil + 0.1 * cavity)
        + 0.025 * rock * form;
    material.roughness = (roughness.clamp(0.38, 0.98).powi(4) + gain * gain * variance)
        .sqrt()
        .sqrt()
        .clamp(0.38, 0.98);
}

/// The brush is a paint layer on the terrain, with a filtered pigment between its strokes.
pub(super) fn finish_brushes(
    site: LandSite,
    land_class: LandClassCover,
    material: &mut MaterialSample,
) {
    let wood = smooth(0.22, 0.62, site.woodland_cover);
    let filtered = smooth(0.7, 6.0, site.footprint) * (1.0 - material.snow);
    let wash = mix(0.015, 0.045, filtered) * wood * smooth(0.0, 0.32, material.canopy);
    material.albedo = mix_color(material.albedo, [0.65, 0.71, 0.50], wash);
    let natural = mix_color([0.950, 0.919, 0.981], [1.003, 1.025, 0.971], wood);
    let pigment = land_class.blend(natural, [1.002, 0.963, 1.014], [1.16, 1.04, 1.23]);
    let dry = (1.0 - site.beach) * (1.0 - site.water_coverage);
    material.albedo = mix_color(
        material.albedo,
        tint(material.albedo, pigment),
        filtered * dry,
    );
    material.height = mix(
        material.height,
        site.height,
        smooth(0.0, 0.15, material.canopy),
    );
}

/// Seeded brush silhouette and luminance at the existing crown candidate.
pub(in crate::material) fn brush(
    delta: Point,
    radius: f32,
    spacing: f32,
    aa: f32,
    id: u32,
    needle: bool,
) -> [f32; 2] {
    let extent = (1.22 * radius).min(1.12 * spacing);
    let mut local = delta.map(|v| v / extent.max(0.001));
    if local[0].abs().max(local[1].abs()) > 1.0 {
        return [0.0, 0.5];
    }
    if id & 1 != 0 {
        local[0] = -local[0];
    }
    let q = [
        local[0] * if needle { 1.24 } else { 1.03 },
        local[1] - 0.025,
    ];
    let coarse = noise([3.5 * q[0], 3.5 * q[1], 0.0], id);
    let fine = noise([10.0 * q[0], 10.0 * q[1], 0.0], id.wrapping_add(1));
    let softness = (aa / extent).clamp(0.04, 0.5);
    let edge = 0.79 + 0.16 * coarse + 0.04 * fine - length(q);
    let pigment = smooth(-softness, softness, edge);
    let ink = (0.54 + 0.17 * coarse + 0.05 * fine - 0.11 * q[1]).clamp(0.0, 1.0);
    [pigment, ink]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stamps_are_seeded_and_fit_the_crown_footprint() {
        let at = [0.7, -0.8];
        let spruce = brush(at, 2.5, 4.0, 0.2, 17, true);
        assert_eq!(spruce, brush(at, 2.5, 4.0, 0.2, 17, true));
        assert_ne!(spruce, brush(at, 2.5, 4.0, 0.2, 19, true));
        assert_eq!(brush([7.0, 0.0], 2.5, 4.0, 0.2, 17, true), [0.0, 0.5]);
    }
}
