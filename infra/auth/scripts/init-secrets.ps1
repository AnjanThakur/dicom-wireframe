[CmdletBinding()]
param(
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$secretsDirectory = Join-Path $root 'secrets'
$postgresPath = Join-Path $secretsDirectory 'postgres.env'
$keycloakPath = Join-Path $secretsDirectory 'keycloak.env'

function New-LocalSecret {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
    }
    finally {
        $rng.Dispose()
    }
    return [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

New-Item -ItemType Directory -Force -Path $secretsDirectory | Out-Null
& (Join-Path $PSScriptRoot 'protect-secrets.ps1')

if (-not $Force -and ((Test-Path $postgresPath) -or (Test-Path $keycloakPath))) {
    throw "Secret files already exist. Use -Force only to rotate local secrets; an existing PostgreSQL volume will then need an explicit destructive reset."
}

$values = @{
    PostgresSuperuser = New-LocalSecret
    KeycloakDb        = New-LocalSecret
    AuthMigrator      = New-LocalSecret
    GatewayRuntime    = New-LocalSecret
    ClinicalOwner     = New-LocalSecret
    BootstrapAdmin    = New-LocalSecret
    GatewayClient     = New-LocalSecret
    OperatorOne       = New-LocalSecret
    OperatorTwo       = New-LocalSecret
    Admin             = New-LocalSecret
}

$postgresLines = @(
    "POSTGRES_PASSWORD=$($values.PostgresSuperuser)"
    "KEYCLOAK_DB_PASSWORD=$($values.KeycloakDb)"
    "CINE_AUTH_MIGRATOR_PASSWORD=$($values.AuthMigrator)"
    "CINE_GATEWAY_PASSWORD=$($values.GatewayRuntime)"
    "CINE_CLINICAL_OWNER_PASSWORD=$($values.ClinicalOwner)"
)

$keycloakLines = @(
    "KC_DB_PASSWORD=$($values.KeycloakDb)"
    "KC_BOOTSTRAP_ADMIN_PASSWORD=$($values.BootstrapAdmin)"
    "CATHLAB_GATEWAY_CLIENT_SECRET=$($values.GatewayClient)"
    "CATHLAB_OPERATOR1_PASSWORD=$($values.OperatorOne)"
    "CATHLAB_OPERATOR2_PASSWORD=$($values.OperatorTwo)"
    "CATHLAB_ADMIN_PASSWORD=$($values.Admin)"
)

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($postgresPath, (($postgresLines -join "`n") + "`n"), $utf8NoBom)
[System.IO.File]::WriteAllText($keycloakPath, (($keycloakLines -join "`n") + "`n"), $utf8NoBom)

Write-Output "Created ignored local secret files:"
Write-Output "  $postgresPath"
Write-Output "  $keycloakPath"
Write-Output "No secret values were printed. Do not commit these files."
