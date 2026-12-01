//! Analytic water geometry for one tile, including its guard pixels.

use super::super::{MaterialError, Tile, dot, length, smooth};
use super::{RiverWidth, math::mix};

#[cfg(test)]
#[path = "river_tests.rs"]
mod tests;

const BIN_PIXELS: usize = 8;

pub(super) fn fit_response(footprint: f32) -> f32 {
    smooth(4.0, 5.5, footprint) * (1.0 - smooth(8.0, 16.0, footprint))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Channel,
    Plume,
    Inlet,
}

struct Capsule {
    start: [f32; 2],
    end: [f32; 2],
    axis: [f32; 2],
    tangent: [f32; 2],
    metres: f32,
    radius: [f32; 2],
    display_radius: [f32; 2],
    coverage_bias: [f32; 2],
    running: f32,
    marker: f32,
    open_or_skew: f32,
    bend: [f32; 2],
    run: f32,
    kind: Kind,
}

/// Per-tile list of the GPU's tapered river instances, indexed in small bins.
pub struct RiverTile {
    first: [f32; 2],
    footprint: f32,
    size: usize,
    bins_per_side: usize,
    bins: Vec<Vec<usize>>,
    capsules: Vec<Capsule>,
    authored_ice: bool,
}

impl RiverTile {
    /// Records match the GPU instance layout. Widths are full widths in metres.
    #[cfg(test)]
    pub(crate) fn new(tile: Tile, records: &[[f32; 12]]) -> Self {
        Self::try_new(tile, records, RiverWidth::Physical, None).unwrap()
    }

    pub(in crate::material) fn try_new(
        tile: Tile,
        records: &[[f32; 12]],
        width: RiverWidth,
        look: Option<&super::WaterLook>,
    ) -> Result<Self, MaterialError> {
        const MAX_BIN_ENTRIES: usize = 2 * 1024 * 1024;
        let mut entries = 0;
        let bins_per_side = tile.size.div_ceil(BIN_PIXELS);
        let cave = matches!(look, Some(super::WaterLook::Cave));
        let fp = tile.metres_per_pixel;
        let fit = fit_response(fp);
        let recovery =
            mix(0.26, 0.37, fit) * fp * smooth(1.0, 4.0, fp) * (1.0 - smooth(8.0, 16.0, fp));
        let resolved_width = mix(1.5, 2.2, fit);
        let mut result = Self {
            first: tile.world(0, 0),
            footprint: tile.metres_per_pixel,
            size: tile.size,
            bins_per_side,
            bins: if records.is_empty() {
                Vec::new()
            } else {
                (0..bins_per_side * bins_per_side)
                    .map(|_| Vec::new())
                    .collect()
            },
            capsules: Vec::with_capacity(records.len()),
            authored_ice: matches!(look, Some(super::WaterLook::Multiscale { .. })),
        };
        for &record in records {
            let Some(mut capsule) = Capsule::new(record) else {
                continue;
            };
            if cave && capsule.kind == Kind::Channel {
                capsule.running = 1.0;
            }
            if capsule.kind == Kind::Channel {
                capsule.display_radius = capsule.radius.map(|r| width.radius(r, fp));
                if width == RiverWidth::Physical && !cave && capsule.running > 0.0 {
                    // Fixed-grid texels then pass through a bilinear display filter. Recover
                    // the lost wet coverage from channels up to two texels wide at fit.
                    // Resolved banks, root clearance, mouths and dry beds keep their geometry.
                    capsule.coverage_bias = capsule
                        .radius
                        .map(|r| recovery * (1.0 - smooth(0.5, resolved_width, 2.0 * r / fp)));
                }
            }
            let [a, b] = capsule.display_radius;
            let radius = a.max(b);
            let padding = match capsule.kind {
                Kind::Channel => radius + bank_reach(result.footprint) * 1.25 + result.footprint,
                Kind::Plume => std::f32::consts::SQRT_2 * (radius + result.footprint),
                Kind::Inlet => radius + result.footprint,
            };
            let bin = |axis: usize, edge: f32| -> i32 {
                ((edge - result.first[axis]) / (result.footprint * BIN_PIXELS as f32)).floor()
                    as i32
            };
            let x = bin(0, capsule.start[0].min(capsule.end[0]) - padding).max(0)
                ..=bin(0, capsule.start[0].max(capsule.end[0]) + padding)
                    .min(bins_per_side as i32 - 1);
            let y = bin(1, capsule.start[1].min(capsule.end[1]) - padding).max(0)
                ..=bin(1, capsule.start[1].max(capsule.end[1]) + padding)
                    .min(bins_per_side as i32 - 1);
            entries += x.clone().count() * y.clone().count();
            if entries > MAX_BIN_ENTRIES {
                return Err(MaterialError::InvalidCapsules);
            }
            for row in y {
                for col in x.clone() {
                    result.bins[row as usize * bins_per_side + col as usize]
                        .push(result.capsules.len());
                }
            }
            result.capsules.push(capsule);
        }
        Ok(result)
    }

    fn candidates(&self, world: [f32; 2]) -> impl Iterator<Item = &Capsule> {
        let [x, y] = std::array::from_fn(|i| {
            ((world[i] - self.first[i]) / (self.footprint * BIN_PIXELS as f32)) as usize
        });
        (x < self.bins_per_side && y < self.bins_per_side)
            .then(|| self.bins.get(y * self.bins_per_side + x))
            .flatten()
            .into_iter()
            .flatten()
            .map(|&i| &self.capsules[i])
    }

    /// Physical running coverage for terrain and crown roots.
    /// Screen-width inks do not change the terrain that supports them.
    pub fn coverage(&self, world: [f32; 2], footprint: f32) -> f32 {
        running_cover(self.candidates(world), world, footprint)
    }

    pub(in crate::material) fn root_is_dry(&self, world: [f32; 2]) -> bool {
        // A crown over a tile edge can be rooted in the adjoining tile, even
        // when this region is one of the worker's internal bake quadrants.
        let inside = (0..2).all(|i| {
            let pixel = (world[i] - self.first[i]) / self.footprint + 0.5;
            (0.0..self.size as f32).contains(&pixel)
        });
        let cover = if inside {
            self.coverage(world, self.footprint)
        } else {
            let nearest = self.capsules.iter().filter(|capsule| {
                let pad = capsule.radius[0].max(capsule.radius[1]) + 0.5 * self.footprint;
                (0..2).all(|i| {
                    world[i] >= capsule.start[i].min(capsule.end[i]) - pad
                        && world[i] <= capsule.start[i].max(capsule.end[i]) + pad
                })
            });
            running_cover(nearest, world, self.footprint)
        };
        cover < 0.05
    }

    pub(super) fn channel(&self, world: [f32; 2], footprint: f32) -> Channel {
        let mut out = Channel::default();
        let mut nearest: Option<(Section, f32)> = None;
        let mut core = 0.0_f32;
        let mut scour = 0.0_f32;
        let mut open = 0.0_f32;
        let mut wet_bank = f32::NEG_INFINITY;
        for capsule in self.candidates(world).filter(|c| c.kind == Kind::Channel) {
            let mut section = capsule.point(world);
            let [a, b] = capsule.display_radius;
            section.radius = mix(a, b, section.progress);
            let bank = section.bank();
            if nearest.is_none_or(|(hit, _)| bank > hit.bank()) {
                nearest = Some((section, capsule.running));
            }
            let alpha = section.coverage(footprint);
            let [a, b] = capsule.coverage_bias;
            let bias = mix(a, b, section.progress);
            let wet_alpha = if bias > 0.0 {
                bank_alpha(section.radius + bias, section.distance, footprint)
            } else {
                alpha
            };
            if wet_alpha <= 0.0 {
                continue;
            }
            let running = capsule.running;
            let dry = 1.0 - running;
            let wet = wet_alpha * running;
            out.liquid = out.liquid.max(wet);
            out.bed = out.bed.max(alpha * dry);
            if self.authored_ice {
                open = open.max(alpha * capsule.open_or_skew.clamp(0.0, 1.0));
            }
            if running > 0.0 {
                wet_bank = wet_bank.max(bank);
                let [depth, foam] = capsule.optics(section, world, footprint);
                core = core.max(wet * depth);
                out.foam = out.foam.max(wet * foam);
            }
            if dry > 0.0 {
                out.bed_interior = out.bed_interior.max(smooth(0.0, footprint, bank));
                let hollow = noise(world.map(|x| x / 39.0));
                let spread = 2.0 * section.radius * capsule.marker / 0.45;
                let pool = smooth(0.97, 1.14, spread) * smooth(0.26, 0.77, hollow);
                let radius = (section.radius / footprint).max(0.5) * (0.11 + 0.34 * pool);
                let d = section.distance / footprint;
                let damp =
                    (-1.4 * d * d / (radius * radius + 0.25)).exp2() * (radius / 0.65).min(1.0);
                let gutter = damp * (0.58 + 0.42 * pool);
                scour = scour.max(alpha * dry * gutter);
                out.pools = out
                    .pools
                    .max(alpha * dry * 0.65 * smooth(0.67, 0.99, gutter));
            }
        }
        if out.liquid > 0.0 {
            out.bank = wet_bank;
            out.depth = core / out.liquid;
            out.foam /= out.liquid;
        }
        if out.bed > 0.0 {
            out.scour = scour / out.bed;
            // The thread and its exposed bed are separate surfaces at fit scale.
            out.bed *= 1.0 - out.liquid;
            out.pools *= 1.0 - out.liquid;
        }
        let wet = out.liquid.max(out.pools);
        if self.authored_ice && wet > 0.0 {
            out.freeze = 1.0 - (open / wet).min(1.0);
        }
        if let Some((section, running)) = nearest.filter(|_| out.liquid < 0.999) {
            let max_reach = bank_reach(footprint) * 1.25 + footprint;
            if section.bank() > -max_reach {
                let reach = bank_reach(footprint) * mix(0.3, 1.25, noise(world.map(|x| x / 43.0)));
                let bank = (1..=3)
                    .map(|i| {
                        let d = (section.distance - reach * i as f32 / 3.0).max(0.0);
                        bank_alpha(section.radius, d, footprint)
                    })
                    .sum::<f32>()
                    / 3.0;
                out.damp = 0.55 * bank * bank * (1.0 - out.liquid - out.bed).max(0.0);
                out.damp_running = running;
            }
        }
        out
    }

    pub(super) fn mouth(&self, world: [f32; 2], footprint: f32, lake: bool) -> f32 {
        let kind = if lake { Kind::Inlet } else { Kind::Plume };
        self.candidates(world)
            .filter(|c| c.kind == kind)
            .fold(0.0_f32, |share, capsule| {
                let concentration = if lake {
                    let section = capsule.point(world);
                    section.coverage(footprint)
                        * (1.0 - smooth(0.56, 1.0, section.progress))
                        * (1.0
                            - smooth(
                                0.68,
                                1.04,
                                section.distance / section.radius.max(0.5 * footprint),
                            ))
                } else {
                    capsule.plume(world, footprint)
                };
                share.max(concentration)
            })
    }
}

fn running_cover<'a>(
    candidates: impl Iterator<Item = &'a Capsule>,
    world: [f32; 2],
    footprint: f32,
) -> f32 {
    candidates
        .filter(|c| c.kind == Kind::Channel && c.running > 0.0)
        .fold(0.0_f32, |cover, capsule| {
            cover.max(capsule.point(world).coverage(footprint) * capsule.running)
        })
}

/// Water, exposed gravel and bank damp remain distinct when a narrow thread
/// and its broader bankfull bed fall within the same output texel.
#[derive(Default)]
pub(super) struct Channel {
    pub liquid: f32,
    pub bed: f32,
    pub pools: f32,
    pub damp: f32,
    pub damp_running: f32,
    pub bank: f32,
    pub depth: f32,
    pub foam: f32,
    pub scour: f32,
    pub bed_interior: f32,
    pub freeze: f32,
}

#[derive(Clone, Copy)]
struct Section {
    progress: f32,
    radius: f32,
    distance: f32,
    across: f32,
}

impl Section {
    fn bank(self) -> f32 {
        self.radius - self.distance
    }

    fn coverage(self, footprint: f32) -> f32 {
        bank_alpha(self.radius, self.distance, footprint)
    }
}

impl Capsule {
    fn new(record: [f32; 12]) -> Option<Self> {
        let [
            x,
            y,
            end_x,
            end_y,
            width,
            end_width,
            running,
            open_or_skew,
            marker,
            bend0,
            bend1,
            run,
        ] = record;
        if !record.into_iter().all(f32::is_finite) || width.max(end_width) <= 0.0 {
            return None;
        }
        let axis = [end_x - x, end_y - y];
        let metres = length(axis);
        let radius = [width.max(0.0) * 0.5, end_width.max(0.0) * 0.5];
        Some(Self {
            start: [x, y],
            end: [end_x, end_y],
            axis,
            tangent: if metres > 1e-6 {
                axis.map(|v| v / metres)
            } else {
                [1.0, 0.0]
            },
            metres,
            radius,
            display_radius: radius,
            coverage_bias: [0.0; 2],
            running: running.clamp(0.0, 1.0),
            marker,
            open_or_skew,
            bend: [bend0, bend1],
            run,
            kind: if marker < -1.5 {
                Kind::Inlet
            } else if marker < 0.0 {
                Kind::Plume
            } else {
                Kind::Channel
            },
        })
    }

    fn point(&self, world: [f32; 2]) -> Section {
        let delta = [world[0] - self.start[0], world[1] - self.start[1]];
        let [tx, ty] = self.tangent;
        let along = dot(delta, self.tangent);
        let orthogonal = [-ty, tx];
        let across = dot(delta, orthogonal);
        // The GPU interpolates width at the clamped axis projection and uses
        // radial distance to that point through a round cap.
        let progress = (along / self.metres.max(1e-6)).clamp(0.0, 1.0);
        let radial = std::array::from_fn(|i| delta[i] - self.axis[i] * progress);
        let distance = length(radial);
        Section {
            progress,
            radius: mix(self.radius[0], self.radius[1], progress),
            distance,
            across,
        }
    }

    fn optics(&self, p: Section, world: [f32; 2], footprint: f32) -> [f32; 2] {
        let radius = p.radius.max(0.5 * footprint);
        let mut depth = 0.77;
        if radius > 1.3 * footprint {
            let side = (p.across / radius).clamp(-1.0, 1.0);
            let bend = mix(self.bend[0], self.bend[1], p.progress);
            let bed = 1.0 - (p.distance / radius).min(1.0).powf(2.8);
            let run = self.run + p.progress * self.metres;
            let bars = noise([run / 42.0, p.across / 8.0 + 1.7 * noise([run / 99.0, 0.7])]);
            let resolved = 1.0 - smooth(0.7, 2.9, footprint);
            let filament = noise([run / 24.0 + 0.7 * bars, p.across / 2.9 + 3.1 * bars]);
            let streak = smooth(0.48, 0.82, filament) * smooth(0.26, 0.67, bars) * resolved;
            let cut = (bed * (-2.8 * bend * side + 0.9 * (bars - 0.55)).exp2()).min(1.0);
            depth = mix(
                depth,
                cut * (1.0 - 0.29 * streak),
                smooth(1.3, 5.0, radius / footprint),
            );
        }
        let mut foam = 0.0;
        if self.marker > 0.0 && footprint < 2.0 && p.bank() > 0.4 {
            let pocket = noise(world.map(|v| v * 0.049));
            let q = [
                dot(world, [0.19, 0.12]) + 2.7 * pocket,
                dot(world, [-0.26, 0.41]) - 1.3 * pocket,
            ];
            let crest = 1.0 - smooth(0.025, 0.14, (noise(q) - 0.54).abs());
            foam = self.marker / 0.45
                * smooth(0.48, 0.80, pocket)
                * crest
                * smooth(0.4, 2.0, p.bank())
                * (1.0 - smooth(0.45, 2.0, footprint));
        }
        let core = 0.30 * depth + 0.70 * foam;
        [(core / 0.30).min(1.0), ((core - 0.30) / 0.70).max(0.0)]
    }

    fn plume(&self, world: [f32; 2], footprint: f32) -> f32 {
        let delta = [world[0] - self.start[0], world[1] - self.start[1]];
        let [tx, ty] = self.tangent;
        let along = dot(delta, self.tangent);
        let across = dot(delta, [-ty, tx]);
        let limit = self.radius[0].max(self.radius[1]) + footprint;
        let width = (2.0 * self.radius[0]).max(1.0);
        if along < (-limit).max(-1.5 * width) || along > self.metres + limit || across.abs() > limit
        {
            return 0.0;
        }
        let travel = (along - self.open_or_skew * across.clamp(-0.5 * width, 0.5 * width)).max(0.0);
        let t = travel / self.metres.max(1.0);
        if t >= 1.0 {
            return 0.0;
        }
        let [x, y] = self.start.map(|v| v / 197.0);
        let drift = 2.0 * noise([x, y]) - 1.0;
        let current = noise([x + t * 2.7, y + 4.1]) - 0.5;
        let sweep = travel * (0.36 * drift + 0.52 * current);
        let spread = 0.5 * width + travel * (0.24 + 0.14 * noise([x + 3.2, y + t * 3.0]));
        let mut lateral = (across - sweep) / spread;
        let eddy = noise([x + t * 4.0, y + lateral * 1.4]);
        lateral += (travel / width).min(1.0)
            * (0.52 * (eddy - 0.5)
                + 0.23 * (noise([x + t * 8.0 + eddy, y + lateral * 2.3 + eddy]) - 0.5));
        let softness = ((footprint / width).max(0.025) + travel / width * 0.55).clamp(0.025, 1.0);
        let sides = 1.0 - smooth(1.0 - softness, 1.0 + 0.60 * softness, lateral.abs());
        self.running * sides * (-2.6 * t).exp2() * (1.0 - smooth(0.62, 1.0, t))
    }
}

fn bank_reach(footprint: f32) -> f32 {
    7.0_f32.clamp(1.5 * footprint, 6.0 * footprint)
}

fn bank_alpha(radius: f32, distance: f32, footprint: f32) -> f32 {
    // Satellite selects physical widths in RIVER_VS. RIVER_FS's half-pixel
    // bank ramp gives even a very narrow stream half coverage on its axis.
    (0.5 + (radius - distance) / footprint).clamp(0.0, 1.0)
}

pub(super) fn noise(p: [f32; 2]) -> f32 {
    let [x, y] = p.map(|v| v.floor() as i32);
    let [u, v] = p.map(|v| {
        let f = v - v.floor();
        f * f * (3.0 - 2.0 * f)
    });
    let hash = |x: i32, y: i32| {
        let h = (x as u32).wrapping_mul(0x9e3779b9) ^ (y as u32).wrapping_mul(0x85ebca6b);
        let h = (h ^ (h >> 16)).wrapping_mul(0x7feb352d);
        (h >> 8) as f32 / 16777216.0
    };
    let (a, b) = (x.wrapping_add(1), y.wrapping_add(1));
    mix(
        mix(hash(x, y), hash(a, y), u),
        mix(hash(x, b), hash(a, b), u),
        v,
    )
}
