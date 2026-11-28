$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath 'docker-compose.staging.yml')) { throw 'Run from repository root.' }
if (Test-Path -LiteralPath '.env.staging') { throw '.env.staging exists; keep it to preserve DB credentials. No overwrite.' }
function New-HexSecret {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ([BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
}
$lines = @('D08_PORT=5580', ('D08_DB_PASSWORD=' + (New-HexSecret)), ('AUTH_JWT_SECRET=' + (New-HexSecret)), ('AUTH_VERIFICATION_PEPPER=' + (New-HexSecret)), ('TICKET_LOOKUP_SECRET=' + (New-HexSecret)), 'STAGING_SEED_DEMO=true')
[IO.File]::WriteAllLines((Join-Path (Get-Location).Path '.env.staging'), [string[]]$lines, [Text.Encoding]::ASCII)
Write-Host 'Created ignored .env.staging. No secret values printed.'
