# Install Taher on a Windows 11 laptop

Do this on the laptop yourself. Nothing here installs Taher remotely.

## Before you start

- Windows 11, 64-bit.
- The build is unsigned, so SmartScreen may warn. Choose **More info**, then **Run anyway**.
- Keep `TaherRestore.exe` somewhere easy to find. It restores the Windows taskbar if anything goes wrong.

## Installer

1. Run `Taher-Setup-1.0.0.exe`.
2. Setup installs Taher for the signed-in user only, under that user's profile. It does not install for every user on the PC, and it does not ask to replace Windows. Taher is an add-on that runs alongside Windows.
3. Choose an install folder if you want, then finish setup.
4. Open **Taher** from the Start menu or the desktop shortcut.
5. Setup writes the normal per-user startup entry, so Taher starts with that user's later sign-ins unless the startup setting is turned off. After sign-in, the Taher bar is what you see. It hides the normal taskbar and draws its own bar beside Windows. A tray icon stays in the notification area. If the tray is hidden with the taskbar, use the **•••** button on the Taher bar, or **Ctrl+Alt+Shift+Q**.

## Portable

1. Run `Taher-Portable-1.0.0.exe`.
2. No install folder is required. Quit the same way as the installed app.
3. The first launch trusts Taher's identity certificate for the current user and registers the per-user identity package, so the helper can ask for notification access. To remove that package later, run `Get-AppxPackage -Name Taher.Identity | Remove-AppxPackage` in PowerShell.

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
- Taher starts in dark mode. Settings has a Light or dark control, and the choice is remembered.
- Open Settings from **•••** to move the bar, pick a wallpaper, and add or remove any of the 115 widgets. A widget that needs an account says it is not connected until its key is saved.
- **Start Taher when you sign in to Windows** is on by default. It uses the normal per-user startup entry, so Taher comes back for that user after sign-in and runs alongside Windows as an add-on. Turn it off in Settings if you do not want that. Taher does not replace the Windows shell, change Winlogon, or modify Windows system files.
- Click or hover a widget pill to open that widget's panel.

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

Uninstalling Taher from Windows Settings restores the taskbar, removes the per-user startup entry, and removes the per-user identity package and the Taher certificate that setup trusted for this user.

## Screenshots

The comparison screenshots were taken on a Linux desktop with Starry Night as the wallpaper. They show the Taher bar, hover panel, Start search, Alt+Tab, and Spotlight. A Linux dock can still appear at the bottom of those shots. The faint date and time that previously showed through the bar was the Linux XFCE panel clock, not a Taher label. Alt+Tab on Linux uses sample windows with drawn thumbnails. Spotlight file search on Linux scans the preview folders. They are not a recording of Windows 11, and they do not prove that the Windows taskbar was hidden or restored.

## What this build does not do

- It does not replace Windows itself, change Winlogon, or modify Windows system files. It is a per-user add-on that starts at that user's sign-in, hides the taskbar while it runs, and draws Taher on top of the real desktop. Setup is not a machine-wide install.
- Now playing uses whatever Windows already knows is playing. If nothing is reporting playback, the pill stays on the clock.
- Windows notifications, including phone notifications mirrored by Phone Link, appear in Taher only after notification access is granted. The helper is an unpackaged exe, and Windows gives `UserNotificationListener` access only to a process with package identity. Setup, or the first portable launch, registers a per-user sparse identity package for the current user. That package declares the `userNotificationListener` capability and points at the installed helper. It does not replace the Windows shell, change Winlogon, or modify Windows system files. Uninstall removes the package. If access is missing, Settings says so and Taher does not invent notifications. Phone Link must be paired on the laptop for a Samsung phone's notifications to reach Windows. This registration has not been tested on a real Windows laptop.
- Windows may still show its own toast beside Taher's panel. Taher does not change Focus Assist or other Windows notification settings. To hide the Windows banner while leaving the notification readable, turn off banners for that app in Windows Settings, System, Notifications.
- A login code in a notification expands the center pill into a Login code panel with a Copy button. The code is read from the notification text.
- Weather stays blank until a city is set in Settings. It then uses Open-Meteo and does not invent a temperature.
- The app is not code-signed.
