param(
 [Parameter(Mandatory=$true)][Guid] $Application,
 [Parameter(Mandatory=$true)][long] $Repository,
 [Parameter(Mandatory=$true)][string] $Keystore,
 [Parameter(Mandatory=$true)][string] $Alias
)
$ErrorActionPreference='Stop'
$dir=Join-Path $env:LOCALAPPDATA 'SurakshaDeployDesk'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$store=Read-Host 'Keystore password' -AsSecureString
if(!$store.Length){throw 'Empty password'}
$key=Read-Host 'Key password (Enter for same)' -AsSecureString
if(!$key.Length){$key=$store}
@{repository=$Repository;keystore=(Resolve-Path -LiteralPath $Keystore).Path;alias=$Alias;store=($store | ConvertFrom-SecureString);key=($key | ConvertFrom-SecureString)} | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $dir "$Application.signing.json")
Write-Output 'Signing profile encrypted for this Windows user'
