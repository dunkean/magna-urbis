//! Round homes: one main cell and those that grew against it, in the matter of their people. Drawn by
//! `web/src/render/shapes/roundHouse.ts`.
use super::{Frame, Ground, Home, Mass, Site, cm};
use crate::{rng::Rng, urban::Point};
use serde_json::{Value, json};

/// What a people builds its round homes with, and how large (m, before the size of its bodies).
struct People {
    matter: &'static str,
    wall: &'static str,
    cover: &'static str,
    roof: &'static str,
    radius: [f64; 2],
    /// Height of the walls, and rise of the roof for each metre of radius.
    eave: [f64; 2],
    rise: [f64; 2],
    /// Most cells a rich home has beside its first.
    more: u32,
    deck: [f64; 2],
}
const GOBLIN: People = People { matter: "scrap", wall: "earth", cover: "turf", roof: "dome", radius: [2.6, 4.2], eave: [0.7, 1.1], rise: [0.5, 0.68], more: 4, deck: [0.0, 0.0] };
const LIZARD: People = People { matter: "straw", wall: "wattle", cover: "thatch", roof: "cone", radius: [3.1, 5.4], eave: [1.7, 2.1], rise: [1.05, 1.3], more: 1, deck: [1.3, 2.2] };
const TIDAL: People = People { matter: "corbel", wall: "stone", cover: "stone", roof: "dome", radius: [2.7, 3.9], eave: [1.0, 1.4], rise: [0.85, 1.15], more: 3, deck: [0.0, 0.0] };
const FUNGUS: People = People { matter: "cap", wall: "plaster", cover: "fungal", roof: "dome", radius: [2.0, 3.1], eave: [2.9, 4.2], rise: [0.72, 1.0], more: 3, deck: [0.0, 0.0] };

pub(super) const GROUND: Ground = Ground { long: [7.0, 17.0], deep: [7.0, 15.0], garden: [1.5, 5.0], fill: false };

pub(super) fn draw(typology: &str, site: &Site) -> Option<Home> {
    let p = match typology { "burrow" => &GOBLIN, "crannog" => &LIZARD, "sea-hive" => &TIDAL, _ => &FUNGUS };
    let f = Frame::of(site);
    let (b, wealth) = (site.body, site.wealth.clamp(0.0, 1.0));
    let r = &mut Rng::new(site.seed).fork("shape-round");
    // The cap of a mushroom and the floor of a crannog pass the walls.
    let past = match p.matter { "cap" => 1.5, "straw" => 1.0, _ => 1.08 };
    let margin = if p.matter == "straw" { 1.0 * b } else { 0.15 };
    let [w, d] = f.size;
    let room = (0.5 * w.min(d) - margin) / past;
    let least = 0.8 * p.radius[0] * b;
    if room < least { return None; }
    let want = (p.radius[0] + (p.radius[1] - p.radius[0]) * (0.75 * wealth + 0.25 * r.float())) * b;
    let more = r.int(0, 1 + (wealth * f64::from(p.more)).round() as u32).min(p.more);
    // Where others join it, the first cell leaves them their share of the ground.
    let first = want.min(if more > 0 { (0.74 * room).max(least) } else { room });
    let tall = |r: &mut Rng, radius: f64| (cm(r.range(p.eave[0], p.eave[1]) * b), cm(r.range(p.rise[0], p.rise[1]) * radius));
    let door = -std::f64::consts::FRAC_PI_2 + r.range(-0.25, 0.25);
    let (hw, hd) = (0.5 * w - margin, 0.5 * d - margin);
    // The main cell stands to one side when others join it.
    let side = if r.chance(0.5) { 1.0 } else { -1.0 };
    let slack = [(hw - first * past).max(0.0), (hd - first * past).max(0.0)];
    let at = if more > 0 { [side * slack[0] * r.range(0.5, 1.0), slack[1] * r.range(-0.9, 0.3)] } else { [slack[0] * r.range(-0.4, 0.4), slack[1] * r.range(-0.6, 0.3)] };
    let (eave, rise) = tall(r, first);
    let mut cells = vec![(at, first, eave, rise, Some(door), r.int(1, 499))];
    for _ in 0..more * 8 {
        if cells.len() > more as usize { break; }
        let host = cells[r.int(0, cells.len() as u32 - 1) as usize];
        let size = (first * r.range(0.5, 0.78)).max(0.75 * least);
        let a = r.range(0.0, std::f64::consts::TAU);
        // Walls that touch share a passage; decks and caps only meet.
        let gap = (host.1 + size) * match p.matter { "cap" => 1.22, "straw" => 1.12, _ => 0.9 } + if p.matter == "straw" { 1.1 * b } else { 0.0 };
        let c = [host.0[0] + a.cos() * gap, host.0[1] + a.sin() * gap];
        if c[0].abs() > hw - size * past || c[1].abs() > hd - size * past { continue; }
        // Never before the door, nor on another cell.
        let (dx, dy) = (c[0] - at[0], c[1] - at[1]);
        if dx * door.cos() + dy * door.sin() > 0.55 * dx.hypot(dy) { continue; }
        if cells.iter().any(|o| (o.0[0] - c[0]).hypot(o.0[1] - c[1]) < 0.86 * (o.1 + size)) { continue; }
        let (eave, rise) = tall(r, size);
        let own = (p.matter == "straw" || r.chance(0.3)).then(|| door + r.range(-0.5, 0.5));
        cells.push((c, size, cm(eave * 0.85), rise, own, r.int(1, 499)));
    }
    let deck = if p.deck[1] > 0.0 { cm(r.range(p.deck[0], p.deck[1]) * b) } else { 0.0 };
    let masses = cells.iter().map(|&(c, radius, eave, rise, ..)| {
        let over = match p.matter { "cap" => 1.5, "straw" => (radius + 0.55 * b) / radius, _ => 1.0 };
        let outline: Vec<Point> = (0..20).map(|i| { let a = i as f64 / 20.0 * std::f64::consts::TAU; f.at(c[0] + a.cos() * radius * over, c[1] + a.sin() * radius * over) }).collect();
        Mass { outline, spine: vec![], eave: deck + eave, rise, roof: p.roof, cover: p.cover }
    }).collect();
    let list: Vec<Value> = cells.iter().map(|&(c, radius, eave, rise, door, seed)| {
        let mut v = json!({"at": [cm(c[0]), cm(c[1])], "radius": cm(radius), "wall": eave, "rise": rise, "seed": seed});
        if let Some(a) = door { v["door"] = json!(cm(a)); }
        v
    }).collect();
    Some(Home { masses, wall: p.wall, plan: json!({"kind": "round", "matter": p.matter, "place": f.place(), "cells": list, "deck": deck, "reach": if deck > 0.0 { cm(0.95 * b) } else { 0.0 }, "body": b, "rich": wealth > 0.6}) })
}
