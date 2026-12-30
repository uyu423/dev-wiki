---
title: "Why the Mission Control Three-Finger Swipe Intermittently Stops Working, and How to Diagnose It"
description: "Candidate causes and a diagnostic sequence for the Mission Control three-finger swipe on a Bluetooth Magic Trackpad intermittently not responding. Confirmed on macOS 26.1 (Tahoe), as of 2026-09."
createdAt: 2026-09-18T09:28:06.007Z
updatedAt: 2026-09-18T09:28:07.197Z
tags: ["mission-control","macos","troubleshooting","trackpad","bluetooth"]
---

> [!NOTE]
> On a Bluetooth-connected Magic Trackpad, the three-finger swipe for Mission Control intermittently stops responding. Candidate causes and a diagnostic sequence to tell them apart. Confirmed on macOS 26.1 (Tahoe, as of 2026-09).

## Symptom

On a Bluetooth-connected Magic Trackpad, swiping up with three fingers to open Mission Control intermittently stops responding. Clicking, scrolling, and two-finger gestures keep working the whole time. Opening `System Settings > Trackpad` makes the gesture work again immediately.

This reproduced identically on two separate Macs. Both use a Bluetooth Magic Trackpad, and neither uses Universal Control. That rules out a single device's misconfiguration — this looks like an issue in the macOS + Magic Trackpad (Bluetooth) combination itself.

## Cause

Apple has not published an official explanation. This is an unresolved bug that has persisted from macOS Monterey through Tahoe (26.1, as of 2026-09). Community reports point to two overlapping causes.

- The `Dock` process, which handles gesture recognition, intermittently loses its gesture-recognition state. Built-in trackpad users report the same symptom, so this cause is independent of trackpad type.
- A Bluetooth Magic Trackpad switches its transport mode to save battery (`TPTransportSwitch`). At the moment of that switch, `Dock` fails to re-subscribe to the new multitouch session. This is reported disproportionately by wireless Magic Trackpad users.

Opening `System Settings > Trackpad` fixes it because that panel forces a fresh multitouch session to draw its live preview.

On this Mac, Karabiner-Elements — the same tool used for [setting up ESC to English](/ko/dev/MacOS/Setting-up-ESC-to-English-in-MacOS) — was an early suspect, since it accesses HID devices with root privileges. Checking `~/.config/karabiner/karabiner.json` ruled it out: only two keyboards are registered, with no rules for the trackpad or any pointing device.

## Diagnosis: telling the two causes apart

When the symptom appears, try the following steps in order **before** opening System Settings. Which step fixes it tells you the cause.

1. Run `killall Dock` in Terminal. Dock restarts automatically and window layout is preserved. If this fixes it, the cause is the `Dock` recognizer.
2. If not, disconnect and reconnect the Magic Trackpad from the Bluetooth menu bar icon. If this fixes it, the cause is the Bluetooth session.
3. If neither works and only opening `System Settings > Trackpad` fixes it, that panel's live-preview re-subscription is a separate path.

## Commands used for diagnosis

Commands used to check the macOS environment and the Bluetooth trackpad's state.

```bash
# Check trackpad battery and transport mode
ioreg -c AppleDeviceManagementHIDEventService -r -l | grep -iE "Product|BatteryPercent|Transport"

# Bluetooth connection details (HID ACL vs BLE)
system_profiler SPBluetoothDataType | grep -iB3 -A15 "Magic Trackpad"

# Live log capture — start this before opening System Settings when the symptom appears
log stream --style compact --predicate 'process IN {"Dock","WindowServer","bluetoothd"} OR eventMessage CONTAINS[c] "multitouch" OR eventMessage CONTAINS[c] "TPTransportSwitch" OR eventMessage CONTAINS[c] "MissionControl"'
```

## Known fixes

| Fix | Points to | Notes |
|---|---|---|
| `killall Dock` | `Dock` recognizer | Applies immediately, no logout needed; window layout is preserved |
| Disconnect/reconnect Bluetooth | Trackpad session | Available directly from the Bluetooth menu bar icon |
| Log out and back in | `Dock` recognizer (stronger form) | Use when `killall Dock` doesn't fix it |
| Remove the trackpad from Bluetooth and re-pair | Trackpad session (longer-term) | Many users report fewer recurrences afterward |
| Turn off Universal Control | Separate cause | Only suspect this if you link multiple Macs with Universal Control. Ruled out here since Universal Control isn't in use |

## Reported online

Apple has not officially acknowledged this. It has been reported continuously from macOS Monterey through Tahoe (26.1, as of 2026-09).

- [Mission Control sometimes stops working](https://developer.apple.com/forums/thread/685573): developer.apple.com
- [Mission Control 3 Finger Swipe Gesture Stops Working](https://discussions.apple.com/thread/254330242): discussions.apple.com
- [Trackpad gestures intermittently not working in macOS Tahoe](https://discussions.apple.com/thread/256147845): discussions.apple.com
- [Swipe and Mission Control stop working](https://discussions.apple.com/thread/254326977): discussions.apple.com
- [Trackpad gestures stop working randomly](https://discussions.apple.com/thread/253320997): discussions.apple.com
- [Magic Trackpad Gestures Not Working](https://discussions.apple.com/thread/255904539): discussions.apple.com
- [Magic Trackpad Gestures not working](https://forums.macrumors.com/threads/magic-trackpad-gestures-not-working.2442319/): forums.macrumors.com
- [Universal Control Not Working? Here's How to Fix It](https://www.macrumors.com/guide/universal-control-troubleshooting/): macrumors.com

## Related

- [MacOS 에서 ESC to English 설정하기 (Korean)](/ko/dev/MacOS/Setting-up-ESC-to-English-in-MacOS): dev/MacOS/Setting-up-ESC-to-English-in-MacOS
