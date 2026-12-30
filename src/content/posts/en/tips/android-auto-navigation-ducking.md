---
title: "Android Auto navigation prompts duck music because of the phone's framework auto-ducking (Audi A5 + Naver Map + Apple Music)"
description: "When Android Auto plays a navigation prompt, music drops to 20%. The cause is not the car (MMI) but the phone's Android framework auto-ducking. Evidence from dumpsys audio and a Samsung Sound Assistant fix."
createdAt: 2026-07-13T14:40:38.031Z
updatedAt: 2026-07-14T10:35:03.533Z
tags: []
---

> [!NOTE]
> With Android Auto, every navigation prompt drops the music volume down to about 20%. It happens even after turning off "lower media volume during guidance" in both the car (MMI) and the navigation app. This ducking is caused by the **phone's Android framework**, not the car. On a Samsung Galaxy, a single toggle in Good Lock's Sound Assistant turns it off. **A real drive on 2026-07-14 confirmed, via `dumpsys audio`, that the ducking disappeared for this combination.**

This document helps anyone with the same symptom (1) confirm the cause and (2) fix it on a Samsung phone. As of 2026-07, this was verified directly with `adb shell dumpsys audio` on a Samsung Galaxy S25 Ultra (Android 16 / One UI 8.5) + Audi A5 (2026, B10) + Android Auto (USB).

## Symptom

- Setup: Android Auto (USB) + navigation app (Naver Map) + music app (Apple Music)
- Symptom: music drops the instant a navigation prompt starts, then returns to full volume when the prompt ends
- Settings already tried with no effect: MMI "lower media volume during guidance" OFF, navigation app "auto-adjust media volume" OFF

## Cause: the phone's Android framework ducks music to 20%

Since Android 8.0 (Oreo), when an app requests audio focus with `AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK`, **the framework itself lowers other apps' volume.** The attenuation is a fixed -14 dB (about 0.2 on a linear scale, i.e. 20%). The app does not adjust the volume — the OS steps in.

The navigation app requests this `MAY_DUCK` focus every time it plays a prompt, because Google's Android Auto navigation-app guide requires `USAGE_ASSISTANCE_NAVIGATION_GUIDANCE` + `MAY_DUCK` for guidance playback. So the navigation app follows the spec, and the price is forced framework auto-ducking.

The `adb shell dumpsys audio` event log records this exactly.

The navigation app requests focus on every prompt (`req=3` = `GAIN_TRANSIENT_MAY_DUCK`):

```
07-13 22:28:57:337 requestAudioFocus() from uid/pid 10399/10098
  AA=USAGE_ASSISTANCE_NAVIGATION_GUIDANCE/CONTENT_TYPE_SPEECH
  callingPack=com.nhn.android.nmap req=3 flags=0x0
```

The framework ducks the music player from volume 1.0 → 0.2, then restores it when the prompt ends:

```
07-13 22:28:57:338 ducking player piid:20199 (com.apple.android.music)
  usage=USAGE_MEDIA ... VolumeShaper.Configuration{ mDurationMs=500.0, mVolumes[]=[1.0, 0.2] }
07-13 22:29:04:133 unducking piid:20199
```

The `ducking`/`unducking` events line up 1:1 with the start and end of each navigation prompt.

## Why the phone, not the MMI (car)

Android Auto renders audio on the phone and streams it to the car over USB. Media and guidance go on separate channels, and the car mixes them. In the log above, the music is already reduced to 20% inside the phone, so **the car receives audio that is already quieter.** That is why touching MMI settings does nothing.

`adb dumpsys audio` shows the music player and the navigation-voice player rendering to different virtual outputs (deviceIds), and the Android Auto session (gearhead) activity window. Ducking is applied at the mixer (AudioTrack) level, so the media PCM leaving for the car is already attenuated.

Note that some cars add their own attenuation (double-ducking) when the guidance channel is active. But in this case, the phone-side ducking alone explains the entire symptom.

## Behavior can differ by music app

Apple Music does not handle ducking itself (it does not declare `willPauseWhenDucked`), so the framework auto-ducks it. By contrast, apps like Spotify detect focus loss and adjust their own volume, so framework auto-ducking does not apply and the behavior can differ. To isolate the cause, swap the music app and compare.

## Fix: Samsung Galaxy — Sound Assistant "Keep media volume during navigation"

Samsung phones on One UI 7 or later have a framework flag (`mIgnoreDuckingByNavigation`) that ignores this ducking. It defaults to OFF. It can only be enabled through the Sound Assistant module toggle in Good Lock — `adb settings put` cannot change it (it is not a settings-DB key but an AudioService-internal setting).

How it works: if the app that took focus has usage `USAGE_ASSISTANCE_NAVIGATION_GUIDANCE`, local media ducking is skipped. That matches this case exactly (navigation usage = navigation guidance, music ducked locally).

Steps:

1. Install **Good Lock** from Galaxy Store → install the **Sound Assistant** module (requires One UI 7+ / Sound Assistant v7.1.00.7 or later)
2. In Sound Assistant, turn ON **"Keep media volume during navigation"**
3. Leave the navigation app's "auto-adjust media volume" OFF
4. (Optional) Confirm via adb:
   ```bash
   adb shell dumpsys audio | grep -i ignoreducking
   # mIgnoreDuckingByNavigation=true means it is applied
   ```

Verify the effect (after a drive):

```bash
adb shell dumpsys audio > dumpsys_audio_after.txt
grep -E 'ducking player|unducking' dumpsys_audio_after.txt
```

If no `ducking player ... com.apple.android.music` event appears around the prompt, the phone-side ducking is resolved.

> [!TIP]
> **Measured verification (real drive, 2026-07-14):** After driving with the flag ON and dumping, the navigation app still requested `req=3` (MAY_DUCK) focus (15 times during the drive) and Apple Music was playing at the same time, yet there were **zero** `ducking player` / `unducking` / `VolumeShaper` events. Flipping only the flag ON for the same combination made the phone-side ducking disappear entirely, and the music no longer dropped during prompts.

> [!WARNING]
> The `dumpsys audio` event ring buffer is not retained for long. Dump **right after the drive** so the ducking events from the prompt window are still present.

Caveat: community reports include cases where this toggle did not work in an Android Auto session (it depends on car and app combination). Still, when `dumpsys` confirms the ducking happens in the phone framework — as in this analysis — the toggle is likely to help, and the measured verification above is one such case. For a different combination, verify it yourself with the steps above after applying.

## What about iPhone / other manufacturers?

`mIgnoreDuckingByNavigation` is a Samsung One UI-specific feature. Stock Android, other manufacturers, and iPhone (CarPlay) do not have this toggle. Android Auto (gearhead) itself has no setting to disable ducking, and as of 2026-07 there is no official Google fix. In those cases, switching to a music app that handles its own ducking (such as Spotify) is the realistic workaround.

## Same symptom, other cars and apps

This is not an Audi-specific problem. It is reported across many brands (Ford, Mercedes-Benz, Chevrolet, etc.) and many navigation apps (Naver Map, TMAP, etc.). Many user tests report "phone-only / Bluetooth playback is fine, ducking happens only over Android Auto," which matches the analysis above (the phone framework is the cause). It stems from the shared Android Auto projection architecture.

For another case of using `adb` to narrow down a different Android Auto problem, see [Wireless Android Auto repeated disconnect diagnosis](/en/tips/android-auto-wireless-disconnect-diagnosis).

## Sources

- [Android audio focus](https://developer.android.com/media/optimize/audio-focus): developer.android.com
- [Android 8.0 behavior changes (auto-ducking)](https://developer.android.com/about/versions/oreo/android-8.0-changes): developer.android.com
- [Android Auto navigation-app audio focus guide](https://developer.android.com/training/cars/apps/navigation): developer.android.com
- [Sound Assistant usage](https://triki.net/apps/11272): triki.net
- [Sound Assistant One UI 7 overhaul](https://www.sammyfans.com/2025/01/22/good-locks-sound-assistant-gets-one-ui-7-overhaul-with-new-features/): sammyfans.com
- [Android Auto ducking user report (Clien)](https://www.clien.net/service/board/cm_car/19002785): clien.net
- [Android Auto ducking user test (Clien)](https://www.clien.net/service/board/cm_car/17859714): clien.net
- [Android Auto media volume community thread](https://support.google.com/androidauto/thread/201463785/): support.google.com

## Related documents

- [Wireless Android Auto repeated disconnect — cause and measured fixes](/en/tips/android-auto-wireless-disconnect-diagnosis): tips/android-auto-wireless-disconnect-diagnosis\
Another measured case of narrowing down an Android Auto problem with adb.
