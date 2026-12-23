param([int]$NodePid, [string]$Profile, [switch]$GpuPeers)
$ErrorActionPreference = 'Stop'
$checkpoint = Join-Path $env:TEMP 'magna-compare-baseline.checkpoint'
if (!$Profile -and $env:COMPARE_RESUME -eq '1' -and (Test-Path -LiteralPath $checkpoint)) {
    throw 'Baseline checkpoint requested. Resume uses completed JSON and starts from the next missing run.'
}
# Capture cores: 9 to the last one (0xFFFE00 on 24 cores, 0xFE00 on 16 threads).
$mask = [IntPtr](([long]1 -shl [Environment]::ProcessorCount) - 0x200)
if ($NodePid) {
    $proc = Get-Process -Id $NodePid
    $proc.ProcessorAffinity = $mask
    if ($proc.ProcessorAffinity -ne $mask) { throw 'Could not pin Node to the capture cores' }
    [Console]::WriteLine('0x{0:X}' -f [long]$mask)
    return
}
if ($GpuPeers) {
    $peer = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" |
        Where-Object { $_.CommandLine -match '--user-data-dir=.*[\\/](?:magna-compare-|ground-bench-|glsl-check-)' } |
        Select-Object -First 1
    if ($peer) { [Console]::WriteLine($peer.ProcessId) } else { [Console]::WriteLine('IDLE') }
    return
}
if ($Profile) {
    $all = @(Get-CimInstance Win32_Process -Filter "Name='chrome.exe'")
    $roots = @($all | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($Profile) })
    if (!$roots.Count) { throw "No Chrome PID found for the measurement profile" }
    $family = @{}
    foreach ($proc in $roots) { $family[[int]$proc.ProcessId] = $true }
    do {
        $count = $family.Count
        foreach ($proc in $all) {
            if ($family.ContainsKey([int]$proc.ParentProcessId)) { $family[[int]$proc.ProcessId] = $true }
        }
    } while ($count -ne $family.Count)
    foreach ($id in $family.Keys) {
        $proc = Get-Process -Id $id -ErrorAction SilentlyContinue
        if ($proc -and $proc.ProcessorAffinity -ne $mask) { throw "Unexpected affinity for Chrome PID $id" }
    }
    $family.Keys -join ','
    return
}
$mutex = [System.Threading.Mutex]::new($false, 'Global\magna-urbis-cargo')
$owned = $false
try {
    try { $owned = $mutex.WaitOne() }
    catch [System.Threading.AbandonedMutexException] { $owned = $true }
    while (Get-Process cargo,rustc,wasm-pack,wasm-opt -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 2 }
    [Console]::WriteLine('IDLE')
    [Console]::In.ReadLine() | Out-Null
} finally {
    if ($owned) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
