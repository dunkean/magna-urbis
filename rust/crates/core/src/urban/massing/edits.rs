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

fn set_floors(v: &mut Value, floors: u64) -> Result<(f64, f64), String> {
    let base = v["base_m"].as_f64().unwrap_or(0.0);
    let eave = v["eave_m"].as_f64().ok_or("Missing native eave height")?;
    let old = v["floors"].as_u64().unwrap_or(1).max(1);
    let new_eave = round2(base + (eave - base) * floors as f64 / old as f64);
    v["eave_m"] = json!(new_eave);
    v["floors"] = json!(floors);
    let dz = new_eave - eave;
    lift_faces(v, dz);
    Ok((eave, dz))
}

fn edit_piece_floors(volumes: &mut [Value], rings: &[Vec<Point>], floors: u64) -> Result<Vec<f64>, String> {
    let mut supports = vec![];
    let mut deltas = vec![0.0; volumes.len()];
    for (i, v) in volumes.iter_mut().enumerate().filter(|(_, v)| !fixed_detail(v)) {
        let (eave, dz) = set_floors(v, floors)?;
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

fn edit_roof(v: &mut Value, ring: &[Point], holes: bool, controls: &Value) -> Result<EditedRoof, String> {
    let mut input = read_roof(v, ring, 0.0);
    if fixed_detail(v) { return Ok(input); }
    if ring.len() < 3 { return Err("This footprint cannot carry the requested roof".into()); }
    if v["eave_m"].as_f64().is_none() { return Err("Missing native eave height".into()); }
    let requested = controls["roof"].as_str();
    let kind = match requested.unwrap_or(v["roof"].as_str().unwrap_or("flat")) {
        "RF-GABLE" | "gable" => "gable", "RF-HIP" | "hip" => "hip", "RF-FLAT" | "flat" => "flat",
        "RF-DOME" | "dome" => "dome", "RF-PYRAMID" | "pyramid" => "pyramid", "RF-CONICAL" | "RF-CONE" | "cone" => "cone",
        "RF-SHED" | "shed" => "shed", "RF-BARREL" | "barrel" => "barrel",
        _ => return Err("This roof needs a new architectural model; the existing building has been retained.".into()),
    };
    if holes && kind != "flat" { return Err("This roof cannot cover the existing courtyard without changing its plan.".into()); }
    if matches!(v["form"].as_str(), Some("tree" | "mushroom")) { return Err("This organic building keeps its structural crown; choose another building style to change its form.".into()); }
    let pitch = controls["roof_pitch_deg"].as_f64().unwrap_or(35.0);
    if !pitch.is_finite() || !(0.0..=80.0).contains(&pitch) { return Err("Roof pitch must be between 0 and 80 degrees.".into()); }
    let roof = roof_of(ring, kind, pitch, input.axis, input.high);
    if roof.kind != kind { return Err("This roof does not fit the existing body; choose a flat or shed roof, or edit the footprint.".into()); }
    let form = requested.is_none().then(|| v["roof_form"].as_str()).flatten()
        .filter(|form| surface::composed(form)).unwrap_or(kind).to_owned();
    input.compose = surface::composed(&form) && (v["pans"].is_array() || !roofing::rectangular_eaves(ring, input.axis));
    // Switch roof families from the wall top; a pitch-only change uses the
    // original roof datum (for instance the upper eave of a saltbox).
    if requested.is_some() { input.eave = v["eave_m"].as_f64().unwrap(); }
    v["roof"] = json!(roof.kind);
    v["rise_m"] = json!(round2(roof.rise));
    v["ridges"] = json!(roof.ridges);
    let obj = v.as_object_mut().ok_or("Invalid native massing")?;
    for key in ["pans", "pan_lines", "pan_snow_sources", "gables", "roof_form", "roof_input", "features", "parapet_m"] { obj.remove(key); }
    if input.compose && form != kind { obj.insert("roof_form".into(), json!(&form)); }
    input.kind = form;
    input.rise = roof.rise;
    Ok(input)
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
    let mut roofs = vec![];
    for (i, (piece, shape)) in pieces.iter_mut().zip(shapes).enumerate() {
        if let Some(volumes) = piece.get_mut("volumes").and_then(Value::as_array_mut) {
            let rings: Vec<Vec<Point>> = volumes.iter().map(native_ring).collect::<Result<_, _>>()?;
            let deltas = floors.map(|f| edit_piece_floors(volumes, &rings, f)).transpose()?;
            if edit_roofs || deltas.is_some() {
                for (j, (v, ring)) in volumes.iter_mut().zip(rings).enumerate() {
                    let roof = if edit_roofs { edit_roof(v, &ring, false, controls)? }
                        else { read_roof(v, &ring, deltas.as_ref().map_or(0.0, |d| d[j])) };
                    roofs.push((i, Some(j), ring, roof));
                }
            }
        } else {
            let dz = floors.filter(|_| !fixed_detail(piece)).map(|f| set_floors(piece, f)).transpose()?.map(|(_, dz)| dz);
            if edit_roofs {
                let roof = edit_roof(piece, &shape.outer, !shape.holes.is_empty(), controls)?;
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
        let specs: Vec<_> = roofs.iter().map(|(_, _, ring, r)| surface::Mass {
            ring, kind: if r.compose { r.kind.as_str() } else if r.kind == "flat" { "flat" } else { "curved" },
            axis: r.axis, high: r.high, eave: r.eave, rise: r.rise, overhang: r.overhang,
        }).collect();
        let composed = surface::compose(&specs);
        drop(specs);
        for ((i, j, _, input), roof) in roofs.into_iter().zip(composed) {
            if let Some(roof) = roof {
                let piece = &mut pieces[i];
                let v = if let Some(j) = j { &mut piece["volumes"][j] } else { piece };
                write_composed(v, roof, &input);
            }
        }
    }
    for piece in pieces {
        if let Some(volumes) = piece["volumes"].as_array() {
            let tallest = volumes.iter().filter(|v| v["minor"] != true).max_by(|a,b| a["eave_m"].as_f64().unwrap_or(0.0).total_cmp(&b["eave_m"].as_f64().unwrap_or(0.0))).cloned();
            if let Some(v) = tallest { for key in ["floors","eave_m","rise_m","roof","ridges"] { piece[key] = v[key].clone(); } }
        }
    }
    *massing = edited;
    Ok(())
}
