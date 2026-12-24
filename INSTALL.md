# Install Taher on a Windows 11 laptop

Do this on the laptop yourself. Nothing here installs Taher remotely.

## Before you start

- Windows 11, 64-bit.
- The build is unsigned, so SmartScreen may warn. Choose **More info**, then **Run anyway**.
- Keep `TaherRestore.exe` somewhere easy to find. It restores the Windows taskbar if anything goes wrong.

## Installer

1. Run `Taher-Setup-1.0.0.exe`.
2. Choose an install folder if you want, then finish setup.
3. Open **Taher** from the Start menu or the desktop shortcut.
4. Taher hides the normal taskbar and draws its own bar. A tray icon stays in the notification area. If the tray is hidden with the taskbar, use the **•••** button on the Taher bar, or **Ctrl+Alt+Shift+Q**.

## Portable

1. Run `Taher-Portable-1.0.0.exe`.
2. No install folder is required. Quit the same way as the installed app.

## Everyday use

- Hover the center pill to open the day panel. Move away and it folds back.
- Click **Start** on the bar, or press the Windows key, then type.
- Press **Ctrl+Space**, or the search button on the bar, for Spotlight. Type to find apps, settings, and files. Use the arrow keys and Enter. Esc closes it. If Ctrl+Space is taken, set another shortcut in Settings.
- Press **Alt+Tab** to switch windows. Type part of a name to filter.
- Open **AI** from the bar, or choose Ask AI in Spotlight. Pick Grok, Gemini, Claude, or ChatGPT. Each one needs your own API key, saved in Settings. Without a key, the panel says so and does not call the provider.
- A local AI agent can talk to the running app at `127.0.0.1` without taking over the bar. See `AI-INTERFACE.md`. Turn that interface off in Settings if you do not want it.
- Click the monitor button on the bar, or **Open Jarvis desktop** in Settings, to watch the remote desktop. It opens view only. Use **Take control** only when a task should be handed over. Set the noVNC or remote desktop URL in Settings first.
- Click a status pill, or the sound pill, for quick controls.
- Drag a file onto the center pill to stash it.
- Open Settings from **•••** to move the bar, pick a wallpaper, and add or remove widgets.

## Quit and get the taskbar back

Use any one of these:

- Tray icon → **Quit Taher**
- Bar **•••** → **Quit Taher and restore the taskbar**
- **Ctrl+Alt+Shift+Q**

If the taskbar is still missing:

1. Press **Ctrl+Shift+Esc** to open Task Manager.
2. End **Taher** and **TaherHelper** if they are running.
3. Run `TaherRestore.exe` from the install folder, usually `resources\helper\TaherRestore.exe`.
4. If needed, restart Windows Explorer from Task Manager.

Uninstalling Taher from Windows Settings also runs the restore step.

## Screenshots

The comparison screenshots were taken on a Linux desktop with Starry Night as the wallpaper. They show the Taher bar, hover panel, Start search, Alt+Tab, and Spotlight. A Linux dock can still appear at the bottom of those shots. The faint date and time that previously showed through the bar was the Linux XFCE panel clock, not a Taher label. Alt+Tab on Linux uses sample windows with drawn thumbnails. Spotlight file search on Linux scans the preview folders. They are not a recording of Windows 11, and they do not prove that the Windows taskbar was hidden or restored.

## What this build does not do

- It does not replace Windows itself. It hides the taskbar and draws Taher on top of the real desktop.
- Now playing uses whatever Windows already knows is playing. If nothing is reporting playback, the pill stays on the clock.
- Login codes and messages use sample alerts in this build unless a later version is granted notification access.
- Weather uses a fixed sample reading.
- The app is not code-signed.
