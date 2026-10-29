param([string]$Destination = '')
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if (-not $Destination) { $Destination = Join-Path (Get-Location) ('backups\finance-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.dump') }
$taskParent = Split-Path $Destination -Parent
New-Item -ItemType Directory -Path $taskParent -Force | Out-Null
# Write binary dump inside the container, then copy it without PowerShell text conversion.
docker compose exec -T db pg_dump -U finance -d finance -Fc -f /tmp/finance-backup.dump
if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed' }
docker compose cp db:/tmp/finance-backup.dump $Destination
if ($LASTEXITCODE -ne 0) { throw 'Backup copy failed' }
Write-Host "Backup: $Destination"
