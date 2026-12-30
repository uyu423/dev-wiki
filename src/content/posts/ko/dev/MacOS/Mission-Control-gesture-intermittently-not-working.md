---
title: "Mission Control 3손가락 스와이프 제스처가 간헐적으로 안 되는 원인과 진단 순서"
description: "Bluetooth Magic Trackpad에서 3손가락 Mission Control 제스처가 간헐적으로 먹통되는 원인 후보와 진단 순서. macOS 26.1(Tahoe) 기준."
createdAt: 2026-09-18T07:16:32.658Z
updatedAt: 2026-09-18T07:16:33.923Z
tags: ["trackpad","mission-control","bluetooth","troubleshooting","macos"]
---

> [!NOTE]
> Bluetooth로 연결한 Magic Trackpad에서 3손가락 Mission Control 스와이프가 간헐적으로 반응하지 않는 문제의 원인 후보와, 어느 쪽이 원인인지 구분하는 진단 순서. macOS 26.1(Tahoe, 2026-09 기준)에서 확인했다.

## 증상

Bluetooth로 연결한 Magic Trackpad에서 3손가락으로 위로 스와이프해 Mission Control을 여는 제스처가 간헐적으로 반응하지 않는다. 클릭·스크롤·두 손가락 제스처는 그동안에도 정상 동작한다. `시스템 설정 > 트랙패드`를 열면 그 순간 제스처가 다시 정상으로 돌아온다.

서로 다른 Mac 두 대에서 동일하게 재현됐다. 두 Mac 모두 Bluetooth Magic Trackpad를 쓰고, Universal Control은 쓰지 않는다. 특정 기기 하나의 문제가 아니라 macOS와 Magic Trackpad(Bluetooth) 조합에서 나오는 문제로 보인다.

## 원인

Apple의 공식 원인 설명은 없다. macOS Monterey부터 Tahoe(26.1, 2026-09 기준)까지 이어지는 미해결 버그이고, 커뮤니티 보고를 종합하면 두 가지 원인이 겹쳐서 나타나는 것으로 보인다.

- 제스처를 처리하는 `Dock` 프로세스가 간헐적으로 제스처 인식 상태를 잃어버린다. 내장 트랙패드 사용자도 보고하는 증상이라, 트랙패드 종류와 무관한 원인이다.
- Bluetooth Magic Trackpad가 배터리 절약을 위해 전송 방식을 전환(`TPTransportSwitch`)하는 순간, `Dock`이 새 멀티터치 세션을 재구독하지 못한다. 무선 Magic Trackpad 사용자 쪽 보고가 특히 많다.

`시스템 설정 > 트랙패드`를 열면 고쳐지는 이유는, 그 패널이 라이브 미리보기를 그리기 위해 멀티터치 세션을 강제로 다시 맺기 때문으로 보인다.

이 Mac에서는 [ESC to English 설정](/ko/dev/MacOS/Setting-up-ESC-to-English-in-MacOS)에 쓰는 Karabiner-Elements도 root 권한으로 HID 장치에 접근하고 있어 처음엔 의심했다. 하지만 `~/.config/karabiner/karabiner.json`을 확인한 결과 키보드 2대만 등록돼 있고 트랙패드·포인팅 디바이스 규칙은 없어서 배제했다.

## 진단: 어느 쪽이 원인인지 구분하기

증상이 나타나면 `시스템 설정`을 열기 전에 아래 순서로 시도한다. 몇 번째 단계에서 고쳐지는지가 원인을 가른다.

1. 터미널에서 `killall Dock`을 실행한다. Dock은 자동으로 재시작되고 창 배치는 유지된다. 여기서 고쳐지면 `Dock` 인식기 문제다.
2. 안 고쳐지면 메뉴바 Bluetooth 아이콘에서 Magic Trackpad를 연결 해제한 뒤 다시 연결한다. 여기서 고쳐지면 Bluetooth 세션 문제다.
3. 그래도 안 고쳐지고 `시스템 설정 > 트랙패드`를 열어야만 고쳐지면, 그 패널의 라이브 미리보기가 세션을 재구독시키는 별도 경로다.

## 진단에 쓴 명령어

macOS 환경과 Bluetooth 트랙패드 상태를 확인할 때 쓴 명령이다.

```bash
# 트랙패드 배터리·전송 방식 확인
ioreg -c AppleDeviceManagementHIDEventService -r -l | grep -iE "Product|BatteryPercent|Transport"

# Bluetooth 연결 상세 (HID ACL vs BLE)
system_profiler SPBluetoothDataType | grep -iB3 -A15 "Magic Trackpad"

# 증상 재현 시, 시스템 설정을 열기 전에 먼저 실행해 두는 실시간 로그 캡처
log stream --style compact --predicate 'process IN {"Dock","WindowServer","bluetoothd"} OR eventMessage CONTAINS[c] "multitouch" OR eventMessage CONTAINS[c] "TPTransportSwitch" OR eventMessage CONTAINS[c] "MissionControl"'
```

## 알려진 해결책

| 방법 | 가리키는 원인 | 비고 |
|---|---|---|
| `killall Dock` | `Dock` 인식기 | 재로그인 없이 즉시 적용, 창 배치 유지 |
| Bluetooth 연결 해제 후 재연결 | 트랙패드 세션 | 메뉴바 Bluetooth 아이콘에서 바로 가능 |
| 로그아웃 후 재로그인 | `Dock` 인식기(강한 버전) | `killall Dock`으로 안 고쳐질 때 |
| Bluetooth 기기 목록에서 트랙패드 완전 삭제 후 재페어링 | 트랙패드 세션(장기) | 재발 빈도가 줄었다는 보고가 많음 |
| Universal Control 끄기 | 별개 원인 | 여러 Mac을 Universal Control로 묶어 쓰는 경우에만 의심. 이 케이스는 Universal Control 미사용으로 배제함 |

## 온라인 사례

Apple 공식 인지는 없다. macOS Monterey 때부터 Tahoe(26.1, 2026-09 기준)까지 계속 보고되는 문제다.

- [Mission Control sometimes stops working](https://developer.apple.com/forums/thread/685573): developer.apple.com
- [Mission Control 3 Finger Swipe Gesture Stops Working](https://discussions.apple.com/thread/254330242): discussions.apple.com
- [Trackpad gestures intermittently not working in macOS Tahoe](https://discussions.apple.com/thread/256147845): discussions.apple.com
- [Swipe and Mission Control stop working](https://discussions.apple.com/thread/254326977): discussions.apple.com
- [Trackpad gestures stop working randomly](https://discussions.apple.com/thread/253320997): discussions.apple.com
- [Magic Trackpad Gestures Not Working](https://discussions.apple.com/thread/255904539): discussions.apple.com
- [Magic Trackpad Gestures not working](https://forums.macrumors.com/threads/magic-trackpad-gestures-not-working.2442319/): forums.macrumors.com
- [Universal Control Not Working? Here's How to Fix It](https://www.macrumors.com/guide/universal-control-troubleshooting/): macrumors.com

## 관련 문서

- [MacOS 에서 ESC to English 설정하기](/ko/dev/MacOS/Setting-up-ESC-to-English-in-MacOS): dev/MacOS/Setting-up-ESC-to-English-in-MacOS
