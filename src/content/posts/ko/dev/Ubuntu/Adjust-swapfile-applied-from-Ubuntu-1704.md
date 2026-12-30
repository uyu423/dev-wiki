---
title: "Ubuntu 17.04부터 쓰는 swapfile 크기 조절하기"
description: "스왑이 파티션 대신 /swapfile이라 gparted로는 못 바꾼다. 해제하고 다시 만들어 마운트하는 방법과 우선순위 조절을 적었다."
createdAt: 2022-11-24T04:41:13.830Z
updatedAt: 2026-02-17T10:09:42.249Z
tags: ["ubuntu","swapfile"]
---

- 우분투 17.04 부터는 스왑 메모리를 스왑 파티션을 사용하지 않고 스왑 파일로 사용함.
- 이전 처럼 `gparted`와 같은 파티션 도구로 스왑을 조절 할 수 가 없다.
- 스왑 파일의 기본 위치는 `/swapfile`

## 스왑 파일 마운트 해제
```bash
sudo swapoff /swapfile
```

## 스왑 파일 생성
```bash
sudo fallocate -l 16g /swapfile # 16g에 원하는 스왑 파일 크기 설정
sudo chmod 600 /swapfile
sudo mkswap /swapfile
```

## 스왑 파일 마운트
```bash
sudo swapon /swapfile
```

## 재부팅 후에도 유지

```bash
# fstab 에 swapfile 마운트 등록
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 우선순위 조절

- AWS EBS 와 같은 스토리지는 네트워크 기반 스토리지라 성능 이슈 혹은 iops 제한 문제가 생길 수 있음
- 아래 옵션을 적용해 둘 경우 swapfile 사용 우선순위가 낮아져 이슈를 예방할 수 있음

```bash
sudo sysctl vm.swappiness=10
echo 'vm.swappiness=10' | sudo tee -a /etc/sysctl.conf
```
