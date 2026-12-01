//! Bake a captured V2 board and apply the compositor's top-view material light.
use magna_urbis_terrain::material::{
    ConfiguredMaterial, HeightEncoding, LAYOUT_VERSION, MaterialRecipe, MaterialSourceBuilder,
    TileReply, TileRequest,
};
use rayon::prelude::*;
use serde::Deserialize;
use std::{
    collections::BTreeMap,
    error::Error,
    fs::{self, File},
    io::{BufWriter, Write},
    path::{Path, PathBuf},
};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
type Rgb = [f32; 3];
type Rgba = [f32; 4];
const ROOT: u16 = 128;
const TILE: u16 = 512;
const GUTTER: u16 = 12;
const SOURCE: u32 = 1;

const USAGE: &str = "material_preview BOARD_DIR OUTPUT.png [--recipe RECIPE.json] [--scene day|winter]
  [--camera fit|mid|near] [--centre X Y] [--mpp METRES] [--size WIDTH HEIGHT]
  [--mode physical|hillshade|unlit] [--unlit] [--light LIGHT.json] [--quality full|light] [--serial]";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Board {
    schema_version: u32,
    viewport: Viewport,
    rasters: BTreeMap<String, Raster>,
    scenes: BTreeMap<String, Scene>,
    cameras: BTreeMap<String, BoardCamera>,
    height_encoding: HeightEncoding,
}

#[derive(Deserialize)]
struct Viewport {
    width: usize,
    height: usize,
}

#[derive(Deserialize)]
struct BoardCamera {
    x: f64,
    y: f64,
    scale: f64,
    pitch: f64,
    yaw: f64,
}

#[derive(Deserialize)]
struct Product {
    file: PathBuf,
    #[serde(rename = "type")]
    data_type: String,
    bytes: usize,
}

impl Product {
    fn read(&self, board: &Path) -> Result<Vec<u8>> {
        if self.file.file_name().map(Path::new) != Some(self.file.as_path()) {
            return Err(format!("Expected a board-local filename: {}", self.file.display()).into());
        }
        let data = fs::read(board.join(&self.file))?;
        if data.len() != self.bytes {
            return Err(format!("Unexpected byte count in {}", self.file.display()).into());
        }
        Ok(data)
    }
}

#[derive(Deserialize)]
struct Raster {
    x: f32,
    y: f32,
    width: f32,
    n: usize,
    #[serde(flatten)]
    product: Product,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Scene {
    recipe: serde_json::Value,
    light: Light,
    river_capsules: Capsules,
}

#[derive(Deserialize)]
struct Capsules {
    count: usize,
    stride: usize,
    #[serde(flatten)]
    product: Product,
}

impl Capsules {
    fn read(&self, board: &Path) -> Result<Vec<[f32; 12]>> {
        if self.stride != 12 || self.product.data_type != "f32" {
            return Err("Expected 12 little-endian floats per river capsule".into());
        }
        let bytes = self.product.read(board)?;
        if self.count.checked_mul(48) != Some(bytes.len()) {
            return Err("Invalid river capsule byte count".into());
        }
        Ok(bytes
            .chunks_exact(48)
            .map(|row| {
                std::array::from_fn(|i| {
                    f32::from_le_bytes(row[4 * i..4 * i + 4].try_into().unwrap())
                })
            })
            .collect())
    }
}

fn floats(bytes: &[u8]) -> Result<Vec<f32>> {
    if bytes.len() % 4 != 0 {
        return Err("Misaligned f32 raster".into());
    }
    Ok(bytes
        .chunks_exact(4)
        .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
        .collect())
}

fn source(board: &Path, rasters: &BTreeMap<String, Raster>) -> Result<MaterialSourceBuilder> {
    let height = rasters.get("height").ok_or("Board has no height raster")?;
    if height.product.data_type != "f32" {
        return Err("Height must be a little-endian f32 raster".into());
    }
    let mut builder = MaterialSourceBuilder::new(
        height.x,
        height.y,
        height.width,
        height.n,
        floats(&height.product.read(board)?)?,
    )?;
    // Bank is validated against the forest grid. BTreeMap otherwise puts it first.
    let ordered = rasters
        .iter()
        .filter(|(kind, _)| kind.as_str() != "bank")
        .chain(rasters.get_key_value("bank"));
    for (kind, raster) in ordered {
        if kind == "height" {
            continue;
        }
        let data = raster.product.read(board)?;
        let Raster { x, y, width, n, .. } = *raster;
        let uploaded = match raster.product.data_type.as_str() {
            "f32" => builder.set_float_raster(kind, x, y, width, n, floats(&data)?),
            "u8" => builder.set_byte_raster(kind, x, y, width, n, data),
            _ => return Err(format!("Unknown encoding for {kind}").into()),
        };
        uploaded.map_err(|error| format!("{kind}: {error}"))?;
    }
    Ok(builder)
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Mode {
    #[default]
    Physical,
    Hillshade,
    Unlit,
}

#[derive(Clone, Copy, Deserialize)]
struct Light {
    direction: Rgb,
    fill: Rgb,
    strength: f32,
    exaggeration: f32,
    night: bool,
    #[serde(default)]
    mode: Mode,
    #[serde(default = "white")]
    tint: Rgb,
}

fn white() -> Rgb {
    [1.0; 3]
}

struct Options {
    board: PathBuf,
    output: PathBuf,
    recipe: Option<PathBuf>,
    light: Option<PathBuf>,
    scene: String,
    camera: String,
    centre: Option<[f64; 2]>,
    mpp: Option<f64>,
    size: Option<[usize; 2]>,
    mode: Option<Mode>,
    quality: Quality,
    parallel: bool,
}

#[derive(Clone, Copy)]
enum Quality {
    Full,
    Light,
}

impl Options {
    fn parse() -> Result<Option<Self>> {
        let mut args = std::env::args().skip(1);
        let Some(board) = args.next() else {
            return Ok(None);
        };
        if matches!(board.as_str(), "-h" | "--help") {
            return Ok(None);
        }
        let mut options = Self {
            board: board.into(),
            output: args.next().ok_or("Missing output PNG path")?.into(),
            recipe: None,
            light: None,
            scene: "day".into(),
            camera: "fit".into(),
            centre: None,
            mpp: None,
            size: None,
            mode: None,
            quality: Quality::Full,
            parallel: true,
        };
        while let Some(flag) = args.next() {
            let mut value = || {
                args.next()
                    .ok_or_else(|| format!("Missing value for {flag}"))
            };
            match flag.as_str() {
                "--recipe" => options.recipe = Some(value()?.into()),
                "--light" => options.light = Some(value()?.into()),
                "--scene" => options.scene = value()?,
                "--camera" => options.camera = value()?,
                "--centre" | "--center" => {
                    options.centre = Some([value()?.parse()?, value()?.parse()?])
                }
                "--mpp" => options.mpp = Some(value()?.parse()?),
                "--size" => options.size = Some([value()?.parse()?, value()?.parse()?]),
                "--unlit" => options.mode = Some(Mode::Unlit),
                "--mode" => options.mode = Some(serde_json::from_value(value()?.into())?),
                "--quality" => {
                    options.quality = match value()?.as_str() {
                        "full" => Quality::Full,
                        "light" => Quality::Light,
                        _ => return Err("Quality must be full or light".into()),
                    }
                }
                "--serial" => options.parallel = false,
                _ => return Err(format!("Unknown option {flag}").into()),
            }
        }
        Ok(Some(options))
    }
}

#[derive(Clone, Copy)]
struct Camera {
    origin: [f64; 2],
    size: [usize; 2],
    mpp: f64,
}

impl Camera {
    fn new(board: &Board, options: &Options) -> Result<Self> {
        let camera = board
            .cameras
            .get(&options.camera)
            .ok_or("Unknown board camera")?;
        if camera.pitch != 0.0 || camera.yaw != 0.0 {
            return Err("The preview uses a north-up top-view camera".into());
        }
        let centre = options.centre.unwrap_or([camera.x, camera.y]);
        let mpp = options.mpp.unwrap_or(1.0 / camera.scale);
        let size = options
            .size
            .unwrap_or([board.viewport.width, board.viewport.height]);
        let origin = std::array::from_fn(|axis| centre[axis] - size[axis] as f64 * mpp * 0.5);
        if !mpp.is_finite()
            || mpp <= 0.0
            || !origin.iter().all(|v| v.is_finite())
            || size.iter().any(|&v| v == 0 || u32::try_from(v).is_err())
        {
            return Err("Invalid viewport centre, metres per pixel or size".into());
        }
        Ok(Self { origin, size, mpp })
    }

    fn pixel(self, axis: usize, metre: f64) -> usize {
        ((metre - self.origin[axis]) / self.mpp - 0.5)
            .ceil()
            .clamp(0.0, self.size[axis] as f64) as usize
    }

    fn world(self, axis: usize, pixel: usize) -> f64 {
        self.origin[axis] + (pixel as f64 + 0.5) * self.mpp
    }
}

struct Planes<'a> {
    stored: [&'a [u8]; 3],
    constant: [Option<[u8; 4]>; 3],
    side: usize,
}

impl<'a> Planes<'a> {
    fn new(reply: &'a TileReply) -> Result<Self> {
        if reply.header.layout_version != LAYOUT_VERSION || LAYOUT_VERSION != 1 {
            return Err("Preview requires layout 1 material planes".into());
        }
        let side =
            usize::from(reply.header.request.interior_size + 2 * reply.header.request.gutter);
        let constant = reply.header.constant_planes;
        let plane_bytes = 4 * side * side;
        if plane_bytes * constant.iter().filter(|v| v.is_none()).count() != reply.bytes.len() {
            return Err("Invalid packed material planes".into());
        }
        let mut rest = reply.bytes.as_slice();
        let stored: [&[u8]; 3] = std::array::from_fn(|plane| {
            if constant[plane].is_some() {
                &[]
            } else {
                let (data, tail) = rest.split_at(plane_bytes);
                rest = tail;
                data
            }
        });
        Ok(Self {
            stored,
            constant,
            side,
        })
    }

    fn sample(&self, plane: usize, x: f32, y: f32) -> Rgba {
        if let Some(value) = self.constant[plane] {
            return value.map(|v| f32::from(v) / 255.0);
        }
        let taps = |v: f32| {
            let v = v.clamp(0.0, (self.side - 1) as f32);
            let i = v.floor() as usize;
            (i, (i + 1).min(self.side - 1), v - i as f32)
        };
        let (x0, x1, fx) = taps(x);
        let (y0, y1, fy) = taps(y);
        let fetch = |x, y, c| f32::from(self.stored[plane][4 * (y * self.side + x) + c]);
        std::array::from_fn(|c| {
            mix(
                mix(fetch(x0, y0, c), fetch(x1, y0, c), fx),
                mix(fetch(x0, y1, c), fetch(x1, y1, c), fx),
                fy,
            ) / 255.0
        })
    }
}

fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

fn dot(a: Rgb, b: Rgb) -> f32 {
    a.into_iter().zip(b).map(|(x, y)| x * y).sum()
}

fn unit(v: Rgb) -> Rgb {
    let length = dot(v, v).sqrt().max(f32::MIN_POSITIVE);
    v.map(|c| c / length)
}

fn smooth(lo: f32, hi: f32, v: f32) -> f32 {
    let t = ((v - lo) / (hi - lo)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn normal([x, y, _, _]: Rgba) -> Rgb {
    let [x, y] = [x, y].map(|v| 2.0 * v - 1.0);
    unit([x, y, (1.0 - x * x - y * y).max(0.001).sqrt()])
}

// CPU equivalent of web/src/render/live/materialLight.ts. Screen pixel centres
// sample the unlit RGBA8 planes before lighting, as in the compositor.
struct TopLight {
    light: Light,
    sun: Rgb,
    fill: Rgb,
    half: Rgb,
    raking: Rgb,
    encoding: HeightEncoding,
    steps: u8,
}

impl TopLight {
    fn new(light: Light, encoding: HeightEncoding, quality: Quality) -> Result<Self> {
        if [light.direction, light.fill]
            .iter()
            .any(|v| !dot(*v, *v).is_finite() || dot(*v, *v) == 0.0)
            || [light.strength, light.exaggeration]
                .into_iter()
                .chain(light.tint)
                .any(|v| !v.is_finite() || v < 0.0)
        {
            return Err("Invalid preview light parameters".into());
        }
        let sun = unit(light.direction);
        let up = sun[2].min(0.643);
        let horizontal = (1.0 - up * up).sqrt() / sun[0].hypot(sun[1]).max(0.001);
        let steps = if light.strength <= 0.0 {
            0
        } else {
            match quality {
                Quality::Full => 8,
                Quality::Light => 4,
            }
        };
        Ok(Self {
            light,
            sun,
            encoding,
            steps,
            fill: unit(light.fill),
            half: unit([sun[0], sun[1], sun[2] + 1.0]),
            raking: [sun[0] * horizontal, sun[1] * horizontal, up],
        })
    }

    fn shade(&self, planes: &Planes, x: f32, y: f32, footprint: f32) -> [u8; 3] {
        let surface = planes.sample(0, x, y);
        let rgb = [surface[0], surface[1], surface[2]];
        let strength = self.light.strength;
        let rgb = match self.light.mode {
            Mode::Unlit => rgb,
            Mode::Hillshade => {
                let n = normal(planes.sample(1, x, y));
                let gain = (1.0 + strength * (dot(n, self.sun) - self.sun[2])).clamp(0.35, 1.35);
                rgb.map(|c| c * gain.powf(1.0 / 2.2))
            }
            Mode::Physical => self.physical(planes, [x, y], footprint, rgb, surface[3]),
        };
        let rgb = if self.light.night {
            let y = dot(rgb, [0.2126, 0.7152, 0.0722]);
            std::array::from_fn(|c| {
                rgb[c] * [0.16, 0.23, 0.38][c] + [0.018, 0.029, 0.065][c] * (0.35 + y)
            })
        } else {
            rgb
        };
        std::array::from_fn(|c| {
            (255.0 * (rgb[c] * self.light.tint[c]).clamp(0.0, 1.0)).round() as u8
        })
    }

    fn physical(
        &self,
        planes: &Planes,
        [x, y]: [f32; 2],
        footprint: f32,
        rgb: Rgb,
        canopy: f32,
    ) -> Rgb {
        let relief = planes.sample(1, x, y);
        let n = normal(relief);
        let masks = planes.sample(2, x, y);
        let mut shadow: f32 = 0.0;
        let mut land_normal = n;
        if planes.constant[1].is_none() {
            let height =
                |p: Rgba| self.encoding.min + (p[2] * 256.0 + p[3]) / 257.0 * self.encoding.span;
            let here = height(relief);
            for step in 1..=self.steps {
                let span = 1.4 * f32::from(step);
                let tap = planes.sample(1, x + span * self.sun[0], y + span * self.sun[1]);
                let rise = (height(tap) - here) * self.light.exaggeration;
                shadow = shadow.max(smooth(1.0, 5.0, rise - span * footprint * self.sun[2]));
            }
            let filter =
                canopy * smooth(2.0, 5.0, footprint) * (1.0 - smooth(8.0, 16.0, footprint));
            if filter > 0.001 {
                let neighbours = [
                    planes.sample(1, x - 2.0, y),
                    planes.sample(1, x + 2.0, y),
                    planes.sample(1, x, y - 2.0),
                    planes.sample(1, x, y + 2.0),
                ];
                let slopes = std::array::from_fn(|c| {
                    mix(
                        relief[c],
                        0.25 * neighbours.iter().map(|p| p[c]).sum::<f32>(),
                        filter,
                    )
                });
                land_normal = normal(slopes);
            }
        }
        let specular = dot(n, self.half).max(0.0).powf(mix(80.0, 8.0, masks[3]));
        let glint = specular * (1.0 - shadow) * self.light.strength * 0.22;
        let land = self.land(rgb, land_normal, masks[3], canopy, 1.0 - shadow);
        std::array::from_fn(|c| mix(land[c], rgb[c] + [1.0, 0.94, 0.8][c] * glint, masks[0]))
    }

    fn land(&self, rgb: Rgb, n: Rgb, roughness: f32, canopy: f32, sunlight: f32) -> Rgb {
        let albedo = rgb.map(|c| c.powf(2.2));
        let macro_normal = unit([2.0 * n[0], 2.0 * n[1], n[2]]);
        let shape = dot(macro_normal, self.raking) - self.raking[2];
        let form = (1.0
            + mix(0.35, 0.6, canopy) * shape * if shape > 0.0 { sunlight } else { 0.8 })
        .clamp(0.72, 1.3);
        let sun_share = mix(0.14, 1.0, sunlight);
        let a2 = roughness.clamp(0.38, 0.98).powi(4);
        let direct = brdf(albedo, n, self.sun, a2);
        let fill = brdf(albedo, n, self.fill, a2);
        let strength = self.light.strength;
        let rgb: Rgb = std::array::from_fn(|c| {
            let ambient =
                albedo[c] * (0.34 + 0.16 * n[2]) * mix([0.90, 0.98, 1.14][c], 1.0, sun_share);
            let direct = direct[c] * (2.2 * sun_share) + fill[c] * 0.58;
            (mix(albedo[c], ambient * form, strength.clamp(0.0, 1.0)) + direct * form * strength)
                .max(0.0)
                .powf(1.0 / 2.2)
        });
        let peak = rgb.into_iter().fold(0.0, f32::max);
        if peak <= 0.8 {
            rgb
        } else {
            rgb.map(|c| c * (0.8 + 0.2 * (1.0 - (-(peak - 0.8) / 0.2).exp())) / peak)
        }
    }
}

fn brdf(albedo: Rgb, n: Rgb, light: Rgb, a2: f32) -> Rgb {
    let half = unit([light[0], light[1], light[2] + 1.0]);
    let [nv, nl, nh] = [
        n[2].max(0.001),
        dot(n, light).max(0.0),
        dot(n, half).max(0.0),
    ];
    let pi = std::f32::consts::PI;
    let denom = nh * nh * (a2 - 1.0) + 1.0;
    let distribution = a2 / (pi * denom * denom);
    let visibility = 0.5
        / (nl * (nv * nv * (1.0 - a2) + a2).sqrt() + nv * (nl * nl * (1.0 - a2) + a2).sqrt())
            .max(0.001);
    let fresnel = 0.04 + 0.96 * (1.0 - half[2].max(0.0)).powi(5);
    albedo.map(|c| ((1.0 - fresnel) * c / pi + distribution * visibility * fresnel) * nl)
}

fn render(
    board: &Board,
    camera: Camera,
    material: &ConfiguredMaterial,
    capsules: &[[f32; 12]],
    light: &TopLight,
    options: &Options,
) -> Result<Vec<[u8; 3]>> {
    let frame = &board.rasters["height"];
    let origin = [f64::from(frame.x), f64::from(frame.y)];
    let width = f64::from(frame.width);
    let scale = match options.quality {
        Quality::Full => 1.0,
        Quality::Light => 0.5,
    } / camera.mpp;
    let level = if scale <= f64::from(ROOT) / width {
        0
    } else {
        ((scale * width / f64::from(TILE)).log2() - 1e-9)
            .ceil()
            .clamp(1.0, 20.0) as u32
    };
    let tiles_per_side = 1 << level;
    let tile_width = width / f64::from(tiles_per_side);
    let pixels = if level == 0 { ROOT } else { TILE };
    let spacing = tile_width / f64::from(pixels);
    let tile_index = |axis, pixel| {
        ((camera.world(axis, pixel) - origin[axis]) / tile_width)
            .floor()
            .clamp(0.0, f64::from(tiles_per_side - 1)) as i32
    };
    let [w, h] = camera.size;
    let count = w.checked_mul(h).ok_or("Viewport is too large")?;
    let mut image = Vec::new();
    image.try_reserve_exact(count)?;
    image.resize(count, [238, 226, 195]); // Satellite frame's paper outside the map.
    let mut request_id = 0;
    for iy in tile_index(1, 0)..=tile_index(1, h - 1) {
        for ix in tile_index(0, 0)..=tile_index(0, w - 1) {
            let tile = [
                origin[0] + f64::from(ix) * tile_width,
                origin[1] + f64::from(iy) * tile_width,
            ];
            let [x0, y0] = [camera.pixel(0, tile[0]), camera.pixel(1, tile[1])];
            let [x1, y1] = [
                camera.pixel(0, tile[0] + tile_width),
                camera.pixel(1, tile[1] + tile_width),
            ];
            if x0 == x1 || y0 == y1 {
                continue;
            }
            request_id += 1;
            let reply = material.bake_tile(
                TileRequest {
                    source_handle: SOURCE,
                    material_identity: material.material_identity(),
                    request_id,
                    level,
                    signed_pixel_origin: [ix * i32::from(pixels), iy * i32::from(pixels)],
                    interior_size: pixels,
                    gutter: GUTTER,
                    metres_per_texel: spacing as f32,
                },
                capsules,
                options.parallel,
                || false,
            )?;
            let planes = Planes::new(&reply)?;
            let texture = |axis, pixel| {
                ((camera.world(axis, pixel) - tile[axis]) / spacing + f64::from(GUTTER) - 0.5)
                    as f32
            };
            let texture_x: Vec<_> = (x0..x1).map(|x| texture(0, x)).collect();
            let draw = |(y, row): (usize, &mut [[u8; 3]])| {
                let ty = texture(1, y0 + y);
                for (pixel, &tx) in row[x0..x1].iter_mut().zip(&texture_x) {
                    *pixel = light.shade(&planes, tx, ty, spacing as f32);
                }
            };
            let rows = &mut image[y0 * w..y1 * w];
            if options.parallel {
                rows.par_chunks_exact_mut(w).enumerate().for_each(draw);
            } else {
                rows.chunks_exact_mut(w).enumerate().for_each(draw);
            }
        }
    }
    eprintln!(
        "{w}x{h}, {:.4} m/px, level {level} at {spacing:.4} m/texel, {request_id} tiles",
        camera.mpp
    );
    Ok(image)
}

// RGB PNG with stored DEFLATE blocks keeps this example free of dependencies
// outside the terrain crate. Stream bounded IDAT chunks through the writer.
fn write_png(path: &Path, [width, height]: [usize; 2], image: &[[u8; 3]]) -> Result<()> {
    let mut out = BufWriter::new(File::create(path)?);
    out.write_all(b"\x89PNG\r\n\x1a\n")?;
    let mut header = [0; 13];
    header[..4].copy_from_slice(&(width as u32).to_be_bytes());
    header[4..8].copy_from_slice(&(height as u32).to_be_bytes());
    header[8..10].copy_from_slice(&[8, 2]);
    let table: [u32; 256] = std::array::from_fn(|i| {
        (0..8).fold(i as u32, |crc, _| (crc >> 1) ^ (0xedb88320 * (crc & 1)))
    });
    let mut chunk = |kind: &[u8; 4], bytes: &[u8]| -> std::io::Result<()> {
        let crc = kind.iter().chain(bytes).fold(u32::MAX, |crc, &b| {
            (crc >> 8) ^ table[((crc as u8) ^ b) as usize]
        });
        out.write_all(&(bytes.len() as u32).to_be_bytes())?;
        out.write_all(kind)?;
        out.write_all(bytes)?;
        out.write_all(&(!crc).to_be_bytes())
    };
    chunk(b"IHDR", &header)?;
    chunk(b"IDAT", &[0x78, 0x01])?;
    let mut bytes = image
        .chunks_exact(width)
        .flat_map(|row| std::iter::once(0).chain(row.as_flattened().iter().copied()))
        .peekable();
    let mut block = Vec::with_capacity(65_540);
    let (mut a, mut b) = (1_u32, 0_u32);
    while bytes.peek().is_some() {
        block.clear();
        block.extend([0; 5]);
        for value in bytes.by_ref().take(65_535) {
            block.push(value);
            a = (a + u32::from(value)) % 65_521;
            b = (b + a) % 65_521;
        }
        let len = (block.len() - 5) as u16;
        block[0] = u8::from(bytes.peek().is_none());
        block[1..3].copy_from_slice(&len.to_le_bytes());
        block[3..5].copy_from_slice(&(!len).to_le_bytes());
        chunk(b"IDAT", &block)?;
    }
    chunk(b"IDAT", &((b << 16) | a).to_be_bytes())?;
    chunk(b"IEND", &[])?;
    out.flush()?;
    Ok(())
}

fn run() -> Result<()> {
    let Some(options) = Options::parse()? else {
        println!("{USAGE}");
        return Ok(());
    };
    let board: Board = serde_json::from_slice(&fs::read(options.board.join("meta.json"))?)?;
    if board.schema_version != 1 {
        return Err("Unsupported board schema".into());
    }
    let scene = board
        .scenes
        .get(&options.scene)
        .ok_or("Unknown board scene")?;
    let recipe: MaterialRecipe = match &options.recipe {
        Some(path) => serde_json::from_slice(&fs::read(path)?)?,
        None => serde_json::from_value(scene.recipe.clone())?,
    };
    let mut light: Light = match &options.light {
        Some(path) => serde_json::from_slice(&fs::read(path)?)?,
        None => scene.light,
    };
    if let Some(mode) = options.mode {
        light.mode = mode;
    }
    let light = TopLight::new(light, board.height_encoding, options.quality)?;
    let camera = Camera::new(&board, &options)?;
    let material = source(&options.board, &board.rasters)?
        .register(SOURCE, None)?
        .configure(recipe, board.height_encoding)?;
    let capsules = scene.river_capsules.read(&options.board)?;
    let pixels = render(&board, camera, &material, &capsules, &light, &options)?;
    write_png(&options.output, camera.size, &pixels)
}

fn main() {
    if let Err(error) = run() {
        eprintln!("material_preview: {error}\n{USAGE}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn samples_north_first_planes_and_constants() {
        let raster = [0, 0, 0, 0, 64, 0, 0, 0, 128, 0, 0, 0, 255, 0, 0, 0];
        let planes = Planes {
            stored: [&raster, &[], &[]],
            constant: [None, Some([128, 128, 0, 255]), Some([0; 4])],
            side: 2,
        };
        assert_eq!(planes.sample(0, 1.0, 0.0)[0], 64.0 / 255.0);
        assert_eq!(planes.sample(0, 0.0, 1.0)[0], 128.0 / 255.0);
        assert_eq!(planes.sample(0, 0.5, 0.5)[0], (447.0 / 4.0) / 255.0);
        assert_eq!(
            planes.sample(1, -3.0, 2.0),
            [128.0 / 255.0, 128.0 / 255.0, 0.0, 1.0]
        );
    }

    #[test]
    fn unlit_preserves_albedo_and_hillshade_faces_the_sun() {
        let light = Light {
            direction: [1.0, 0.0, 1.0],
            fill: [0.0, 0.0, 1.0],
            strength: 1.0,
            exaggeration: 2.0,
            night: false,
            mode: Mode::Unlit,
            tint: white(),
        };
        let encoding = HeightEncoding {
            min: 0.0,
            span: 1.0,
        };
        let mut planes = Planes {
            stored: [&[]; 3],
            constant: [
                Some([100, 120, 140, 0]),
                Some([255, 128, 0, 0]),
                Some([0; 4]),
            ],
            side: 1,
        };
        let unlit = TopLight::new(light, encoding, Quality::Full).unwrap();
        assert_eq!(unlit.shade(&planes, 0.0, 0.0, 1.0), [100, 120, 140]);
        let hill = TopLight::new(
            Light {
                mode: Mode::Hillshade,
                ..light
            },
            encoding,
            Quality::Full,
        )
        .unwrap();
        assert!(hill.shade(&planes, 0.0, 0.0, 1.0)[0] > 100);
        planes.constant[1] = Some([0, 128, 0, 0]);
        assert!(hill.shade(&planes, 0.0, 0.0, 1.0)[0] < 100);
    }
}
