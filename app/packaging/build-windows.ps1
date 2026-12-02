param(
  [string]$OutputDirectory = (Join-Path $PSScriptRoot "release")
)

# Build sequence: Vite assets -> prepare-windows-package.mjs embedded files ->
# Rust loopback launcher -> executable, third-party notices, readme, and checksum.
# windows-launcher/src/main.rs hosts the bundled site and opens its local URL.

$ErrorActionPreference = "Stop"
$appRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$launcherRoot = Join-Path $PSScriptRoot "windows-launcher"

foreach ($tool in @("node", "npm", "cargo", "rustc", "rustup")) {
  # Check all host tools before starting the multi-stage build.
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    throw "Required build tool '$tool' was not found. Install Node.js LTS and the Rust MSVC toolchain, then run this script again."
  }
}

$rustHostTarget = rustc -vV | Select-String "host: x86_64-pc-windows-msvc"
$target = rustup target list --installed | Select-String "^x86_64-pc-windows-msvc$"
if (-not $rustHostTarget -or -not $target) {
  throw "The Rust MSVC toolchain and target are required. Install Rust for Windows (MSVC) and Visual Studio Build Tools with the C++ workload."
}
if (-not (Get-Command "link.exe" -ErrorAction SilentlyContinue)) {
  throw "Open an x64 Native Tools PowerShell for Visual Studio, then run this build script there so the MSVC linker is available."
}

Push-Location $appRoot
try {
  if (-not (Test-Path (Join-Path $appRoot "node_modules"))) {
    npm ci
    if ($LASTEXITCODE -ne 0) { throw "npm ci failed." }
  }
  npm run build:web
  if ($LASTEXITCODE -ne 0) { throw "The web app build failed." }
  node scripts/prepare-windows-package.mjs
  if ($LASTEXITCODE -ne 0) { throw "Preparing the embedded app failed." }
  Push-Location $launcherRoot
  try {
    cargo fmt
    if ($LASTEXITCODE -ne 0) { throw "Formatting the launcher failed." }
    cargo build --release --target x86_64-pc-windows-msvc
    if ($LASTEXITCODE -ne 0) { throw "The Windows launcher build failed." }
  }
  finally {
    Pop-Location
  }

  New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
  $exe = Join-Path $launcherRoot "target\x86_64-pc-windows-msvc\release\NeonFormCoach.exe"
  Copy-Item -Force $exe (Join-Path $OutputDirectory "NeonFormCoach.exe")
  Copy-Item -Force (Join-Path $appRoot "THIRD_PARTY_NOTICES.md") (Join-Path $OutputDirectory "THIRD_PARTY_NOTICES.md")
  Copy-Item -Force (Join-Path $PSScriptRoot "WINDOWS-README.txt") (Join-Path $OutputDirectory "README.txt")
  $hash = (Get-FileHash (Join-Path $OutputDirectory "NeonFormCoach.exe") -Algorithm SHA256).Hash.ToLowerInvariant()
  Set-Content -Encoding ASCII -NoNewline -Path (Join-Path $OutputDirectory "SHA256SUMS.txt") -Value "$hash  NeonFormCoach.exe"
  Write-Host "Windows package ready: $OutputDirectory\NeonFormCoach.exe"
  Write-Host "SHA-256: $hash"
}
finally {
  Pop-Location
}
