use super::super::{LandSite, MaterialSample, climate::ClimateZone, mix_color, smooth, tint};

/// Average pigment of the crown-free ground at footprints that blend litter and leaf cover.
pub(in crate::material) fn finish_land(
    site: LandSite,
    zone: Option<ClimateZone>,
    material: &mut MaterialSample,
) {
    let pigment = match zone.unwrap_or(ClimateZone::Temperate) {
        ClimateZone::Temperate | ClimateZone::Continental => [0.950, 0.953, 0.955],
        ClimateZone::Tropical | ClimateZone::Wetland => [0.965, 0.935, 0.957],
        _ => return,
    };
    let cover = smooth(0.9, 4.0, site.footprint)
        * (1.0 - material.snow)
        * (1.0 - site.sand)
        * (1.0 - site.beach);
    material.albedo = mix_color(material.albedo, tint(material.albedo, pigment), cover);
}
