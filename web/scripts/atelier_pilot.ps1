# Launch from the main checkout after reserving the shared build slot.
# pwsh -NoProfile -File web/scripts/atelier_pilot.ps1 [-Preview] [-WebOnly] [-WasmOnly]
param([switch]$Preview,[switch]$WebOnly,[switch]$WasmOnly,[ValidateRange(1024,65535)][int]$Port=5301)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/../..").Path
$web=Join-Path $root 'web'
$out=Join-Path $web 'out/atelier/pilot-v4'
$package=Join-Path $out 'package'
$folder=if ($Port -eq 5301) { 'dist' } else { "dist-$Port" }
$dist=Join-Path $out $folder
$cfg=Join-Path $web "vite.atelier-pilot.$PID.local.config.ts"
$prior=$env:VITE_ATELIER_PILOT
if ($WasmOnly -and $WebOnly) {throw 'Choose only one build target'}
if (Test-Path -LiteralPath $cfg) {throw 'Pilot config already present'}
New-Item -ItemType Directory -Force $package | Out-Null
if (!$WebOnly) {
    $bindgen=(Get-Command wasm-bindgen -ErrorAction SilentlyContinue).Source
    if (!$bindgen) {
        $bindgen=Get-ChildItem "$env:LOCALAPPDATA/.wasm-pack/wasm-bindgen-*/wasm-bindgen.exe" |
            Where-Object {(& $_.FullName --version) -eq 'wasm-bindgen 0.2.129'} |
            Select-Object -ExpandProperty FullName -First 1
    }
    if (!$bindgen) {throw 'Install wasm-bindgen-cli matching Cargo.lock or use the wasm-pack cache.'}
    & pwsh -NoProfile -File "$root/rust/scripts/cargo-sync.ps1" build --locked -p magna-urbis-interiors-wasm --target wasm32-unknown-unknown --release --features pilot
    if ($LASTEXITCODE) {throw 'Rust build failed'}
    & $bindgen --target web --out-dir $package "$root/rust/target/wasm32-unknown-unknown/release/magna_urbis_interiors_wasm.wasm"
    if ($LASTEXITCODE) {throw 'wasm-bindgen failed'}
    [IO.File]::WriteAllText("$package/package.json",'{"type":"module"}')
}
Push-Location $web
try {
    $env:VITE_ATELIER_PILOT='1'
    $src=[IO.File]::ReadAllText("$web/vite.v2.config.ts")
    $src=$src.Replace("resolve(web, 'dist-v2')","resolve(web, 'out/atelier/pilot-v4/$folder')").Replace("resolve(web, 'out/.vite-v2')","resolve(web, 'out/atelier/pilot-v4/.vite')")
    if (!$src.Contains("const output = resolve(web, 'out/atelier/pilot-v4/$folder')")) {throw 'Check isolated output path'}
    [IO.File]::WriteAllText($cfg,$src)
    if (!$WasmOnly) {
        & node --max-old-space-size=12288 node_modules/vite/bin/vite.js build --config $cfg
        if ($LASTEXITCODE) {throw 'Vite build failed'}
    }
    if (Test-Path $dist) {
        New-Item -ItemType Directory -Force "$dist/pilot" | Out-Null
        Copy-Item "$package/magna_urbis_interiors_wasm*" "$dist/pilot" -Force
        & node scripts/atelier_city_pilot.mjs $dist
        if ($LASTEXITCODE) {throw 'Workshop city link failed'}
    }
    if ($Preview) {
        Remove-Item -LiteralPath $cfg
        Write-Host "http://127.0.0.1:$Port/ville.html"
        Write-Host "http://127.0.0.1:$Port/v2.html?atelier=1&plans=1&lang=fr"
        & node node_modules/vite/bin/vite.js preview --config vite.v2.config.ts --outDir $dist --host 127.0.0.1 --port $Port --strictPort
        if ($LASTEXITCODE) {throw 'Pilot preview failed'}
    }
} finally {
    $env:VITE_ATELIER_PILOT=$prior
    Remove-Item -LiteralPath $cfg -ErrorAction SilentlyContinue
    Pop-Location
}
