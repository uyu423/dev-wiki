---
title: "Mission Control の3本指スワイプが間欠的に効かなくなる原因と切り分け方法"
description: "Bluetooth接続のMagic TrackpadでMission Controlの3本指ジェスチャーが間欠的に反応しなくなる問題の原因候補と切り分け手順。macOS 26.1(Tahoe)、2026年9月時点で確認。"
createdAt: 2026-09-18T09:28:53.560Z
updatedAt: 2026-09-18T09:28:54.742Z
tags: ["bluetooth","macos","troubleshooting","trackpad","mission-control"]
---

> [!NOTE]
> Bluetooth接続のMagic Trackpadで、Mission Controlを開く3本指スワイプが間欠的に反応しなくなる。原因候補と、どちらが原因かを切り分ける手順をまとめる。macOS 26.1(Tahoe、2026年9月時点)で確認。

## 症状

Bluetooth接続のMagic Trackpadで、3本指を上にスワイプしてMission Controlを開くジェスチャーが間欠的に反応しなくなる。その間もクリック・スクロール・2本指ジェスチャーは正常に動く。`システム設定 > トラックパッド` を開くと、その瞬間にジェスチャーが元に戻る。

異なる2台のMacで同じ現象が再現した。どちらもBluetooth接続のMagic Trackpadを使っていて、Universal Controlは使っていない。特定の1台の設定の問題ではなく、macOSとMagic Trackpad(Bluetooth)の組み合わせ自体の問題と考えられる。

## 原因

Appleからの公式な原因説明はない。macOS MontereyからTahoe(26.1、2026年9月時点)まで続く未解決のバグで、コミュニティの報告を見ると2つの原因が重なって起きているとみられる。

- ジェスチャーを処理する `Dock` プロセスが、間欠的にジェスチャー認識の状態を失う。内蔵トラックパッドのユーザーも同じ症状を報告しており、トラックパッドの種類とは無関係な原因といえる。
- Bluetooth接続のMagic Trackpadはバッテリー節約のため転送方式を切り替える(`TPTransportSwitch`)。その切り替えの瞬間に、`Dock` が新しいマルチタッチセッションを再購読できていない。無線のMagic Trackpadユーザーからの報告が特に多い。

`システム設定 > トラックパッド` を開くと直るのは、そのパネルがライブプレビューを描画するためにマルチタッチセッションを強制的に張り直すためと考えられる。

このMacでは、[ESC to Englishの設定](/ko/dev/MacOS/Setting-up-ESC-to-English-in-MacOS)にも使っているKarabiner-Elementsも、root権限でHIDデバイスにアクセスしているため最初は疑った。しかし `~/.config/karabiner/karabiner.json` を確認したところ、登録されているのはキーボード2台のみで、トラックパッドやポインティングデバイスに関するルールはなく、原因から除外した。

## 切り分け方法

症状が出たら、システム設定を開く**前**に次の順番で試す。どの段階で直るかで原因が分かる。

1. ターミナルで `killall Dock` を実行する。Dockは自動的に再起動し、ウィンドウ配置は保持される。これで直れば `Dock` の認識器側の問題。
2. 直らなければ、メニューバーのBluetoothアイコンからMagic Trackpadを切断し、再接続する。これで直ればBluetoothセッション側の問題。
3. どちらでも直らず、`システム設定 > トラックパッド` を開いたときだけ直る場合は、そのパネルのライブプレビューがセッションを再購読する別経路によるもの。

## 診断に使ったコマンド

macOSの環境とBluetoothトラックパッドの状態を確認するために使ったコマンド。

```bash
# トラックパッドのバッテリーと転送方式を確認
ioreg -c AppleDeviceManagementHIDEventService -r -l | grep -iE "Product|BatteryPercent|Transport"

# Bluetooth接続の詳細(HID ACLかBLEか)
system_profiler SPBluetoothDataType | grep -iB3 -A15 "Magic Trackpad"

# 症状が出たとき、システム設定を開く前に先に実行しておくリアルタイムログ取得
log stream --style compact --predicate 'process IN {"Dock","WindowServer","bluetoothd"} OR eventMessage CONTAINS[c] "multitouch" OR eventMessage CONTAINS[c] "TPTransportSwitch" OR eventMessage CONTAINS[c] "MissionControl"'
```

## 既知の対処法

| 対処法 | 指し示す原因 | 備考 |
|---|---|---|
| `killall Dock` | `Dock` の認識器 | ログアウト不要で即反映、ウィンドウ配置も保持される |
| Bluetoothを切断して再接続 | トラックパッドのセッション | メニューバーのBluetoothアイコンからすぐできる |
| ログアウトして再ログイン | `Dock` の認識器(より強力な版) | `killall Dock` で直らないときに使う |
| Bluetoothの機器リストからトラックパッドを完全に削除して再ペアリング | トラックパッドのセッション(長期対策) | 再発頻度が下がったという報告が多い |
| Universal Controlをオフにする | 別原因 | 複数のMacをUniversal Controlでつないでいる場合のみ疑う。今回はUniversal Control未使用のため除外 |

## オンラインでの報告例

Appleの公式な認知はない。macOS MontereyからTahoe(26.1、2026年9月時点)まで継続して報告されている。

- [Mission Control sometimes stops working](https://developer.apple.com/forums/thread/685573): developer.apple.com
- [Mission Control 3 Finger Swipe Gesture Stops Working](https://discussions.apple.com/thread/254330242): discussions.apple.com
- [Trackpad gestures intermittently not working in macOS Tahoe](https://discussions.apple.com/thread/256147845): discussions.apple.com
- [Swipe and Mission Control stop working](https://discussions.apple.com/thread/254326977): discussions.apple.com
- [Trackpad gestures stop working randomly](https://discussions.apple.com/thread/253320997): discussions.apple.com
- [Magic Trackpad Gestures Not Working](https://discussions.apple.com/thread/255904539): discussions.apple.com
- [Magic Trackpad Gestures not working](https://forums.macrumors.com/threads/magic-trackpad-gestures-not-working.2442319/): forums.macrumors.com
- [Universal Control Not Working? Here's How to Fix It](https://www.macrumors.com/guide/universal-control-troubleshooting/): macrumors.com

## 関連ドキュメント

- [MacOS 에서 ESC to English 설정하기(韓国語)](/ko/dev/MacOS/Setting-up-ESC-to-English-in-MacOS): dev/MacOS/Setting-up-ESC-to-English-in-MacOS
