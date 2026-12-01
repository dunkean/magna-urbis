use super::super::{
    Color, LandSite, MaterialSample, climate::ClimateZone, dot3, land::noise, mix, mix_color,
    smooth, tint,
};

#[derive(Clone, Copy, Debug, Default)]
pub struct PaperContext {
    pub woods_far: f32,
    pub woods_near: f32,
    pub commons: f32,
    pub tended: f32,
    pub bare_ink: f32,
}

pub(super) fn apply(
    site: LandSite,
    seed: u32,
    zone: Option<ClimateZone>,
    autumn: f32,
    paper: Color,
    grain: f32,
    material: &mut MaterialSample,
) {
    let color = material.albedo;
    let lightness = dot3(color, [0.30, 0.59, 0.11]);
    let wood =
        (1.0 - smooth(0.19, 0.31, lightness)) * (1.0 - smooth(0.0, 0.07, color[0] - color[1]));
    let mut open = mix_color(
        [0.60, 0.55, 0.38],
        [0.80, 0.74, 0.57],
        smooth(0.25, 0.60, lightness),
    );
    open = tint(
        open,
        color.map(|v| mix(1.0, (v / lightness.max(0.05)).clamp(0.75, 1.25), 0.25)),
    );
    let forest = mix_color(
        [0.16, 0.18, 0.05],
        [0.31, 0.33, 0.12],
        smooth(0.06, 0.30, lightness),
    );
    let occupation = site.paper_wash;
    let share = smooth(0.40, 0.74, occupation.woods_far);
    let near = smooth(0.40, 0.74, occupation.woods_near);
    let shade = mix(share, near, 0.5) * (1.0 - 0.85 * occupation.tended);
    open = mix_color(open, [0.47, 0.45, 0.27], 0.6 * occupation.commons);
    open = mix_color(open, [0.33, 0.34, 0.16], shade * 0.9);
    let forest = mix_color(
        mix_color(forest, [0.40, 0.39, 0.20], 0.75),
        forest,
        smooth(0.15, 0.9, share),
    );
    let mut pigment = mix_color(open, forest, wood);
    if matches!(zone, None | Some(ClimateZone::Temperate)) {
        // A little more ink settles where the temperate woodland washes overlap.
        pigment = pigment.map(|v| v * (1.0 - 0.025 * shade * (1.0 - material.snow)));
    }
    let wash = mix_color(pigment, [0.26, 0.235, 0.21], occupation.bare_ink);
    let wavelength = (site.footprint * 2.3).max(0.4);
    let fibre = if grain > 0.0 {
        let [x, y] = site.world.map(|v| v / wavelength);
        1.0 + grain * noise([x, y, 0.0], seed.wrapping_add(1151))
    } else {
        1.0
    };
    let paper_tint = std::array::from_fn(|i| paper[i] / ([238.0, 226.0, 195.0][i] / 255.0));
    let wash = tint(wash, paper_tint).map(|v| v * fibre);
    let luma = [0.2126, 0.7152, 0.0722];
    let hue = color.map(|v| v * dot3(wash, luma) / dot3(color, luma).max(0.02));
    material.albedo = mix_color(wash, hue, autumn * material.canopy);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wash_preserves_relief_and_responds_to_paper_color() {
        let site = LandSite::default();
        let pigment = MaterialSample {
            albedo: [0.40, 0.42, 0.23],
            canopy: 0.15,
            height: 91.0,
            ..Default::default()
        };
        let mut warm = pigment;
        let mut cool = pigment;
        apply(site, 32, None, 0.0, [0.93, 0.89, 0.76], 0.022, &mut warm);
        apply(site, 32, None, 0.0, [0.76, 0.89, 0.97], 0.022, &mut cool);
        assert!(warm.albedo[0] > cool.albedo[0]);
        assert!(warm.albedo[2] < cool.albedo[2]);
        assert_eq!(warm.canopy, pigment.canopy);
        assert_eq!(warm.height, pigment.height);
        assert_eq!(warm.normal, pigment.normal);
    }
}
