use magna_urbis_core::material::{MaterialSourceBuilder, TileHeader, TileRequest};
use serde_json::{Value, json};
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    time::{Duration, SystemTime},
};

struct TestCache(PathBuf);

impl Drop for TestCache {
    fn drop(&mut self) {
        let _ = fs::remove_dir(&self.0);
    }
}

struct Engine {
    child: Child,
    port: u16,
}

impl Engine {
    fn start(cache: &Path) -> Self {
        let child = Command::new(env!("CARGO_BIN_EXE_magna-urbis-local"))
            .args(["--port", "0"])
            .env("MAGNA_LOCAL_ADDR", "127.0.0.1:0")
            .env("MAGNA_MATERIAL_CACHE_DIR", cache)
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut engine = Self { child, port: 0 };
        let mut ready = String::new();
        BufReader::new(engine.child.stdout.take().unwrap())
            .read_line(&mut ready)
            .unwrap();
        engine.port = serde_json::from_str::<Value>(&ready).unwrap()["port"]
            .as_u64()
            .unwrap() as u16;
        assert_ne!(engine.port, 8791);
        assert_ne!(engine.port, 8793);
        eprintln!("Private material test engine at 127.0.0.1:{}", engine.port);
        engine
    }

    fn begin_post(&self, path: &str, body: &[u8]) -> TcpStream {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, self.port)).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(20)))
            .unwrap();
        write!(stream, "POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nOrigin: tauri://localhost\r\nContent-Type: application/octet-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", self.port, body.len()).unwrap();
        stream.write_all(body).unwrap();
        stream
    }

    fn finish_post(mut stream: TcpStream) -> (u16, Vec<u8>) {
        let mut reply = Vec::new();
        stream.read_to_end(&mut reply).unwrap();
        let head_end = reply
            .windows(4)
            .position(|bytes| bytes == b"\r\n\r\n")
            .unwrap()
            + 4;
        let head = std::str::from_utf8(&reply[..head_end]).unwrap();
        assert!(head.contains("Access-Control-Allow-Origin: tauri://localhost"));
        let status = head.split_whitespace().nth(1).unwrap().parse().unwrap();
        (status, reply.split_off(head_end))
    }

    fn post(&self, path: &str, body: &[u8]) -> (u16, Vec<u8>) {
        Self::finish_post(self.begin_post(path, body))
    }

    fn material(&self, header: &Value, bytes: &[u8]) -> (Value, Vec<u8>) {
        let (status, mut reply) = self.try_material(header, bytes);
        assert_eq!(status, 200, "{}", String::from_utf8_lossy(&reply));
        let length = u32::from_le_bytes(reply[..4].try_into().unwrap()) as usize;
        let bytes = reply.split_off(4 + length);
        (serde_json::from_slice(&reply[4..]).unwrap(), bytes)
    }

    fn try_material(&self, header: &Value, bytes: &[u8]) -> (u16, Vec<u8>) {
        Self::finish_post(self.begin_material(header, bytes))
    }

    fn begin_material(&self, header: &Value, bytes: &[u8]) -> TcpStream {
        let header = serde_json::to_vec(header).unwrap();
        let mut body = (header.len() as u32).to_le_bytes().to_vec();
        body.extend(header);
        body.extend_from_slice(bytes);
        self.begin_post("/terrain/material", &body)
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[test]
fn private_engine_transfers_current_planes_and_keeps_cache_across_restarts() {
    let nonce = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let cache = TestCache(
        std::env::temp_dir().join(format!("magna-material-{}-{nonce}", std::process::id())),
    );
    let engine = Engine::start(&cache.0);
    let source_identity = json!({"world":"material-fixture","products":"initial"});
    let height: Vec<f32> = (0..256)
        .map(|i| (i / 16) as f32 * 0.5 + (i % 16) as f32 * 0.75)
        .collect();
    let raw_height: Vec<_> = height.iter().flat_map(|v| v.to_le_bytes()).collect();
    let register = json!({"op":"register","session":"material-fixture","sourceIdentity": source_identity, "rasters":[{"kind":"height","x":713,"y":-912,"width":1536,"n":16}]});
    let (registered, bytes) = engine.material(&register, &raw_height);
    assert!(bytes.is_empty());
    let handle = registered["sourceHandle"].clone();
    let recipe = json!({"kind":"physical","schemaVersion":1,"seed":477,
        "climate":{"temperature":12,"rainfall":850,"date":0.5},
        "water":{"visible":true,"lakes":true,"waves":0,"coldOffset":0,"thaw":0,"seaIce":null,"lakeDrawdown":0,
            "riverMouths":false,"proceduralLakeShore":true,"fresh":[0,0,0,0],"reach":[0.12,0.38,0.30],"bed":[0.63,0.46,0.28]}});
    let encoding = json!({"min": -8, "span": 128});
    let configure = json!({"op":"configure","session":"material-fixture","sourceHandle":handle,"recipe":recipe,"heightEncoding":encoding});
    let (configured, _) = engine.material(&configure, &[]);
    let mut tile = json!({"op":"tile","session":"material-fixture","request":{
        "sourceHandle":handle,"materialIdentity":configured["materialIdentity"],"requestId":1,
        "level":1,"signedPixelOrigin":[-2,3],"interiorSize":128,"gutter":12,"metresPerTexel":6}});

    let (header, bytes) = engine.material(&tile, &[]);
    let actual_header: TileHeader = serde_json::from_value(header).unwrap();
    let direct = MaterialSourceBuilder::new(713.0, -912.0, 1536.0, 16, height)
        .unwrap()
        .register(
            handle.as_u64().unwrap() as u32,
            Some(serde_json::from_value(source_identity).unwrap()),
        )
        .unwrap()
        .configure(
            serde_json::from_value(recipe).unwrap(),
            serde_json::from_value(encoding).unwrap(),
        )
        .unwrap();
    let request: TileRequest = serde_json::from_value(tile["request"].clone()).unwrap();
    let expected = direct.bake_tile(request, &[], false, || false).unwrap();
    assert_eq!(actual_header, expected.header);
    assert_eq!(bytes, expected.bytes);
    assert_eq!(bytes.len(), 152 * 152 * 12);
    tile["keyOnly"] = true.into();
    let (key, payload) = engine.material(&tile, &[]);
    assert!(payload.is_empty());
    assert_eq!(
        key["cacheKey"],
        json!(direct.tile_cache_key(request, &[]).unwrap())
    );
    tile["keyOnly"] = false.into();
    tile["request"]["gutter"] = 1024.into();
    assert_eq!(engine.try_material(&tile, &[]).0, 400);
    tile["request"]["gutter"] = 12.into();
    assert_eq!(engine.try_material(&tile, &[0]).0, 400);

    let stage = json!({"op":"register","session":"material-fixture","previousSourceHandle":handle,
        "sourceIdentity":{"world":"material-fixture","products":"with-holdings"},
        "rasters":[{"kind":"landDetail","x":713,"y":-912,"width":1536,"n":4}]});
    assert_eq!(engine.try_material(&stage, &[0]).0, 400);
    assert_eq!(engine.try_material(&tile, &[]).0, 200);
    let (staged, _) = engine.material(&stage, &[0; 64]);
    assert_ne!(staged["sourceHandle"], tile["request"]["sourceHandle"]);
    assert_eq!(engine.try_material(&tile, &[]).0, 400);
    tile["request"]["sourceHandle"] = staged["sourceHandle"].clone();
    tile["request"]["materialIdentity"] = staged["materialIdentity"].clone();
    assert_eq!(engine.try_material(&tile, &[]).0, 200);
    tile["request"]["interiorSize"] = 512.into();
    tile["request"]["metresPerTexel"] = 2.into();
    let (_, fine) = engine.material(&tile, &[]);
    assert_eq!(fine.len(), 536 * 536 * 12);

    let fixture: Value = serde_json::from_str(include_str!(
        "../../terrain/src/material/contract_fixture.json"
    ))
    .unwrap();
    let flat = json!({"op":"configure","session":"material-fixture","sourceHandle":staged["sourceHandle"],
        "recipe":fixture["flat"],"heightEncoding":fixture["heightEncoding"]});
    let (configured, _) = engine.material(&flat, &[]);
    tile["request"]["materialIdentity"] = configured["materialIdentity"].clone();
    let (flat, payload) = engine.material(&tile, &[]);
    assert_eq!(flat["constantPlanes"], fixture["flatConstants"]);
    assert!(payload.is_empty());

    let mut physical_again = configure.clone();
    physical_again["sourceHandle"] = staged["sourceHandle"].clone();
    let (active, _) = engine.material(&physical_again, &[]);
    tile["request"]["materialIdentity"] = active["materialIdentity"].clone();
    tile["request"]["interiorSize"] = 1024.into();
    tile["request"]["gutter"] = 0.into();
    tile["request"]["metresPerTexel"] = 1.5.into();
    let pending = engine.begin_material(&tile, &[]);
    let release =
        json!({"op":"release","session":"material-fixture","sourceHandle":staged["sourceHandle"]});
    assert_eq!(engine.material(&release, &[]).0["released"], true);
    assert_eq!(Engine::finish_post(pending).0, 400);
    assert_eq!(engine.try_material(&tile, &[]).0, 400);

    let disk_key = "ab".repeat(32);
    let mut record = b"MTC1".to_vec();
    record.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    record.extend_from_slice(&[0xab; 32]);
    // The E1 decoder owns payload checksum validation.
    record.extend_from_slice(&[0; 32]);
    record.extend(bytes);
    let mut write = disk_key.as_bytes().to_vec();
    write.extend_from_slice(&record);
    assert_eq!(
        engine.post("/terrain/material/cache/probe", &[]),
        (204, Vec::new())
    );
    assert_eq!(
        engine.post("/terrain/material/cache/read", disk_key.as_bytes()),
        (404, Vec::new())
    );
    assert_eq!(
        engine.post("/terrain/material/cache/write", &write),
        (204, Vec::new())
    );
    drop(engine);

    let restarted = Engine::start(&cache.0);
    assert_eq!(
        restarted.post("/terrain/material/cache/read", disk_key.as_bytes()),
        (200, record)
    );
    assert_eq!(
        restarted.post("/terrain/material/cache/delete", disk_key.as_bytes()),
        (204, Vec::new())
    );
    assert_eq!(
        restarted.post("/terrain/material/cache/read", disk_key.as_bytes()),
        (404, Vec::new())
    );
}
