# Backup for a manual (non-Docker) Windows install: database dump + uploaded documents.
# Schedule with Task Scheduler, e.g. daily at 02:30:
#   powershell -ExecutionPolicy Bypass -File D:\implementation-tracker\deploy\backup.ps1
# The database password is read from PGPASSWORD or %APPDATA%\postgresql\pgpass.conf.
param(
  [string]$PgBin = "C:\Program Files\PostgreSQL\16\bin",
  [string]$Database = "implementation_tracker",
  [string]$User = "tracker_app",
  [int]$KeepDays = 30
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "backups"
New-Item -ItemType Directory -Force $out | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
& "$PgBin\pg_dump.exe" -h localhost -U $User -d $Database -Fc -f (Join-Path $out "db-$stamp.dump")
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }
$uploads = Join-Path $root "uploads"
if (Test-Path $uploads) { Compress-Archive -Path $uploads -DestinationPath (Join-Path $out "uploads-$stamp.zip") }
Get-ChildItem $out -File | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } | Remove-Item
Write-Output "$(Get-Date) backup done: $out\db-$stamp.dump"
# Restore: pg_restore -h localhost -U tracker_app -d implementation_tracker --clean --if-exists backups\db-XXXX.dump
