//! Shore-distance swell and surf from terrainRenderV2Coast.ts.

use super::super::{dot, length, smooth};
use super::math::{mix, noise, offset, rgb};
use super::{WaterGrid, WaterSite};
use crate::forest::forest_hash;
use std::f32::consts::TAU;

pub(super) fn sea_cover(site: WaterSite) -> f32 {
    let ramp = (site.footprint * length(site.gradient)).max(1e-4);
    1.0 - (site.height / ramp + 0.5).clamp(0.0, 1.0)
}

pub(super) struct Coast<'a> {
    distance: WaterGrid<'a, f32>,
    turn: [f32; 2],
    wavelength: f32,
    strength: f32,
}

pub(super) struct Surf {
    pub color: [f32; 3],
    pub foam: f32,
    pub wave_slope: [f32; 2],
}

impl<'a> Coast<'a> {
    pub(super) fn new(distance: WaterGrid<'a, f32>, seed: u32, strength: f32) -> Self {
        let hash = forest_hash(7, 3, 1, seed.wrapping_add(771));
        let turn = 0.6 * ((hash & 1023) as f32 / 1023.0 - 0.5);
        let (sin, cos) = turn.sin_cos();
        Self {
            distance,
            turn: [cos, sin],
            wavelength: 95.0 + 60.0 * ((hash >> 10) & 255) as f32 / 255.0,
            strength: strength.clamp(0.0, 2.0),
        }
    }

    pub(super) fn apply(&self, color: [f32; 3], site: WaterSite, seed: u32, open: f32) -> Surf {
        let mut surf = Surf {
            color,
            foam: 0.0,
            wave_slope: [0.0; 2],
        };
        if self.strength <= 0.0 || open <= 0.0 {
            return surf;
        }
        let here = self.distance.quad(site.world, |v| v);
        let distance = here.value();
        if !(-200.0..=1800.0).contains(&distance) {
            return surf;
        }
        let gradient = here.gradient(self.distance.spacing);
        let gradient_length = length(gradient);
        let [nx, ny] = gradient.map(|v| v / gradient_length.max(1e-5));
        let [cos, sin] = self.turn;
        let up = [cos * nx - sin * ny, sin * nx + cos * ny];
        let ahead = |reach| {
            self.distance
                .quad(offset(site.world, up, reach), |v| v)
                .value()
        };
        let exposure = smooth(-40.0, 220.0, ahead(300.0))
            * mix(0.3, 1.0, smooth(-40.0, 450.0, ahead(900.0)))
            * self.strength;
        if exposure < 0.01 {
            return surf;
        }
        let slope = length(site.gradient).max(0.004);
        let cell = self.distance.spacing;
        let d = mix(
            ((-site.height).max(0.0) / slope).min(3.0 * cell),
            distance.max(0.0),
            smooth(cell, 3.0 * cell, distance),
        );
        let fp = site.footprint;
        let shoaling = 450.0;
        let l0 = self.wavelength;
        let wavelength = (l0 * (d.min(shoaling) / shoaling).sqrt()).max(6.0);
        let mut phase = if d < shoaling {
            2.0 * (shoaling * d).sqrt() / l0
        } else {
            (shoaling + d) / l0
        };
        let resolved = (1.0 - smooth(wavelength / 40.0, wavelength / 16.0, fp))
            * mix(1.0, 0.35, smooth(1.0, 2.5, fp))
            * (1.0 - smooth(2.5, 4.5, fp));
        let width = mix(5.0, 26.0, 1.0 - smooth(0.04, 0.5, slope)) * exposure.min(1.0);
        let band = width.max(1.2 * fp);
        if resolved <= 0.0 && d >= band {
            return surf;
        }

        let at = |scale, salt| noise(site.world.map(|v| v / scale), seed.wrapping_add(salt));
        let warp = at(5.0 * l0, 773);
        let segment = at(2.0 * l0, 774);
        phase += 0.18 * warp;
        let pieces = smooth(-0.15, 0.7, segment);
        let (phase_sin, phase_cos) = (TAU * phase).sin_cos();
        let crest = 0.5 + 0.5 * phase_cos;
        if resolved > 0.0 {
            let luma = dot([color[0], color[1]], [0.3, 0.55]) + 0.15 * color[2];
            let dark = (1.0 - smooth(0.42, 0.68, luma))
                * mix(0.2, 1.0, smooth(-0.02, 0.10, color[2] - color[0]));
            let ridge = smooth(0.6, 0.92, gradient_length);
            let strength = (0.15 + 0.85 * pieces)
                * resolved
                * ridge
                * (1.0 - smooth(250.0, 800.0, d))
                * smooth(0.0, 8.0, d);
            let swell = 0.05 * exposure * (crest * crest - 0.375) * strength * dark * open;
            let tint = [0.85, 0.95, 1.0];
            surf.color = std::array::from_fn(|i| color[i] + swell * tint[i]);
            // A static surface profile for the light pass, following the same crests.
            surf.wave_slope = [nx, ny].map(|v| -v * phase_sin * strength * exposure * 0.08);
        }
        if d < band {
            let line = 1.0 - smooth(0.4 * band, band, d);
            let breaking = mix(
                0.3,
                smooth(0.55, 0.95, crest),
                1.0 - smooth(wavelength / 12.0, wavelength / 5.0, fp),
            );
            let swash = (1.0 - smooth(0.1 * band, 0.3 * band, d))
                * smooth(-0.1, 0.6, segment + 0.4 * warp)
                * pieces;
            let keep = 1.0 - smooth(0.6, 1.5, fp);
            let holes = if keep > 0.0 {
                mix(0.45, smooth(-0.3, 0.9, at(3.5, 775)), keep)
            } else {
                0.45
            };
            surf.foam = line
                * (width / band)
                * (0.75 * breaking * pieces).max(0.6 * swash)
                * holes
                * exposure.min(1.0);
            surf.color = rgb(
                surf.color,
                [0.84, 0.88, 0.87],
                (0.7 * surf.foam).min(0.7) * open,
            );
        }
        surf
    }
}
