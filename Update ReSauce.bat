@echo off
setlocal
rem Downloads the newest ReSauce from GitHub into this folder.
rem Your saved mods are kept: they live in Chrome, not in these files.
cd /d "%~dp0"
set /p REPO=<repo.txt
echo Updating ReSauce from https://github.com/%REPO% ...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.ServicePointManager]::SecurityProtocol -bor 3072;" ^
  "$dest=(Get-Location).Path; $repo='%REPO%';" ^
  "$tmp=Join-Path $env:TEMP ('resauce-'+[guid]::NewGuid()); New-Item -ItemType Directory $tmp | Out-Null;" ^
  "$zip=Join-Path $tmp 'u.zip';" ^
  "Invoke-WebRequest ('https://github.com/'+$repo+'/archive/refs/heads/main.zip') -OutFile $zip -UseBasicParsing;" ^
  "Expand-Archive $zip $tmp; if (-not (Test-Path (Join-Path (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName 'manifest.json'))) { throw 'The download was not complete.' };" ^
  "$src=(Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName;" ^
  "robocopy $src $dest /E /XF 'Update ReSauce.bat' 'version.txt' /R:2 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null; if ($LASTEXITCODE -ge 8) { throw 'Some files could not be copied. Close anything using this folder and try again.' };" ^
  "Set-Content (Join-Path $dest 'version.txt') ([DateTimeOffset]::Now.ToUnixTimeSeconds());" ^
  "Remove-Item $tmp -Recurse -Force;" ^
  "$v=(Get-Content (Join-Path $dest 'manifest.json') -Raw | ConvertFrom-Json).version; Write-Host ('Done: ReSauce v'+$v)"
if errorlevel 1 (
  echo.
  echo The update didn't work. Check your internet connection, or download the ZIP from GitHub instead.
) else (
  echo Chrome picks up the new version within a minute. Reload the Shredsauce page after that.
)
echo.
pause
