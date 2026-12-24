# Taher

Taher means "to be clean" in Hebrew. It is a Windows 11 desktop app: a bar of glassy pills over the real desktop, a Start search, and an Alt+Tab switcher. Colors follow the wallpaper.

This is an independent recreation. It is not affiliated with Oriel.

## What it does

- Hides the Windows taskbar while it runs, and draws a bar at the top or bottom of the screen.
- Widget pills sit at both ends. The center pill shows the time, then whatever is happening: now playing, a timer, a calendar event, a login code, or a message.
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
