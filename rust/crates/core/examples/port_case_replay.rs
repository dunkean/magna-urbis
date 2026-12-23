//! Replay a captured quarters request through the engine's own terrain, physical relief included. No server.
use magna_urbis_core::{settlements::{Raster,Terrain},urban::{LayoutConfig,Site,Street,VectorGeography}};
use serde::Deserialize;
#[derive(Deserialize)]
struct Physical {n:usize,height:Vec<f32>,interpolation:Option<String>,#[serde(default)] floor:f32}
#[derive(Deserialize)]
#[serde(rename_all="camelCase")]
struct Case {seed:String,n:usize,width:f64,height:Vec<f32>,water:Vec<u8>,water_level:Vec<f32>,river_width:Vec<f32>,river_ids:Vec<i32>,physical:Option<Physical>,geometry:Option<VectorGeography>,sites:Vec<Site>,roads:Vec<Street>,layout_config:LayoutConfig}
fn main()->Result<(),Box<dyn std::error::Error>> {
    let args:Vec<_>=std::env::args().collect();
    let f:Case=serde_json::from_slice(&std::fs::read(&args[1])?)?;
    let mut terrain=Terrain::new(Raster{width:f.width,n:f.n,height:&f.height,water:&f.water,water_level:&f.water_level,river_width:&f.river_width,river_ids:&f.river_ids})?;
    if let Some(p)=f.physical {
        match p.interpolation.as_deref() {
            Some("bspline")=>terrain.set_physical_spline(p.n,p.height,p.floor)?,
            None=>terrain.set_physical_height(p.n,p.height)?,
            Some(mode)=>return Err(format!("Unknown physical interpolation: {mode}").into()),
        }
    }
    if let Some(geometry)=f.geometry { terrain.set_urban_geometry(geometry)?; }
    let layouts=terrain.urban_quarters(&f.seed,&f.sites,&f.layout_config,&f.roads)?;
    std::fs::create_dir_all(&args[2])?;
    std::fs::write(format!("{}/layouts.json",args[2]),serde_json::to_vec(&layouts)?)?;
    println!("{}",serde_json::json!({"detachment":f.layout_config.port_detachment,"shelter":f.layout_config.port_shelter,"layouts":layouts.iter().map(|l|serde_json::json!({"center":l.center,"blocks":l.blocks.len(),"quarters":l.quarters.len(),"quays":l.streets.iter().filter(|s|s.role=="quay").collect::<Vec<_>>(),"works":l.streets.iter().filter(|s|matches!(s.role.as_str(),"mole"|"pier"|"landing")).collect::<Vec<_>>() })).collect::<Vec<_>>()}));
    Ok(())
}

