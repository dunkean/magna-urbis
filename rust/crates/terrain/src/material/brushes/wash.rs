use super::{BrushAtlas, BrushClimate, Illustration, Inputs, Landuse};
use crate::material::{Color, Point, length, mix_color, smooth};

pub(super) fn hash(x: i32, y: i32, seed: u32) -> f64 {
    let mut h = (x as u32).wrapping_mul(0x9e3779b9) ^ (y as u32).wrapping_mul(0x85ebca6b) ^ seed;
    h = (h ^ (h >> 16)).wrapping_mul(0x7feb352d);
    h = (h ^ (h >> 15)).wrapping_mul(0x846ca68b);
    f64::from(h ^ (h >> 16)) / 4294967296.0
}

fn pigment_hash(x: i32, y: i32, seed: u32) -> f64 {
    let h = (x as u32).wrapping_mul(0x9e3779b9) ^ (y as u32).wrapping_mul(0x85ebca6b) ^ seed;
    let h = (h ^ (h >> 15)).wrapping_mul(0x2c1b3c6d);
    f64::from(h ^ (h >> 13)) / 4294967296.0
}

fn noise_with([x, y]: Point, seed: u32, hash: fn(i32, i32, u32) -> f64) -> f32 {
    let (ix, iy) = (x.floor() as i32, y.floor() as i32);
    let (u, v) = (f64::from(x - x.floor()), f64::from(y - y.floor()));
    let curve = |t| t * t * (3.0 - 2.0 * t);
    let (u, v) = (curve(u), curve(v));
    let (jx, jy) = (ix.wrapping_add(1), iy.wrapping_add(1));
    let top = hash(ix, iy, seed) * (1.0 - u) + hash(jx, iy, seed) * u;
    let bottom = hash(ix, jy, seed) * (1.0 - u) + hash(jx, jy, seed) * u;
    (top * (1.0 - v) + bottom * v) as f32
}

pub(super) fn noise(at: Point, seed: u32) -> f32 {
    noise_with(at, seed, hash)
}

fn pigment(at: Point, seed: u32) -> f32 {
    noise_with(at, seed, pigment_hash)
}

pub(super) struct Cover {
    pub woods: f32,
    pub mountain: f32,
    pub dry: f32,
    pub wet: f32,
    pub snow: f32,
    pub temperature: f32,
}

pub(super) fn cover(
    climate: BrushClimate,
    height: f32,
    slope: f32,
    relief: f32,
    tpi: f32,
) -> Cover {
    let t = climate.temperature - 0.0065 * height;
    let valley = smooth(0.0, -0.12, tpi);
    let ridge = smooth(0.0, 0.12, tpi);
    let humid =
        climate.rainfall / (20.0 * t + 280.0).max(120.0) * (1.0 + 0.7 * valley - 0.18 * ridge);
    let rock = 0.83909965;
    let rock_eff = rock * (0.55 + 0.45 * smooth(0.3, 1.3, humid));
    let exposure = (smooth(rock_eff * 0.5, rock_eff * 1.3, slope) + 0.35 * ridge - 0.3 * valley)
        .clamp(0.0, 1.0);
    let hot = t + 6.0;
    let woods = (smooth(0.65, 2.1, humid)
        * smooth(5.5, 13.5, hot + 0.8 * valley)
        * (1.0 - smooth(rock * 0.9, rock * 1.6, slope))
        * (1.0 - 0.22 * ridge)
        + 0.14 * valley * smooth(2.0, 10.0, hot) * smooth(0.4, 1.2, humid))
        * (1.0 - exposure);
    let rugged = smooth(100.0, 850.0, relief);
    let mountain = (smooth(850.0, 2600.0, height) * (0.45 + 0.55 * rugged))
        .max(smooth(0.2, 0.65, slope) * rugged)
        * (1.0 - 0.94 * valley);
    Cover {
        woods: woods.clamp(0.0, 1.0),
        mountain: mountain.clamp(0.0, 1.0),
        dry: 1.0 - smooth(0.35, 1.0, humid),
        wet: smooth(1.8, 3.5, humid)
            * (1.0 - smooth(0.015, 0.08, slope))
            * (1.0 - smooth(50.0, 250.0, height)),
        snow: smooth(2.5, -2.5, hot) * smooth(60.0, 400.0, climate.rainfall),
        temperature: t - 6.0,
    }
}

fn ink(color: Color) -> Color {
    let grey = 0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2];
    [255.0 - (255.0 - grey) * 0.55; 3]
}

fn over(paper: Color, color: Color, shade: f32, alpha: f32, atlas: BrushAtlas) -> Color {
    let mut color = color.map(|v| v * shade);
    if atlas == BrushAtlas::Ink {
        color = ink(color);
    }
    mix_color(
        paper,
        color.map(|v| (v / 255.0).clamp(0.0, 1.0)),
        alpha.clamp(0.0, 1.0),
    )
}

fn field_tone(tone: u8) -> Color {
    const CROPS: [Color; 7] = [
        [176.0, 190.0, 112.0],
        [198.0, 200.0, 112.0],
        [224.0, 204.0, 120.0],
        [230.0, 190.0, 104.0],
        [210.0, 168.0, 92.0],
        [196.0, 178.0, 120.0],
        [150.0, 116.0, 78.0],
    ];
    CROPS[(usize::from(tone) * 60 / 2295).min(CROPS.len() - 1)]
}

fn holding(
    at: Point,
    [tone, dx, dy, edge]: [u8; 4],
    landuse: Landuse,
    footprint: f32,
) -> (Color, f32) {
    let base = match landuse {
        Landuse::Orchard => [158.0, 172.0, 96.0],
        Landuse::Garden => [150.0, 163.0, 92.0],
        _ => field_tone(tone),
    };
    let angle = (f32::from(dy) / 127.5 - 1.0).atan2(f32::from(dx) / 127.5 - 1.0) * 0.5;
    let (sin, cos) = angle.sin_cos();
    let across = -at[0] * sin + at[1] * cos;
    let furrow = if landuse == Landuse::Orchard {
        1.0
    } else {
        0.5 + 0.5
            * (across * std::f32::consts::PI / 7.0).sin()
            * (1.0 - smooth(3.0, 14.0, footprint))
    };
    let band = pigment([across / 22.0, (at[0] * cos + at[1] * sin) / 140.0], 523);
    let edge = 0.82 + 0.18 * f32::from(edge.min(40)) / 40.0;
    (base, (0.94 + 0.06 * furrow) * (0.93 + 0.12 * band) * edge)
}

pub(super) fn color(
    source: &Inputs<'_>,
    look: &Illustration,
    at: Point,
    height: f32,
    gradient: Point,
    lod: usize,
    footprint: f32,
) -> Color {
    let Some(wash) = look.wash else {
        return look.paper;
    };
    if !source.contains(at) || height <= 0.0 || source.wet(at) {
        return look.paper;
    }
    let landuse = source.landuse(at);
    if landuse == Landuse::Built {
        return look.paper;
    }
    if let Some(detail) = source
        .occupation()
        .and_then(|(_, d)| d)
        .and_then(|d| d.brush_texel(at))
        && detail[3] > 0
    {
        let (color, shade) = holding(at, detail, landuse, footprint);
        return over(look.paper, color, shade, 0.93, wash.atlas);
    }
    let [u, v] = at.map(|x| x * 90.0 / source.width);
    let brush =
        0.6 * pigment([u * 1.7 + v * 0.4, v * 4.5], 17) + 0.4 * pigment([u * 0.35, v * 0.35], 91);
    let shade = 0.9 + 0.2 * brush;
    let named = match landuse {
        Landuse::Field => Some(([214.0, 190.0, 112.0], 0.75, 1.0)),
        Landuse::Garden => Some(([150.0, 163.0, 92.0], 0.75, 1.0)),
        Landuse::Orchard => Some(([158.0, 172.0, 96.0], 0.75, 1.0)),
        Landuse::Meadow => Some(([156.0, 178.0, 98.0], 0.60, shade)),
        Landuse::Pasture => Some(([168.0, 182.0, 108.0], 0.55, shade)),
        Landuse::Commons => Some(([164.0, 154.0, 104.0], 0.55, shade)),
        Landuse::Marsh => Some(([116.0, 146.0, 116.0], 0.62, shade)),
        Landuse::Woods => Some(([86.0, 112.0, 62.0], 0.62, shade)),
        _ => None,
    };
    if let Some((color, alpha, shade)) = named {
        let alpha = if landuse.cultivated() && landuse != Landuse::Pasture {
            alpha
        } else {
            alpha * (0.75 + 0.35 * brush)
        };
        return over(look.paper, color, shade, alpha, wash.atlas);
    }

    let pitch = source.width / 65.0;
    let slope = length(gradient);
    let (relief, tpi) = source.relief(at, height, pitch * 3.0, lod);
    let cover = cover(wash.climate, height, slope, relief, tpi);
    let woods = source
        .forest
        .and_then(|forest| forest.brush_cover(at))
        .unwrap_or(cover.woods);
    let glade = smooth(
        0.28,
        0.55,
        noise(at.map(|x| x / (pitch * 11.0)), look.seed ^ 1409),
    );
    if woods * glade > 0.4 {
        return over(
            look.paper,
            [86.0, 112.0, 62.0],
            shade,
            0.62 * ((woods * glade - 0.4) * 2.5).min(1.0) * (0.7 + 0.4 * brush),
            wash.atlas,
        );
    }
    let heath = f32::from(u8::from(pigment([u * 0.8, v * 0.8], 313) > 0.62));
    let dry = smooth(0.45, 0.9, cover.dry);
    let snow = smooth(0.3, 0.7, cover.snow);
    let rock = smooth(0.25, 0.60, cover.mountain).max(smooth(0.4, 0.8, slope));
    let open = [
        156.0 + 40.0 * dry + 8.0 * heath,
        176.0 + 6.0 * dry - 22.0 * heath,
        100.0 + 28.0 * dry + 16.0 * heath,
    ];
    let color = mix_color(
        mix_color(open, [166.0, 160.0, 142.0], rock),
        [236.0, 236.0, 234.0],
        snow,
    );
    over(
        look.paper,
        color,
        shade,
        (0.42 + 0.26 * brush) * (1.0 - 0.35 * rock),
        wash.atlas,
    )
}
