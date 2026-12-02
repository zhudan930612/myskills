param(
  [switch]$DryRun,
  [switch]$ShowPaths,
  [string]$HomeDir,
  [string]$AgentsRoot,
  [string]$SharedPath,
  [string]$ClaudePath,
  [string]$CursorPath,
  [string]$GeminiPath,
  [string]$CodexPath,
  [string]$PiPath
)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'path-resolution.ps1')

$resolvedPaths = Resolve-SkillSyncPaths `
  -ScriptPath $PSCommandPath `
  -HomeDir $HomeDir `
  -AgentsRoot $AgentsRoot `
  -SharedPath $SharedPath `
  -ClaudePath $ClaudePath `
  -CursorPath $CursorPath `
  -GeminiPath $GeminiPath `
  -CodexPath $CodexPath `
  -PiPath $PiPath

$agentsSkills = $resolvedPaths.sharedPath
$manifestPath = $resolvedPaths.manifestPath
$claudeSkills = $resolvedPaths.claudePath
$cursorSkills = $resolvedPaths.cursorPath
$geminiSkills = $resolvedPaths.geminiPath
$codexSkills = $resolvedPaths.codexPath
$piSkills = $resolvedPaths.piPath

# 技能忽略列表 - 这些技能会被同步脚本完全忽略
$IgnoreSkills = @('superpowers', '.claude')

function Invoke-Change {
  param(
    [string]$Message,
    [scriptblock]$Action
  )
  if ($DryRun) {
    Write-Output "[DRYRUN] $Message"
  } else {
    & $Action
    Write-Output "[APPLY] $Message"
  }
}

function Get-SharedSkillNames {
  param([string]$RootPath)

  if (-not (Test-Path $RootPath)) {
    return @()
  }

  return @(
    Get-ChildItem -Path $RootPath -Directory -Force -ErrorAction SilentlyContinue |
      Where-Object { $IgnoreSkills -notcontains $_.Name } |
      ForEach-Object { $_.Name } |
      Sort-Object
  )
}

function Sync-ManifestFromSharedRoot {
  param(
    [string]$ManifestPath,
    [string]$SharedRoot
  )

  if (-not (Test-Path $ManifestPath)) {
    throw "Manifest not found: $ManifestPath"
  }

  $manifest = Get-Content -Raw $ManifestPath | ConvertFrom-Json
  if (-not $manifest.skills) {
    throw "Manifest missing skills array: $ManifestPath"
  }

  $manifestNames = @($manifest.skills | ForEach-Object { $_.name })
  $sharedExisting = Get-SharedSkillNames -RootPath $SharedRoot
  $missingNames = @($sharedExisting | Where-Object { $manifestNames -notcontains $_ })

  foreach ($name in $missingNames) {
    $entry = [pscustomobject]@{
      name = $name
      scope = 'shared'
      source = 'local:managed'
      owner = 'local'
      status = 'active'
    }

    if ($DryRun) {
      Write-Output "[DRYRUN] Register missing manifest entry: $name"
    } else {
      $manifest.skills += $entry
      Write-Output "[APPLY] Register missing manifest entry: $name"
    }
  }

  if ((-not $DryRun) -and $missingNames.Count -gt 0) {
    $manifest.updatedAt = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ssK')
    $manifest.skills = @($manifest.skills | Sort-Object name)
    $manifest | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $ManifestPath -Encoding UTF8
  }

  return @{
    Manifest = $manifest
    SharedExisting = $sharedExisting
    MissingNames = $missingNames
  }
}

function Remove-SafeDir {
  param([string]$TargetDir)
  $it = Get-Item -Force $TargetDir -ErrorAction SilentlyContinue
  if (-not $it) { return }
  if ($it.LinkType -eq 'Junction') {
    [System.IO.Directory]::Delete($TargetDir)
  } else {
    Remove-Item -Recurse -Force $TargetDir
  }
}

function Ensure-DirLink {
  param(
    [string]$LinkPath,
    [string]$TargetPath
  )

  if (-not (Test-Path $TargetPath)) {
    Write-Warning "Target missing, skip link: $TargetPath"
    return
  }

  $existingItem = Get-Item -Force $LinkPath -ErrorAction SilentlyContinue
  if ($existingItem) {
    $ok = $false
    if ($existingItem.LinkType -eq 'Junction') {
      $target = ($existingItem.Target | Select-Object -First 1)
      if ($target) {
        $ok = (Normalize-SkillSyncPath $target) -ieq (Normalize-SkillSyncPath $TargetPath)
      }
    }
    if ($ok) {
      return
    }
    Invoke-Change "Remove existing $LinkPath" { Remove-SafeDir $LinkPath }
  }

  Invoke-Change "Create junction $LinkPath -> $TargetPath" {
    New-Item -ItemType Junction -Path $LinkPath -Target $TargetPath | Out-Null
  }
}

function Sync-Client {
  param(
    [string]$ClientPath,
    [string[]]$SharedNames,
    [string[]]$AllowedExtraNames = @()
  )

  $clientItem = Get-Item -Force $ClientPath -ErrorAction SilentlyContinue
  if ($clientItem -and $clientItem.LinkType -eq 'Junction') {
    $clientTarget = ($clientItem.Target | Select-Object -First 1)
    if ($clientTarget -and ((Normalize-SkillSyncPath $clientTarget) -ieq (Normalize-SkillSyncPath $agentsSkills))) {
      throw "Refusing to sync client path that is a junction to shared root: $ClientPath -> $agentsSkills"
    }
  }

  $existing = Get-ChildItem -Path $ClientPath -Directory -Force -ErrorAction SilentlyContinue
  foreach ($item in $existing) {
    # 跳过忽略列表中的技能
    if ($IgnoreSkills -contains $item.Name) { continue }
    if (($SharedNames -notcontains $item.Name) -and ($AllowedExtraNames -notcontains $item.Name)) {
      Invoke-Change "Remove extra client skill $($item.FullName)" { Remove-SafeDir $item.FullName }
    }
  }

  foreach ($name in $SharedNames) {
    # 跳过忽略列表中的技能
    if ($IgnoreSkills -contains $name) { continue }
    $target = Join-Path $agentsSkills $name
    $link = Join-Path $ClientPath $name
    Ensure-DirLink -LinkPath $link -TargetPath $target
  }
}

if ($ShowPaths -or $DryRun) {
  Write-SkillSyncResolvedPaths -ResolvedPaths $resolvedPaths
  Write-Output ''
}

if (-not (Test-Path $manifestPath)) {
  throw "Manifest not found: $manifestPath"
}

$manifestSync = Sync-ManifestFromSharedRoot -ManifestPath $manifestPath -SharedRoot $agentsSkills
$manifest = $manifestSync.Manifest
$shared = @($manifest.skills | Where-Object { $_.scope -eq 'shared' -and $_.status -ne 'deprecated' -and ($IgnoreSkills -notcontains $_.name) } | ForEach-Object { $_.name })
$codexOnly = @($manifest.skills | Where-Object { $_.scope -eq 'codex-only' -and $_.status -ne 'deprecated' -and ($IgnoreSkills -notcontains $_.name) } | ForEach-Object { $_.name })
$geminiOnly = @($manifest.skills | Where-Object { $_.scope -eq 'gemini-only' -and $_.status -ne 'deprecated' -and ($IgnoreSkills -notcontains $_.name) } | ForEach-Object { $_.name })

$clientDefs = @(
  @{ name = 'Claude'; path = $claudeSkills; extras = @('synced') },
  @{ name = 'Cursor'; path = $cursorSkills; extras = @() },
  @{ name = 'Gemini'; path = $geminiSkills; extras = $geminiOnly },
  @{ name = 'Codex'; path = $codexSkills; extras = @('.system') + $codexOnly },
  @{ name = 'Pi'; path = $piSkills; extras = @() }
)

$syncedClients = New-Object System.Collections.Generic.List[string]
$skippedClients = New-Object System.Collections.Generic.List[string]

foreach ($client in $clientDefs) {
  if (-not (Test-Path $client.path)) {
    $skippedClients.Add($client.name) | Out-Null
    Write-Output "[SKIP] Missing client skills directory: $($client.name) -> $($client.path)"
    continue
  }

  Sync-Client -ClientPath $client.path -SharedNames $shared -AllowedExtraNames $client.extras
  $syncedClients.Add($client.name) | Out-Null
}

Write-Output "Sync completed. shared=$($shared.Count), codex-only=$($codexOnly.Count), gemini-only=$($geminiOnly.Count), dryRun=$($DryRun.IsPresent), synced=$(@($syncedClients).Count), skipped=$(@($skippedClients).Count)"
Write-Output "Synced clients: $(if ($syncedClients.Count -gt 0) { $syncedClients -join ', ' } else { 'none' })"
Write-Output "Skipped clients (missing dir): $(if ($skippedClients.Count -gt 0) { $skippedClients -join ', ' } else { 'none' })"

