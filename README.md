# Taher

Taher means "to be clean" in Hebrew. It is a Windows 11 desktop app: a bar of glassy pills over the real desktop, a Start search, and an Alt+Tab switcher. Colors follow the wallpaper.

This is an independent recreation. It is not affiliated with Oriel.

## What it does

- Hides the Windows taskbar while it runs, and draws a bar at the top or bottom of the screen.
- Widget pills sit at both ends. The center pill shows the time, then whatever is happening: now playing, a timer, a calendar event, a login code, or a message.
- Hover the center pill for weather, timer, focus, stash, to-dos, notifications, and the week.
- Press the Windows key and type to search apps, files, and settings, evaluate a sum such as `18% of 240`, or run `timer 10 min` or `focus 25`.
- Alt+Tab shows window cards. Type a letter or two to filter, then release Alt to switch.
- Quick controls cover Wi-Fi, Bluetooth, sound, brightness, and battery saver.
- Drop a file on the center pill to stash it.
- Settings change bar position, wallpaper, and which widgets are shown.

## Safety

Taher is built so a missing taskbar cannot stick.

- Quit from the tray icon, from Settings, or with **Ctrl+Alt+Shift+Q**.
- Quitting, crashing, or uninstalling restores the Windows taskbar.
- `TaherRestore.exe` puts the taskbar back even if Taher is not running.

## Install

See [INSTALL.md](INSTALL.md).

## Build on Windows

```bat
npm install
npm run dist
```

That writes `dist/Taher-Setup-1.0.0.exe` and `dist/Taher-Portable-1.0.0.exe`.

A Linux machine can cross-compile the same artifacts with the .NET 8 SDK, Wine, and `npm run dist`.
