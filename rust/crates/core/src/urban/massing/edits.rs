//! In-place edits to procedural building massing.

use super::*;
use super::super::forms::roof as surface;
use volumes::write_roof_faces;

/// Edit the procedural exterior in place, preserving every inhabited ring and
/// courtyard. A roof/storey change is not a new Houses placement problem.
pub(in crate::urban) fn is_shape_edit(patch: &Value) -> bool {
    patch.as_object().is_some_and(|p| p.keys().all(|k| k == "overrides"))
        && patch["overrides"].as_object().is_some_and(|o| !o.is_empty() && o.iter().all(|(key,value)| value.is_null() || matches!(key.as_str(),"roof"|"floors"|"roof_pitch_deg")))
}
fn fixed_detail(v: &Value) -> bool {
    // The entrance tunnel of a snow house keeps its vault.
    v["minor"] == true || v["form"] == "igloo" && v["roof"] == "barrel"
}

fn native_ring(v: &Value) -> Result<Vec<Point>, String> {
    v["ring"].as_array().ok_or("Missing native volume ring")?.iter().map(|p| {
        Ok(Point { x: p[0].as_f64().ok_or("Invalid native ring x")?, y: p[1].as_f64().ok_or("Invalid native ring y")? })
    }).collect()
}

fn lift_faces(v: &mut Value, dz: f64) {
    for key in ["pans", "pan_snow_sources", "gables"] {
        if let Some(faces) = v.get_mut(key).and_then(Value::as_array_mut) {
            for face in faces.iter_mut().filter_map(Value::as_array_mut) {
                for z in face.iter_mut().skip(2).step_by(3) {
                    if let Some(height) = z.as_f64() { *z = json!(round2(height + dz)); }
                }
            }
        }
    }
}

/// Above this (m), the height of a "storey" is that of a hall or of what the home stands on.
const HALL_M: f64 = 9.0;
const STOREY_M: f64 = 3.2;

fn set_floors(v: &mut Value, floors: u64, storey: Option<f64>) -> Result<(f64, f64), String> {
    let base = v["base_m"].as_f64().unwrap_or(0.0);
    let eave = v["eave_m"].as_f64().ok_or("Missing native eave height")?;
    let old = v["floors"].as_u64().unwrap_or(1).max(1);
    // What is higher than any storey (the trunk under a tree house, a nave) is not built twice: an ordinary storey goes on it.
    let storey = storey.or(((eave - base) / old as f64 > HALL_M && floors > old).then_some(STOREY_M));
    let new_eave = round2(match storey {
        Some(h) => base + (eave - base + h * (floors as f64 - old as f64)).max(0.8 * h),
        None => base + (eave - base) * floors as f64 / old as f64,
    });
    v["eave_m"] = json!(new_eave);
    v["floors"] = json!(floors);
    let dz = new_eave - eave;
    lift_faces(v, dz);
    Ok((eave, dz))
}

fn edit_piece_floors(volumes: &mut [Value], rings: &[Vec<Point>], floors: u64, storey: Option<f64>) -> Result<Vec<f64>, String> {
    let mut supports = vec![];
    let mut deltas = vec![0.0; volumes.len()];
    for (i, v) in volumes.iter_mut().enumerate().filter(|(_, v)| !fixed_detail(v)) {
        let (eave, dz) = set_floors(v, floors, storey)?;
        deltas[i] = dz;
        supports.push((i, eave, eave + v["rise_m"].as_f64().unwrap_or(0.0), dz));
    }
    for (i, v) in volumes.iter_mut().enumerate().filter(|(_, v)| v["minor"] == true) {
        let Some(base) = v["base_m"].as_f64().filter(|b| *b > 0.0) else { continue };
        let c = ring_centroid(&rings[i]);
        let distance = |(_, eave, top, _): &(usize, f64, f64, f64)| (eave - base).max(base - top).max(0.0);
        if let Some(&(_, _, _, dz)) = supports.iter().filter(|(j, _, _, _)| within(&rings[*j], c))
            .min_by(|a, b| distance(a).total_cmp(&distance(b)))
        {
            v["base_m"] = json!(round2(base + dz));
            if let Some(eave) = v["eave_m"].as_f64() { v["eave_m"] = json!(round2(eave + dz)); }
            lift_faces(v, dz);
            deltas[i] = dz;
        }
    }
    Ok(deltas)
}

/// A home drawn from its plan, `k` times as high: every part of it on the map, and the plan itself.
fn raise_shape(v: &mut Value, k: f64, floors: u64) {
    for key in ["base_m", "eave_m", "rise_m"] {
        if let Some(h) = v[key].as_f64() { v[key] = json!(round2(h * k)); }
    }
    for key in ["pans", "pan_snow_sources", "gables"] {
        for face in v.get_mut(key).and_then(Value::as_array_mut).into_iter().flatten().filter_map(Value::as_array_mut) {
            for z in face.iter_mut().skip(2).step_by(3) {
                if let Some(h) = z.as_f64() { *z = json!(round2(h * k)); }
            }
        }
    }
    if !fixed_detail(v) { v["floors"] = json!(floors); }
    if !v["plan"].is_object() { return; }
    if v["plan"]["kind"] == "bank" {
        if let Some(h) = v["plan"]["height"].as_f64() { v["plan"]["height"] = json!(round2(h * k)); }
        return;
    }
    let size = |i: usize| v["plan"]["size"][i].as_f64().unwrap_or(1.0);
    v["plan"]["size"] = json!([size(0), size(1), size(2) * k]);
}

/// The street wall of a documented house (`typed.rs`) after an edit: its storeys, and nothing of a roof it lost.
fn edit_front(piece: &mut Value, floors: Option<u64>, edit_roofs: bool) {
    let Some(front) = piece.get_mut("front").and_then(Value::as_object_mut) else { return };
    if let Some(floors) = floors && front.get("floors").and_then(Value::as_u64) != Some(floors) {
        front.insert("floors".into(), json!(floors));
        for key in ["insets", "oriel", "galleries"] { front.remove(key); }
    }
    if edit_roofs { for key in ["rise", "attic", "brisis", "cross"] { front.remove(key); } }
}

/// How high a storey of this piece is, where its front says it.
fn storey_of(piece: &Value) -> Option<f64> { piece["front"]["storey"].as_f64().filter(|h| *h > 1.0) }

struct EditedRoof {
    kind: String,
    axis: Point,
    high: Point,
    rise: f64,
    eave: f64,
    overhang: f64,
    compose: bool,
    dz: f64,
}

impl EditedRoof {
    fn mass<'a>(&'a self, ring: &'a [Point]) -> surface::Mass<'a> {
        surface::Mass {
            ring, kind: if self.compose { &self.kind } else if self.kind == "flat" { "flat" } else { "curved" },
            axis: self.axis, high: self.high, eave: self.eave, rise: self.rise, overhang: self.overhang,
        }
    }
}

fn read_roof(v: &Value, ring: &[Point], dz: f64) -> EditedRoof {
    let kind = v["roof_form"].as_str().or_else(|| v["roof"].as_str()).unwrap_or("flat").to_owned();
    let eave = v["eave_m"].as_f64().unwrap_or(0.0);
    if let Some([x, y, side, offset, rise, overhang]) = v.get("roof_input")
        .and_then(|input| serde_json::from_value::<[f64; 6]>(input.clone()).ok())
    {
        let axis = Point { x, y };
        let high = Point { x: -y * side, y: x * side };
        return EditedRoof { compose: surface::composed(&kind), kind, axis, high, eave: eave + offset, rise, overhang, dz };
    }
    let ridge = v["ridges"].get(0);
    let ridge_points = ridge.and_then(|r| Some((Point { x: r[0].as_f64()?, y: r[1].as_f64()? }, Point { x: r[2].as_f64()?, y: r[3].as_f64()? })));
    let axis = ridge_points.and_then(|(a, b)| {
        let (x, y) = (b.x - a.x, b.y - a.y);
        let len = x.hypot(y);
        (len > 0.1).then(|| Point { x: x / len, y: y / len })
    }).unwrap_or_else(|| min_frame(ring).map_or(Point { x: 1.0, y: 0.0 }, |f| f.u));
    let mut high = perp(axis);
    if v["roof"] == "shed" && let Some((a, _)) = ridge_points {
        let center = frame_along(ring, axis).c;
        if (a.x - center.x) * high.x + (a.y - center.y) * high.y < 0.0 {
            high = Point { x: -high.x, y: -high.y };
        }
    }
    // Older composed roofs only have their displayed dimensions. A pitched
    // roof with no ridge is a tier skirt, unless it is a dormer.
    let compose = surface::composed(&kind) && v["pans"].is_array() && (ridge_points.is_some() || v["minor"] == true);
    EditedRoof { kind, axis, high, eave, rise: v["rise_m"].as_f64().unwrap_or(0.0), overhang: 0.0, compose, dz }
}

fn clear_roof(v: &mut Value) {
    if let Some(obj) = v.as_object_mut() {
        for key in ["pans", "pan_lines", "pan_snow_sources", "gables", "roof_form", "roof_input", "features", "parapet_m"] {
            obj.remove(key);
        }
    }
}

fn split_volume(v: &Value, parts: Vec<Vec<Point>>) -> Vec<Value> {
    parts.into_iter().map(|ring| {
        let mut part = v.clone();
        part["ring"] = ring_json(&ring);
        // Each cut has its own ridge direction.
        part["ridges"] = json!([]);
        part.as_object_mut().unwrap().remove("roof_input");
        part
    }).collect()
}

fn prepare_volumes(piece: &mut Value, shape: &Shape) -> Result<(), String> {
    if !shape.holes.is_empty() {
        // Flat previews may have volumes across the court. Keep separate ranges around it.
        let Some(volumes) = piece["volumes"].as_array() else { return Ok(()) };
        let mut spans_court = false;
        for v in volumes.iter().filter(|v| !fixed_detail(v)) {
            let ring = native_ring(v)?;
            spans_court |= shape.holes.iter().any(|hole| within(&ring, ring_centroid(hole)));
        }
        if spans_court {
            if let Some(v) = volumes.iter().find(|v| !fixed_detail(v)).cloned() {
                for key in ["eave_m", "floors", "roof", "cover", "wall", "tone"] {
                    if piece[key].is_null() { piece[key] = v[key].clone(); }
                }
            }
            piece.as_object_mut().unwrap().remove("volumes");
            return Ok(());
        }
    }
    if let Some(volumes) = piece.get_mut("volumes").and_then(Value::as_array_mut) {
        for j in (0..volumes.len()).rev() {
            if fixed_detail(&volumes[j]) { continue; }
            let parts = shape_geometry::roof_parts(&native_ring(&volumes[j])?);
            if parts.len() > 1 {
                let split = split_volume(&volumes[j], parts);
                volumes.splice(j..=j, split);
            }
        }
    } else if !fixed_detail(piece) {
        let parts = shape_geometry::roof_parts(&shape.outer);
        if parts.len() > 1 {
            let volumes = split_volume(piece, parts);
            clear_roof(piece);
            piece["volumes"] = Value::Array(volumes);
        }
    }
    Ok(())
}

fn court_roof(shape: &Shape, kind: &str, pitch: f64) -> Result<Roof, String> {
    if !matches!(kind, "gable" | "hip" | "shed" | "ring") {
        return Err(format!("A {kind} roof would cover the courtyard. Choose gable, hip, shed or flat to keep it open."));
    }
    let perimeter: f64 = std::iter::once(&shape.outer).chain(&shape.holes)
        .map(|r| r.iter().zip(r.iter().cycle().skip(1)).map(|(a, b)| (b.x - a.x).hypot(b.y - a.y)).sum::<f64>())
        .sum();
    let half = (super::super::geometry::area(shape) / perimeter.max(1e-6)).min(6.0);
    Ok(Roof { kind: "ring", rise: (half * pitch.to_radians().tan()).min(5.0), ridges: vec![] })
}

fn edit_roof(v: &mut Value, ring: &[Point], court: Option<&Shape>, main: bool, controls: &Value) -> Result<EditedRoof, String> {
    let mut input = read_roof(v, ring, 0.0);
    if fixed_detail(v) { return Ok(input); }
    if ring.len() < 3 { return Err("This footprint cannot carry the requested roof".into()); }
    if v["eave_m"].as_f64().is_none() { return Err("Missing native eave height".into()); }
    let requested = controls["roof"].as_str();
    let kind = match requested.unwrap_or(v["roof"].as_str().unwrap_or("flat")) {
        "RF-GABLE" | "gable" => "gable", "RF-HIP" | "hip" => "hip", "RF-FLAT" | "flat" => "flat",
        "RF-DOME" | "dome" => "dome", "RF-PYRAMID" | "pyramid" => "pyramid", "RF-CONICAL" | "RF-CONE" | "cone" => "cone",
        "RF-SHED" | "shed" => "shed", "RF-BARREL" | "barrel" => "barrel",
        "ring" if requested.is_none() && court.is_some() => "ring",
        _ => return Err("This roof needs a new architectural model; the existing building has been retained.".into()),
    };
    if matches!(v["form"].as_str(), Some("tree" | "mushroom")) { return Err("This organic building keeps its structural crown; choose another building style to change its form.".into()); }
    let pitch = controls["roof_pitch_deg"].as_f64().unwrap_or(35.0);
    if !pitch.is_finite() || !(0.0..=80.0).contains(&pitch) { return Err("Roof pitch must be between 0 and 80 degrees.".into()); }
    let mut roof = if let Some(shape) = court.filter(|_| kind != "flat") {
        court_roof(shape, kind, pitch)?
    } else {
        roofing::fit_roof(ring, kind, pitch, input.axis, input.high, !main)
    };
    if main && roof.kind != kind && roof.kind != "ring" {
        return Err(format!("The main footprint has no usable span for a {kind} roof."));
    }
    input.kind = v["roof_form"].as_str()
        .filter(|form| requested.is_none() && roof.kind == kind && surface::composed(form))
        .unwrap_or(roof.kind).to_owned();
    input.rise = roof.rise;
    input.compose = surface::composed(&input.kind);
    if input.compose && surface::roof_heights(&input.mass(ring)).is_none() {
        if main {
            return Err(if roof.rise < 0.05 {
                format!("Increase the pitch to give the {kind} roof at least 5 cm of rise.")
            } else {
                format!("The main footprint is too narrow or irregular to form a {kind} roof.")
            });
        }
        roof = roof_of(ring, "flat", pitch, input.axis, input.high);
        input.kind = roof.kind.to_owned();
        input.rise = roof.rise;
        input.compose = false;
    }
    // Switch roof families from the wall top; a pitch-only change uses the
    // original roof datum (for instance the upper eave of a saltbox).
    if requested.is_some() { input.eave = v["eave_m"].as_f64().unwrap(); }
    v["roof"] = json!(roof.kind);
    v["rise_m"] = json!(round2(roof.rise));
    v["ridges"] = json!(roof.ridges);
    clear_roof(v);
    if input.compose && input.kind != roof.kind { v["roof_form"] = json!(&input.kind); }
    if roof.kind == "flat" && court.is_none() {
        let pan = ring.iter().map(|p| [p.x, p.y, input.eave]).collect();
        write_roof_faces(v, &[pan], &[], &[], &[]);
    }
    Ok(input)
}

// Composition omits very low gables. Close those gaps along the actual pan edges.
fn close_eaves(ring: &[Point], roof: &mut surface::Roofed) {
    let point = |p: &surface::P3| Point { x: p[0], y: p[1] };
    for (&a, &b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
        let on_wall = |p: &surface::P3| super::super::geometry::distance(point(p), a, b).0 < 1e-6;
        if roof.gables.iter().any(|g| on_wall(&g[0]) && on_wall(&g[1])) { continue; }
        for pan in &roof.pans {
            for (p, q) in pan.iter().zip(pan.iter().cycle().skip(1)) {
                let above = |p: &surface::P3| round2(p[2]) > round2(roof.eave);
                if (!above(p) && !above(q)) || !on_wall(p) || !on_wall(q) { continue; }
                if round2(p[0]) == round2(q[0]) && round2(p[1]) == round2(q[1]) { continue; }
                let mut wall = vec![[p[0], p[1], roof.eave], [q[0], q[1], roof.eave]];
                if above(q) { wall.push(*q); }
                if above(p) { wall.push(*p); }
                roof.gables.push(wall);
            }
        }
    }
}

fn write_composed(v: &mut Value, roof: surface::Roofed, input: &EditedRoof) {
    let eave = round2(roof.eave);
    v["eave_m"] = json!(eave);
    v["rise_m"] = json!(round2(roof.rise));
    let side = if input.high.x * -input.axis.y + input.high.y * input.axis.x < 0.0 { -1.0 } else { 1.0 };
    v["roof_input"] = json!([input.axis.x, input.axis.y, side, input.eave - eave, input.rise, input.overhang]);
    write_roof_faces(v, &roof.pans, &roof.lines, &roof.snow_sources, &roof.gables);
}

fn joined(a: &[Point], b: &[Point], tolerance: f64) -> bool {
    let meets = |a: &[Point], b: &[Point]| a.iter().any(|&p| {
        within(b, p) || b.iter().zip(b.iter().cycle().skip(1))
            .any(|(&s, &t)| super::super::geometry::distance(p, s, t).0 <= tolerance)
    });
    meets(a, b) || meets(b, a)
}

pub(in crate::urban) fn apply_edit(massing: &mut Value, shapes: &[Shape], patch: &Value) -> Result<(), String> {
    if !is_shape_edit(patch) { return Err("This change requires an architectural model generation.".into()); }
    let controls = &patch["overrides"];
    let floors = controls["floors"].as_u64();
    if floors.is_some_and(|floors| !(1..=100).contains(&floors)) { return Err("Storeys must be between 1 and 100.".into()); }
    let edit_roofs = controls["roof"].is_string() || !controls["roof_pitch_deg"].is_null();
    let mut edited = massing.clone();
    let pieces = edited.as_array_mut().ok_or("Missing native procedural bodies")?;
    if pieces.len() != shapes.len() { return Err("Native procedural pieces do not match their footprints".into()); }
    let main = if edit_roofs {
        shapes.iter().map(super::super::geometry::area).enumerate()
            .max_by(|a, b| a.1.total_cmp(&b.1)).map(|(i, _)| i)
    } else { None };
    let mut roofs = vec![];
    for (i, (piece, shape)) in pieces.iter_mut().zip(shapes).enumerate() {
        let storey = storey_of(piece);
        edit_front(piece, floors, edit_roofs);
        // More storeys in a hut or a tent make it taller, half as much as they would a house.
        if let Some(floors) = floors && !edit_roofs && let Some(volumes) = piece.get_mut("volumes").and_then(Value::as_array_mut) && volumes.iter().any(|v| v["plan"].is_object()) {
            let old = volumes.iter().filter(|v| !fixed_detail(v)).filter_map(|v| v["floors"].as_u64()).max().unwrap_or(1).max(1);
            let k = (1.0 + floors as f64) / (1.0 + old as f64);
            for v in volumes { raise_shape(v, k, floors); }
            raise_shape(piece, k, floors);
            continue;
        }
        if edit_roofs { prepare_volumes(piece, shape)?; }
        if let Some(volumes) = piece.get_mut("volumes").and_then(Value::as_array_mut) {
            // Another roof or more storeys: no longer the solid of its plan.
            if edit_roofs || floors.is_some() { for v in volumes.iter_mut().filter_map(Value::as_object_mut) { v.remove("plan"); } }
            let rings: Vec<Vec<Point>> = volumes.iter().map(native_ring).collect::<Result<_, _>>()?;
            let largest = (0..rings.len()).filter(|&j| main == Some(i) && !fixed_detail(&volumes[j]))
                .max_by(|&a, &b| ring_area(&rings[a]).total_cmp(&ring_area(&rings[b])));
            let deltas = floors.map(|f| edit_piece_floors(volumes, &rings, f, storey)).transpose()?;
            if edit_roofs || deltas.is_some() {
                for (j, (v, ring)) in volumes.iter_mut().zip(rings).enumerate() {
                    let roof = if edit_roofs { edit_roof(v, &ring, None, largest == Some(j), controls)? }
                        else { read_roof(v, &ring, deltas.as_ref().map_or(0.0, |d| d[j])) };
                    roofs.push((i, Some(j), ring, roof));
                }
            }
        } else {
            let dz = floors.filter(|_| !fixed_detail(piece)).map(|f| set_floors(piece, f, storey)).transpose()?.map(|(_, dz)| dz);
            if edit_roofs {
                let court = (!shape.holes.is_empty()).then_some(shape);
                let roof = edit_roof(piece, &shape.outer, court, main == Some(i), controls)?;
                roofs.push((i, None, shape.outer.clone(), roof));
            } else if let Some(dz) = dz {
                roofs.push((i, None, shape.outer.clone(), read_roof(piece, &shape.outer, dz)));
            }
        }
    }
    let rebuild = roofs.iter().enumerate().any(|(i, (_, _, ring, r))| r.compose && (edit_roofs
        || roofs.iter().enumerate().any(|(j, (_, _, other, s))| i != j
            && (r.dz - s.dz).abs() > 0.011 && joined(ring, other, 0.35 + r.overhang + s.overhang))));
    if rebuild {
        let specs: Vec<_> = roofs.iter().map(|(_, _, ring, r)| r.mass(ring)).collect();
        let composed = surface::compose(&specs);
        drop(specs);
        for ((i, j, ring, input), roof) in roofs.into_iter().zip(composed) {
            if let Some(mut roof) = roof {
                let piece = &mut pieces[i];
                let v = if let Some(j) = j { &mut piece["volumes"][j] } else { piece };
                if edit_roofs && !fixed_detail(v) { close_eaves(&ring, &mut roof); }
                write_composed(v, roof, &input);
            }
        }
    }
    for piece in pieces {
        if let Some(volumes) = piece["volumes"].as_array() {
            let height = |v: &Value| v["eave_m"].as_f64().unwrap_or(0.0)
                + if edit_roofs { v["rise_m"].as_f64().unwrap_or(0.0) } else { 0.0 };
            let tallest = volumes.iter().filter(|v| v["minor"] != true)
                .max_by(|a,b| height(a).total_cmp(&height(b))).cloned();
            if let Some(v) = tallest { for key in ["floors","eave_m","rise_m","roof","ridges"] { piece[key] = v[key].clone(); } }
        }
    }
    *massing = edited;
    Ok(())
}
