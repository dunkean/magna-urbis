use serde::{Deserialize, Deserializer, Serialize, Serializer, de};
use std::fmt;

use super::{Point, Tile};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct MaterialIdentity(pub(super) u128);

impl fmt::Display for MaterialIdentity {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(out, "m1-{:032x}", self.0)
    }
}

impl Serialize for MaterialIdentity {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

impl<'de> Deserialize<'de> for MaterialIdentity {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = String::deserialize(deserializer)?;
        let hex = value
            .strip_prefix("m1-")
            .filter(|hex| {
                hex.len() == 32
                    && hex
                        .bytes()
                        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            })
            .ok_or_else(|| de::Error::custom("invalid material identity"))?;
        u128::from_str_radix(hex, 16)
            .map(Self)
            .map_err(de::Error::custom)
    }
}

/// Persistent source names supplied at registration. `products` identifies the full immutable
/// source revision. Local tile keys use the actual sampled regions, with `world` as namespace.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SourceIdentity {
    pub world: String,
    pub products: String,
}

/// FNV-1a 128 with explicit little-endian numeric encodings and length-prefixed strings.
#[derive(Clone, Copy)]
pub(super) struct Digest(u128);

impl Digest {
    pub(super) fn new(domain: &str) -> Self {
        let mut digest = Self(0x6c62_272e_07bb_0142_62b8_2175_6295_c58d);
        digest.text(domain);
        digest
    }

    pub(super) fn bytes(&mut self, data: &[u8]) {
        for &byte in data {
            self.0 =
                (self.0 ^ u128::from(byte)).wrapping_mul(0x0000_0000_0100_0000_0000_0000_0000_013b);
        }
    }

    pub(super) fn u32(&mut self, value: u32) {
        self.bytes(&value.to_le_bytes());
    }

    pub(super) fn f32(&mut self, value: f32) {
        self.u32(value.to_bits());
    }

    pub(super) fn text(&mut self, value: &str) {
        self.bytes(&(value.len() as u64).to_le_bytes());
        self.bytes(value.as_bytes());
    }

    pub(super) fn value(self) -> u128 {
        self.0
    }
}

#[derive(Clone, Copy)]
pub(super) struct Footprint {
    min: Point,
    max: Point,
}

impl Footprint {
    pub(super) fn tile(tile: Tile) -> Self {
        Self {
            min: tile.world(0, 0),
            max: tile.world(tile.size - 1, tile.size - 1),
        }
    }

    pub(super) fn expand(self, metres: f32) -> Self {
        Self {
            min: self.min.map(|v| v - metres),
            max: self.max.map(|v| v + metres),
        }
    }

    /// Hash the grid descriptor and texels touching the conservative sample bounds.
    /// Clamp-to-edge reads include the corresponding boundary texels outside the raster.
    pub(super) fn grid<T>(
        self,
        digest: &mut Digest,
        origin: Point,
        width: f32,
        side: usize,
        data: &[T],
        write: impl Fn(&mut Digest, &T),
    ) {
        for value in [origin[0], origin[1], width] {
            digest.f32(value);
        }
        digest.u32(side as u32);
        let last = (side - 1) as f32;
        let index = |value: f32, axis: usize| {
            ((value - origin[axis]) / width * side as f32).clamp(0.0, last)
        };
        let [left, top] = std::array::from_fn(|axis| index(self.min[axis], axis).floor() as usize);
        let [right, bottom] =
            std::array::from_fn(|axis| index(self.max[axis], axis).ceil() as usize);
        for coord in [left, top, right, bottom] {
            digest.u32(coord as u32);
        }
        for y in top..=bottom {
            for value in &data[y * side + left..=y * side + right] {
                write(digest, value);
            }
        }
    }
}
