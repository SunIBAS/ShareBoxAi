@echo off
rem FreeDrive release build. Double-click this file in the repository root.
rem  1 stop the old server   2 check the frontend   3 build the Go server
rem  4 assemble build\pkg    5 write build\FreeDrive.zip
cd /d "%~dp0"
setlocal

set "WEB=cmd\freedrive\web"
set "BUILD=build"
set "PKG=%BUILD%\pkg"
set "ZIP=%BUILD%\FreeDrive.zip"

if not exist "%WEB%\index.html" (
    echo [ERROR] build.bat must stay in the repository root.
    pause
    exit /b 1
)
if not exist "%BUILD%" mkdir "%BUILD%"

echo [1/5] stopping freedrive.exe
taskkill /f /im freedrive.exe >nul 2>&1

echo [2/5] checking the frontend
where node >nul 2>&1
if errorlevel 1 (
    echo [WARN] node.exe not found - skipping the syntax check.
) else (
    for %%F in ("%WEB%\js\*.js" "%WEB%\locales\*.js") do (
        node --check "%%~fF" >nul 2>&1
        if errorlevel 1 (
            echo [ERROR] syntax error in %%~fF
            goto :fail
        )
    )
)

echo [3/5] building freedrive.exe
where go >nul 2>&1
if errorlevel 1 (
    echo [ERROR] go.exe not found - install Go and add it to PATH.
    goto :fail
)
set "CGO_ENABLED=0"
go build -trimpath -ldflags "-s -w" -o "%BUILD%\freedrive.exe" .\cmd\freedrive
if errorlevel 1 goto :fail

echo [4/5] assembling build\pkg
if exist "%PKG%" rmdir /s /q "%PKG%"
mkdir "%PKG%"
copy /y "%BUILD%\freedrive.exe" "%PKG%\freedrive.exe" >nul || goto :fail
copy /y "scripts\START-release.txt" "%PKG%\START.txt" >nul || goto :fail
(
    echo {
    echo   "port": 18086,
    echo   "language": "zh-CN",
    echo   "mounts": []
    echo }
) > "%PKG%\freedrive.json"

if not exist "release" mkdir "release"
copy /y "%PKG%\freedrive.exe" "release\freedrive.exe" >nul || goto :fail
copy /y "%PKG%\START.txt" "release\START.txt" >nul

echo [5/5] writing %ZIP%
if exist "%ZIP%" del /q "%ZIP%"
powershell -NoProfile -Command "Compress-Archive -LiteralPath '%PKG%\freedrive.exe','%PKG%\freedrive.json','%PKG%\START.txt' -DestinationPath '%ZIP%' -Force"
if errorlevel 1 goto :fail
if not exist "%ZIP%" goto :fail

echo.
echo OK: %ZIP%
echo     release\freedrive.exe updated
exit /b 0

:fail
echo.
echo [ERROR] build failed - see the messages above.
pause
exit /b 1
