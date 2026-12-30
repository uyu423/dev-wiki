---
title: "Ubuntu의 NVIDIA driver/library mismatch 해결"
description: "드라이버 자동 업데이트 뒤 로드된 버전과 설치된 버전이 어긋나면 생긴다. 대부분 커널 모듈을 다시 올리면 해결된다."
createdAt: 2026-01-27T08:07:48.474Z
updatedAt: 2026-01-27T08:07:48.474Z
tags: []
---

우분투 환경에서 nvidia 드라이버 자동 업데이트 이후 아래와 같이 driver/library mismatch 발생하는 경우가 종종 있음

```bash
$ sudo nvidia-smi

Failed to initialize NVML: Driver/library version mismatch
NVML library version: 580.126
```

원인은 현재 로드된 드라이버와 실제로 설치된 드라이버의 버전이 불일치일 가능성이 높은데, 대부분 mod 를 다시 올려주면 해결됨

```bash
sudo rmmod nvidia_drm
sudo rmmod nvidia_modeset
sudo rmmod nvidia_uvm
sudo rmmod nvidia
```

```bash
sudo modprobe nvidia
sudo modprobe nvidia_uvm
sudo modprobe nvidia_modeset
sudo modprobe nvidia_drm
```

정확히 어떤 mod 가 문제가 되는지 까지는 알아보지 않음\
이 조치로도 안되는 케이스는 딥하게 확인 필요..
