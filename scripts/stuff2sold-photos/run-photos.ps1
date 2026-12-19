# Runs the Stuff2Sold photo inbox job (on demand or every 15 minutes). Add -DryRun to see what it would do.
param([switch]$DryRun)
$dir = $PSScriptRoot
$node = 'C:\Program Files\nodejs\node.exe'
New-Item -ItemType Directory -Force "$dir\logs" | Out-Null
$log = "$dir\logs\photos-$(Get-Date -Format 'yyyy-MM-dd').log"
if (-not $env:S2S_PHOTO_SECRET) { $env:S2S_PHOTO_SECRET = [Environment]::GetEnvironmentVariable('S2S_PHOTO_SECRET', 'User') }
$args2 = @("$dir\stuff2sold-photos.mjs"); if ($DryRun) { $args2 += '--dry-run' }
& $node @args2 2>&1 | ForEach-Object { "$_" } | Tee-Object -FilePath $log -Append
exit $LASTEXITCODE

