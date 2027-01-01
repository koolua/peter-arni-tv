# Builds android\PeterArniTV.apk using the tools that come with Android Studio.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$sdk = "$env:LOCALAPPDATA\Android\Sdk"
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$tools = (Get-ChildItem "$sdk\build-tools" | Sort-Object { [version]($_.Name -replace '[^\d.].*') } | Select-Object -Last 1).FullName
$jar = (Get-ChildItem "$sdk\platforms\android-*\android.jar" | Select-Object -Last 1).FullName
$key = "$env:USERPROFILE\.android\debug.keystore"     # Android Studio's standard test key
$out = "$here\build"

function Invoke-Tool($exe) {
    & $exe @args
    if ($LASTEXITCODE -ne 0) { throw "$(Split-Path $exe -Leaf) failed" }
}

if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory "$out\classes" | Out-Null

Invoke-Tool "$tools\aapt2.exe" compile --dir "$here\res" -o "$out\res.zip"
Invoke-Tool "$tools\aapt2.exe" link -I $jar --manifest "$here\AndroidManifest.xml" -o "$out\app.apk" "$out\res.zip"
Invoke-Tool "$env:JAVA_HOME\bin\javac.exe" --release 17 '-Xlint:-options' '-Xlint:-deprecation' -classpath $jar -d "$out\classes" "$here\src\com\peterarni\tv\MainActivity.java"
$classes = (Get-ChildItem "$out\classes" -Recurse -Filter *.class).FullName
Invoke-Tool "$tools\d8.bat" --release --min-api 28 --lib $jar --output $out @classes
# Added file by file with forward slashes: aapt2 on Windows writes "lib\x.js", which Android can't find
Copy-Item "$here\..\app" "$out\assets" -Recurse
Push-Location $out
try {
    $files = Get-ChildItem assets -Recurse -File | ForEach-Object { $_.FullName.Substring($out.Length + 1).Replace('\', '/') }
    Invoke-Tool "$tools\aapt.exe" add app.apk classes.dex @files | Out-Null
} finally { Pop-Location }
Invoke-Tool "$tools\zipalign.exe" -f -p 4 "$out\app.apk" "$out\aligned.apk"
Invoke-Tool "$tools\apksigner.bat" sign --ks $key --ks-pass pass:android --out "$here\PeterArniTV.apk" "$out\aligned.apk"
Invoke-Tool "$tools\apksigner.bat" verify "$here\PeterArniTV.apk"
"Built $here\PeterArniTV.apk ({0:N1} MB)" -f ((Get-Item "$here\PeterArniTV.apk").Length / 1MB)
