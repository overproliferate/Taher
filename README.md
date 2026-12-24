# Taher

Taher means "to be clean" in Hebrew. It is a Windows 11 desktop app: a bar of glassy pills over the real desktop, a Start search, and an Alt+Tab switcher. Colors follow the wallpaper. The Taher mark is a sleek solid water-drop head with two plain oval eyes and no pupils. It is not Oriel's mark.

This is an independent recreation. It is not affiliated with Oriel.

## What it does

- Hides the Windows taskbar while it runs, and draws a bar at the top or bottom of the screen.
- Widget pills sit at both ends. The center pill shows the time, then whatever is happening: now playing, a timer, a calendar event, a login code, or a message. A login code expands into a panel with the digits and a Copy button.
- Windows notifications, including phone notifications that Phone Link mirrors to the PC, pop up in Taher's own panel and then stay in the notifications list. If notification access is not granted, Settings says access is needed.
- Hover the center pill for weather, timer, focus, stash, to-dos, notifications, and the week.
- Press the Windows key and type to search apps, files, and settings, evaluate a sum such as `18% of 240`, or run `timer 10 min` or `focus 25`.
- Press **Ctrl+Space**, or the search button on the bar, for Spotlight: a centered search field with apps, settings, files, calculator, unit conversion, and the same timer and focus commands. Arrow keys move the selection, Enter opens it, and Esc closes it. A selected file shows a preview. Change the shortcut in Settings if Ctrl+Space is already used by an input-language switch.
- Alt+Tab shows window cards with a preview, an app icon, and the title. Type a letter or two to filter, then release Alt to switch.
- Quick controls cover Wi-Fi, Bluetooth, sound, brightness, and battery saver.
- Drop a file on the center pill to stash it.
- Settings change bar position, wallpaper, which widgets are shown, the Spotlight shortcut, and the default AI assistant.
- The AI panel talks to Grok, Gemini, Claude, or ChatGPT with your own API key. Usage shown is counted on this PC from the provider’s reply, not from a billing account.
- A local agent interface on `127.0.0.1` can read Taher and make the same kinds of changes while the human bar stays usable. See [AI-INTERFACE.md](AI-INTERFACE.md).
- The Jarvis desktop button opens a separate window for a remote desktop URL set in Settings. It starts in view only. Take control hands the mouse and keyboard to that desktop, and Return to view only switches back.
- Taher starts in dark mode. Light or dark can be switched in Settings or from the Light or dark widget, and the choice is remembered.
- Settings lists 115 widgets. Each one can be added to the left or right of the bar and opens its own panel. Account widgets stay not connected until a key is saved.
- Taher is a per-user add-on, like a puzzle piece that sits alongside Windows. It starts when that Windows user signs in and runs beside the desktop. The setting is on by default, uses the normal per-user startup entry, and can be turned off in Settings. Setup installs for the current user only. Taher does not replace the Windows shell, change Winlogon, or modify Windows system files.

## Safety

Taher is built so a missing taskbar cannot stick.

- Quit from the tray icon, from Settings, or with **Ctrl+Alt+Shift+Q**.
- Quitting, crashing, or uninstalling restores the Windows taskbar.
- Uninstalling also removes the per-user startup entry and the per-user identity package used for notification access.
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
