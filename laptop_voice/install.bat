@echo off
setlocal
title Jarvis laptop voice - installer
set "DEST=%LOCALAPPDATA%\JarvisVoice"
echo.
echo  Installing Jarvis's laptop voice into %DEST%
echo  (same voice as the server, made on this computer so he answers faster)
echo.

rem ---- 1. Python ----
where py >nul 2>nul
if errorlevel 1 (
  echo  Python isn't installed yet. Installing it now...
  winget install -e --id Python.Python.3.12 --silent --accept-package-agreements --accept-source-agreements
  echo.
  echo  Python is installed. Close this window and double-click install.bat again to continue.
  pause
  exit /b 0
)

rem ---- 2. ffmpeg (gives Jarvis his AI 2.5 sound) ----
where ffmpeg >nul 2>nul
if errorlevel 1 (
  if not exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe" (
    echo  Installing ffmpeg...
    winget install -e --id Gyan.FFmpeg --silent --accept-package-agreements --accept-source-agreements
  )
)

rem ---- 3. Stop an older copy if it's running, then copy the helper ----
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='pythonw.exe'\" | Where-Object { $_.CommandLine -like '*voice_helper*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }" >nul 2>nul
if not exist "%DEST%" mkdir "%DEST%"
xcopy /E /I /Y /Q "%~dp0*" "%DEST%\" >nul

rem ---- 4. Its own Python packages (kept separate from anything else on this computer) ----
if not exist "%DEST%\venv\Scripts\python.exe" (
  echo  Setting up...
  py -3 -m venv "%DEST%\venv"
)
echo  Installing the voice engine (a few minutes the first time)...
"%DEST%\venv\Scripts\python.exe" -m pip install --quiet --upgrade pip
"%DEST%\venv\Scripts\python.exe" -m pip install --quiet kokoro-onnx soundfile numpy
if errorlevel 1 (
  echo.
  echo  The voice engine didn't install. Send Claude a photo of this window.
  pause
  exit /b 1
)

rem ---- 5. The voice model (about 330 MB, once) ----
echo  Downloading Jarvis's voice model (about 330 MB, only the first time)...
"%DEST%\venv\Scripts\python.exe" "%DEST%\fetch_models.py"
if errorlevel 1 (
  echo.
  echo  The voice model didn't download. Check the internet connection and run install.bat again.
  pause
  exit /b 1
)

rem ---- 6. Start with Windows (hidden) and start now ----
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
rem The helper runs from its own folder, so the downloaded folder isn't "in use" and can be deleted afterwards.
> "%STARTUP%\JarvisVoice.vbs" echo Set sh = CreateObject("WScript.Shell")
>> "%STARTUP%\JarvisVoice.vbs" echo sh.CurrentDirectory = "%DEST%"
>> "%STARTUP%\JarvisVoice.vbs" echo sh.Run """%DEST%\venv\Scripts\pythonw.exe"" ""%DEST%\voice_helper.py""", 0, False
pushd "%DEST%"
wscript "%STARTUP%\JarvisVoice.vbs"
popd

echo  Starting the voice...
timeout /t 12 /nobreak >nul
curl -s http://127.0.0.1:4701/health
echo.
echo.
echo  Done. If you see "ok": true above, close this window, then reload Jarvis in Chrome.
echo  Chrome may ask to let Jarvis use devices on your local network: click Allow.
echo.
pause
