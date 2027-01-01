# Build against the official Microsoft signed WebView2 SDK, no redistributable DLL.
param([Parameter(Mandatory)][string]$Stage,[Parameter(Mandatory)][string]$Cache)
$ErrorActionPreference='Stop'
$env:PSModulePath=(Join-Path $PSHOME 'Modules')+';'+$env:PSModulePath
$version='1.0.4402.50'
$digest='CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
$archive=Join-Path $Cache "webview-$version.zip"
if (!(Test-Path -LiteralPath $archive)) {
    Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $archive
}
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $digest) {throw 'Unexpected WebView2 SDK archive hash'}
$nuget=Join-Path $Stage 'sdk'
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::ExtractToDirectory($archive,$nuget)
$native=Join-Path $nuget 'build/native'
Copy-Item -LiteralPath (Join-Path $nuget 'LICENSE.txt') -Destination (Join-Path $Stage 'loader-license.txt')
Copy-Item -LiteralPath (Join-Path $nuget 'NOTICE.txt') -Destination (Join-Path $Stage 'loader-notice.txt')
$vswhere=Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio/Installer/vswhere.exe'
$vs=& $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vs) {throw 'Visual Studio C++ x64 tools required'}
Import-Module (Join-Path $vs 'Common7/Tools/Microsoft.VisualStudio.DevShell.dll')
Enter-VsDevShell -VsInstallPath $vs -SkipAutomaticLocation -DevCmdArguments '-arch=x64 -host_arch=x64' | Out-Null
Set-Location -LiteralPath $Stage
& rc.exe /nologo /c65001 /fo game.res game.rc
if($LASTEXITCODE) {throw 'Resource compiler failed'}
& cl.exe /nologo /utf-8 /std:c++20 /EHsc /W4 /O2 /MT /DUNICODE /D_UNICODE /I. "/I$native/include" "$PSScriptRoot/game.cpp" game.res "$native/x64/WebView2LoaderStatic.lib" user32.lib shell32.lib shlwapi.lib gdi32.lib ole32.lib oleaut32.lib advapi32.lib uuid.lib version.lib /Fe:game.exe /link /SUBSYSTEM:WINDOWS /DYNAMICBASE /NXCOMPAT /OPT:REF /OPT:ICF /INCREMENTAL:NO
if($LASTEXITCODE) {throw 'Link failed'}
& dumpbin.exe /nologo /dependents game.exe
