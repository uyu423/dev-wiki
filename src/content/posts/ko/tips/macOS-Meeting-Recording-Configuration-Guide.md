---
title: "macOS 회의 녹음: BlackHole과 LadioCast 구성"
description: "Zoom에서 상대 음성과 내 마이크를 QuickTime으로 함께 녹음하면서 귀로도 듣기 위한 macOS 오디오 라우팅 설정 방법이다."
createdAt: 2026-04-22T04:42:42.014Z
updatedAt: 2026-04-22T04:42:43.303Z
tags: ["ladiocast","macos","zoom","recording","blackhole"]
---

> **목적**: 화상 회의(Zoom 등)의 **상대방 음성 + 내 마이크 음성**을 동시에 QuickTime Player로 녹음하면서, 상대방 음성은 **내 귀로도 정상적으로 듣기** 위한 macOS 오디오 라우팅 구성 방법을 정리한다.

---

## 1. 핵심 개념

### 1.1 macOS 오디오 라우팅의 기본 원리

macOS는 기본적으로 **앱 하나당 입력 하나 / 출력 하나**만 선택할 수 있다. 따라서 "회의 앱의 출력을 동시에 헤드폰으로도 듣고 녹음 앱으로도 보내기"와 같은 라우팅은 **가상 오디오 장치(virtual audio device)**와 **특수 장치 조합**을 통해 구현한다.

### 1.2 Multi-Output Device vs Aggregate Device (혼동 주의)

| 구분 | Multi-Output Device (다중 출력 기기) | Aggregate Device (통합 기기) |
|---|---|---|
| **용도** | **출력** 전용 | **입/출력** 모두 가능 |
| **동작** | 동일 신호를 여러 장치에 **동시 복제** | 여러 장치의 채널을 **하나로 묶어 나열** |
| **믹싱 여부** | ❌ 없음 (단순 복제) | ❌ 없음 (채널 나열만) |
| **이 문서에서 사용** | ✅ 사용 | ❌ **사용하지 않음** |

**중요**: Aggregate Device를 **마이크 + 시스템 사운드를 합치는 용도로 쓸 수 없다**. 채널을 그냥 앞뒤로 나열할 뿐이며, 실제 믹싱은 LadioCast 같은 전용 믹서가 담당한다.

### 1.3 BlackHole의 역할

**BlackHole**은 "가상 오디오 케이블"이다. 한 앱이 이 장치로 "출력"하면, 다른 앱이 같은 장치에서 "입력"으로 그 소리를 가져갈 수 있다.

- **BlackHole 2ch**: Zoom 출력을 캡처하는 용도
- **BlackHole 16ch**: LadioCast의 믹스 결과를 QuickTime으로 전달하는 용도
- 두 개를 **용도 분리**해야 피드백 루프와 혼선을 방지할 수 있다.

### 1.4 LadioCast의 역할

**LadioCast** (App Store 무료)는 **소프트웨어 믹서**다. 여러 입력을 하나의 출력으로 실제로 섞어준다. 이 문서에서는:
- 입력 1 = 상대방 음성 (BlackHole 2ch에서 캡처)
- 입력 2 = 내 마이크
- 출력 = 두 신호를 믹스해서 BlackHole 16ch로 전송

---

## 2. 필요 구성 요소

### 2.1 하드웨어

| 항목 | 설명 |
|---|---|
| 출력 장치 | 외장 DAC, USB 헤드폰, 블루투스 스피커, 내장 스피커 등 **내 귀로 소리가 나오는 장치** |
| 마이크 | USB 마이크, 내장 마이크, 웹캠 내장 마이크 등 |

> 이 문서에서는 출력 장치를 `[출력 장치]`로 표기한다. (예: 외장 DAC, AirPods, 내장 스피커 등)

### 2.2 소프트웨어

| 소프트웨어 | 용도 | 설치 방법 |
|---|---|---|
| BlackHole 2ch | Zoom 출력 캡처용 가상 장치 | `brew install blackhole-2ch` |
| BlackHole 16ch | LadioCast → QuickTime 전달용 가상 장치 | `brew install blackhole-16ch` |
| LadioCast | 소프트웨어 믹서 | Mac App Store (무료) |
| Zoom (또는 유사 앱) | 회의 앱 | 공식 사이트 |
| QuickTime Player | 녹음 앱 | macOS 기본 탑재 |
| Audio MIDI 설정 | 장치 조합 관리 | macOS 기본 탑재 (`/응용 프로그램/유틸리티`) |

> - BlackHole 설치 후 **재부팅 또는 로그아웃/로그인**해야 장치가 인식된다.
> - BlackHole https://existential.audio/blackhole/ 에서도 이메일 입력 후 설치 가능

---

## 3. 전체 신호 흐름

```text
 [상대방 음성]                          [내 음성]
      │                                    │
      ▼                                    ▼
   ┌─────┐                           ┌──────────┐
   │Zoom │ 출력                       │Microphone│
   └──┬──┘                           └─────┬────┘
      │                                    │
      ▼                                    │
 ┌────────────────────────────┐            │
 │ Multi-Output Device        │            │
 │ = [출력 장치] + BlackHole2ch │            │
 └───┬───────────────────┬────┘            │
     │                   │                 │
     ▼                   ▼                 │
 ┌────────┐         ┌──────────┐           │
 │[출력장치]│         │BlackHole │           │
 │ (내 귀) │         │   2ch    │           │
 └────────┘         └─────┬────┘           │
                          │                │
                          ▼                ▼
                   ┌────────────────────────┐
                   │      LadioCast         │
                   │  In1: BlackHole 2ch    │
                   │  In2: Microphone       │
                   │  Main → BlackHole 16ch │
                   └──────────┬─────────────┘
                              │
                              ▼
                       ┌──────────────┐
                       │BlackHole 16ch│
                       └──────┬───────┘
                              │
                              ▼
                       ┌──────────────┐
                       │  QuickTime   │  ← 녹음 (믹스된 파일)
                       │   Player     │
                       └──────────────┘

 ※ Microphone은 LadioCast뿐 아니라 Zoom의 입력(마이크)으로도 직접 사용
```

### 핵심 원칙
- **BlackHole 2ch** = Zoom → 캡처 전용
- **BlackHole 16ch** = LadioCast → QuickTime 전용
- 두 채널을 혼용하면 피드백 루프 발생 가능

---

## 4. 단계별 설정

### 4.1 Audio MIDI 설정

#### Multi-Output Device 생성

1. `/응용 프로그램/유틸리티/Audio MIDI 설정`을 연다.
2. 좌측 하단 `+` → **다중 출력 기기 만들기** 선택.
3. 다음과 같이 구성한다.

| 항목 | 값 |
|---|---|
| 이름 | `Zoom Out (DAC + BH2)` 등 식별 가능한 이름 |
| 기본 기기 (Master Clock) | **[출력 장치]** |
| 사용 (포함 장치) | ✅ [출력 장치], ✅ BlackHole 2ch |
| 드리프트 보정 | ✅ **BlackHole 2ch에 체크** |
| 샘플률 | **48,000 Hz** |

#### 샘플레이트 통일

**모든 관련 장치의 샘플레이트를 48 kHz로 통일한다.** 좌측 장치 목록에서 각각 선택 후 상단 "포맷" 항목을 48,000 Hz로 변경:

- [출력 장치]
- BlackHole 2ch
- BlackHole 16ch
- Microphone (사용 중인 마이크)

> - 회의 녹음 용도에서 192 kHz 등 고샘플레이트는 이점이 없고, 오히려 리샘플링 오류를 유발한다.
> - **만약 녹음 테스트 중 노이즈만 들리고, 제대로 녹음이 안될 경우 샘플레이트를 반드시 체크**

#### Aggregate Device 금지

이 구성에서는 **통합 기기(Aggregate Device)를 만들지 않는다.** 기존에 만들어둔 것이 있다면 삭제 권장.

---

### 4.2 LadioCast 설정

LadioCast 실행 후 Mixer 창에서 다음과 같이 설정한다.

#### 입력 (Input)

| 채널 | 장치 | 라우팅 | 게인 |
|---|---|---|---|
| Input 1 | **BlackHole 2ch** | **Main** 버튼 빨갛게 활성화 | 0 dB |
| Input 2 | **Microphone** (사용 중인 마이크) | **Main** 버튼 빨갛게 활성화 | 0 dB (미터 보며 조정) |
| Input 3 | N/A | — | — |
| Input 4 | N/A | — | — |

#### 출력 (Output)

| 버스 | 장치 |
|---|---|
| **Main Output** | **BlackHole 16ch** |
| Aux 1/2/3 | N/A |

#### 주의 사항

- **Main 버튼이 빨갛게** 켜진 상태여야 해당 입력이 Main Output으로 라우팅됨.
- **모니터링은 하지 않는다.** Multi-Output 덕분에 상대방 음성은 이미 [출력 장치]로 들리고 있고, 내 목소리 모니터링은 딜레이가 생겨 말하기 어려움.

---

### 4.3 Zoom 설정

`Zoom → 설정 → 오디오`

| 항목 | 값 |
|---|---|
| 발표자 (스피커) | **Zoom Out (DAC + BH2)** (방금 만든 Multi-Output) |
| 마이크 | **Microphone** (직접 선택, **통합 기기 사용 금지**) |
| 마이크 볼륨 자동 조정 | ❌ **끄기** (상대방에게 들리는 내 음량이 출렁거리지 않도록) |
| 원본 사운드 사용 | 필요 시 (음악/고음질 회의) |

> 다른 회의 앱(Google Meet, Teams 등)도 동일 원칙: **출력 = Multi-Output, 입력 = Microphone 직접**.

---

### 4.4 QuickTime Player 설정

1. QuickTime Player 실행.
2. `파일 → 새로운 오디오 녹음`.
3. 빨간 녹화 버튼 옆의 **∨ 화살표** 클릭.

| 항목 | 값 |
|---|---|
| 마이크 | **BlackHole 16ch** |
| 품질 | **최대 (Maximum)** |

> QuickTime은 자체 모니터링이 없으므로, 입력 레벨 미터로만 신호 여부를 확인할 수 있다.

---

## 5. 실행 순서

회의 시작 전, 다음 순서대로 실행한다. 순서를 지키지 않으면 장치 참조가 꼬일 수 있다.

1. **Audio MIDI 설정** 확인 (Multi-Output, 샘플레이트 일치)
2. **LadioCast 실행** → 미터로 신호 확인
3. **Zoom 실행** → 오디오 설정에서 스피커/마이크 지정
4. Zoom 회의 입장 → 상대방 음성이 [출력 장치]로 들리는지 확인
5. **QuickTime Player** → 새 오디오 녹음 → BlackHole 16ch 선택
6. 녹음 버튼 클릭

### 종료 시
- QuickTime 녹음 중지 → 저장
- Zoom 회의 종료
- LadioCast 종료 (회의 중에는 절대 종료하지 말 것)

---

## 6. 검증 체크리스트

회의/녹음 전 다음을 확인한다.

- [ ] Audio MIDI 설정에서 모든 장치가 **48 kHz**로 통일되어 있음
- [ ] Multi-Output에 [출력 장치] + BlackHole 2ch가 포함되어 있고, **BlackHole 2ch에 드리프트 보정 체크**
- [ ] Multi-Output의 **기본 기기 = [출력 장치]**
- [ ] LadioCast가 실행 중이며 Input 1, 2 모두 **Main** 버튼 활성화
- [ ] LadioCast Main Output = **BlackHole 16ch**
- [ ] Zoom 스피커 = Multi-Output (방금 만든 것)
- [ ] Zoom 마이크 = Microphone (직접 선택, **통합 기기 아님**)
- [ ] Zoom "마이크 볼륨 자동 조정" **꺼짐**
- [ ] QuickTime 입력 = **BlackHole 16ch**, 품질 = **최대**

### 녹음 전 1분 테스트
1. Zoom 오디오 테스트 (스피커 테스트 클릭) → [출력 장치]에서 소리 들리는지 확인
2. LadioCast Input 1 미터 → 스피커 테스트 중 움직여야 함
3. "아-" 소리 → LadioCast Input 2 미터 움직여야 함
4. QuickTime 10초 테스트 녹음 → 재생 시 테스트음 + 내 목소리 모두 들려야 함

---

## 7. 문제 해결 (Troubleshooting)

### 7.1 QuickTime 녹음 파일에 아무 소리도 없음

| 원인 | 해결 |
|---|---|
| QuickTime 입력이 BlackHole **2ch**로 잘못 지정됨 | BlackHole **16ch**로 변경 |
| LadioCast가 종료됨 | LadioCast 재실행 및 라우팅 확인 |
| LadioCast Input의 Main 버튼 비활성 | Main 버튼 클릭 (빨갛게) |

### 7.2 상대방 음성만 녹음되고 내 목소리가 없음

| 원인 | 해결 |
|---|---|
| LadioCast Input 2의 장치가 Microphone이 아님 | 마이크 장치 재선택 |
| LadioCast Input 2 Main 버튼 비활성 | Main 버튼 클릭 |
| 마이크 게인이 0 또는 음소거 | 페이더 올리기, 음소거 해제 |
| macOS 마이크 권한 누락 | 시스템 설정 → 개인정보 보호 → 마이크 → LadioCast 허용 |

### 7.3 내 목소리만 녹음되고 상대방 음성이 없음

| 원인 | 해결 |
|---|---|
| Zoom 스피커가 Multi-Output이 아닌 [출력 장치] 단독 | Multi-Output으로 변경 |
| Multi-Output에 BlackHole 2ch 체크 누락 | Audio MIDI 설정에서 체크 |
| LadioCast Input 1이 BlackHole 2ch가 아님 | 재설정 |

### 7.4 내 귀로 상대방 음성이 안 들림

| 원인 | 해결 |
|---|---|
| Zoom 스피커가 BlackHole 2ch 단독으로 지정됨 | 반드시 **Multi-Output** 선택 |
| Multi-Output의 기본 기기가 BlackHole | **[출력 장치]로 변경** |

### 7.5 소리가 튀거나 피치가 변조됨

| 원인 | 해결 |
|---|---|
| 장치별 샘플레이트 불일치 | Audio MIDI 설정에서 모두 48 kHz로 통일 |
| 드리프트 보정 누락 | Multi-Output의 BlackHole 2ch에 체크 |

### 7.6 녹음 레벨이 너무 작거나 큼

- LadioCast Input 1/2 페이더로 개별 게인 조정
- Zoom "마이크 볼륨 자동 조정" 반드시 끄기
- 각 Input 미터가 **녹색~노란색 중간** 정도로 유지되도록 조정 (빨강이면 과대입력)

### 7.7 피드백(하울링) 발생

- Zoom 출력을 BlackHole 2ch로 보낸 뒤, LadioCast의 Main Output을 **다시 BlackHole 2ch로 보내는** 실수. Main Output은 반드시 **BlackHole 16ch**.
- LadioCast에서 모니터링(스피커 출력)이 [출력 장치]로 돌아가는 경우. 모니터링 비활성화.

---

## 8. 변형 시나리오

### 8.1 다른 회의 앱 (Google Meet, Teams, Discord 등)

동일 원칙 적용:
- **출력(스피커) = Multi-Output Device**
- **입력(마이크) = Microphone 직접**

브라우저 기반 앱(Google Meet 등)의 경우, 앱별 오디오 라우팅이 제한될 수 있으므로 **macOS 시스템 출력 자체**를 Multi-Output으로 변경하면 확실하다.

### 8.2 상대방 음성만 녹음하기 (내 목소리 제외)

LadioCast 불필요. 더 간단한 구성:

- Zoom 스피커: Multi-Output (같음)
- Zoom 마이크: Microphone (같음)
- **QuickTime 입력: BlackHole 2ch** (16ch가 아님)

### 8.3 시스템 전체 사운드 녹음 (회의뿐 아니라 유튜브, 음악 등)

- **시스템 출력 전체**를 Multi-Output으로 변경 (시스템 설정 → 사운드)
- LadioCast Input 1 = BlackHole 2ch (시스템 모든 소리 캡처)
- 나머지 동일

### 8.4 Loopback (Rogue Amoeba, 유료)로 대체

LadioCast 대신 Loopback을 쓰면:
- 가상 장치 하나에 Microphone + BlackHole 2ch를 **소스로 추가**
- 내부 믹싱되어 단일 입력으로 노출
- QuickTime 입력 = 그 Loopback 가상 장치

설정은 더 쉽고 안정적이지만 유료($119).

---

## 9. 자주 하는 오해

### ❌ "Aggregate Device로 마이크와 시스템 사운드를 합치면 된다"

Aggregate Device는 **채널을 나열**만 한다. 실제 믹스는 되지 않으며, 회의 앱은 앞 1-2 채널만 사용하므로 뒤로 밀린 마이크 신호는 전송되지 않는다.

### ❌ "[출력 장치]의 출력을 BlackHole로 보내야 한다"

불필요하다. Multi-Output이 **Zoom의 출력**을 [출력 장치]와 BlackHole에 동시 복제하므로, 물리 장치를 다시 BlackHole로 라우팅할 필요가 없다.

### ❌ "샘플레이트는 높을수록 좋다"

회의 녹음에서 48 kHz로 충분하다. 192 kHz는 장치 간 호환성 문제만 일으킨다.

### ❌ "QuickTime 입력을 BlackHole 2ch로 하면 된다"

BlackHole 2ch는 **Zoom 출력만** 들어 있다. 내 마이크는 LadioCast를 거쳐 BlackHole 16ch로 들어가므로, QuickTime 입력은 **반드시 16ch**.

### ❌ "LadioCast 대신 Multi-Output을 하나 더 만들어 마이크를 섞는다"

Multi-Output은 **출력 전용**이다. 마이크(입력 신호)를 Multi-Output으로 섞을 수 없다. 반드시 소프트웨어 믹서(LadioCast, Loopback 등)가 필요하다.

---

## 10. 용어 사전

| 용어 | 설명 |
|---|---|
| **Multi-Output Device (다중 출력 기기)** | macOS 기본 기능. 동일 출력 신호를 여러 장치에 **동시 복제**. 출력 전용. |
| **Aggregate Device (통합 기기)** | macOS 기본 기능. 여러 장치의 채널을 **하나로 나열**. 입/출력 가능하나 믹스는 안 됨. |
| **BlackHole** | 오픈소스 가상 오디오 케이블. 한 앱의 출력을 다른 앱의 입력으로 전달. 2/16/64ch 버전 존재. |
| **LadioCast** | 무료 소프트웨어 믹서. 여러 입력을 하나의 출력으로 실제 믹싱. |
| **Loopback** | Rogue Amoeba의 유료 라우팅/믹싱 앱. LadioCast 상위 호환. |
| **드리프트 보정 (Drift Correction)** | Multi-Output에서 기준 클럭과 다른 장치 간 미세한 시차를 보정하는 기능. |
| **기본 기기 (Master Clock)** | Multi-Output에서 클럭 기준이 되는 장치. 보통 물리 출력 장치. |
| **샘플레이트 (Sample Rate)** | 1초당 오디오 샘플 수. 회의 녹음은 48 kHz 권장. |

---

## 11. 참고 링크

- [BlackHole GitHub](https://github.com/ExistentialAudio/BlackHole)
- [LadioCast — Mac App Store](https://apps.apple.com/app/ladiocast/id411213048)
- [Loopback — Rogue Amoeba](https://rogueamoeba.com/loopback/)

---

## 문서 버전

| 버전 | 날짜 | 변경 사항 |
|---|---|---|
| 1.0 | 2026-04-22 | 최초 작성. ZEN DAC 3 구성 기반 일반화. |
