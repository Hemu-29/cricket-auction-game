# Fetches the two agent tools that are not vendored in .claude/skills (they are plugins/CLIs, not single skill folders).
# Run from the project root in PowerShell:  powershell -ExecutionPolicy Bypass -File scripts\setup-skills.ps1
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path tools | Out-Null
foreach ($r in @('DietrichGebert/ponytail','morluto/rea')) {
  $name = Split-Path $r -Leaf
  if (-not (Test-Path "tools\$name")) { git clone --depth 1 "https://github.com/$r" "tools\$name" }
}
Write-Host "Cloned into .\tools. Follow tools\ponytail\INSTALL.md and tools\rea\docs\getting-started\installation.md to register them with your agent."
