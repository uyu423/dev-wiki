---
title: "Ubuntu에서 Realtek RTL8125 드라이버를 r8125로 바꾸기"
description: "24.04 기본 드라이버 r8169 대신 컨트롤러에 맞는 r8125를 apt나 수동으로 설치한다. 우분투의 Realtek LAN은 늘 고통이다."
createdAt: 2024-07-26T09:36:21.336Z
updatedAt: 2024-07-26T09:49:11.288Z
tags: ["ubuntu"]
---

> 우분투를 10년 넘게 쓰고 있지만 진짜 이놈의 Realtek LAN 드라이버 항상 고통이다.

- Ubuntu 24.04 LTS (Kernel 6.8 기준) 기본으로 설치되는 Realtek LAN Controller 드라이버는 `r8169` 다
- 드라이버 구분
  - `r8169`: 리눅스 커널에 기본적으로 포함됨
  - `r8125`, `r8126`, `r8168`, `r8101`:
    - Realtek 에서 제공하는 드라이버
    	- `r8125`: 2.5G Ethernet (2500mbps) 지원 Controller
      - `r8126`: 5G Ethernet (5000mbps) 지원 Controller
      - `r8168`: GBE Ethernet (1000mbps) 지원 Controller
      - `r8101`: FE Ethernet (100mbps) 지원 Controller
    
> [!WARNING]
> 인터넷 뒤져보면 `r8169` -> `r8168` 로 많이들 바꾸는데, 본인 컨트롤러에 맞는 드라이버를 사용해야한다. 예를 들어, 본인의 컨트롤러가 `Realtek RTL8125 2.5GbE Controller` 인데, `r8169` 로 변경하면 당연히 드라이버가 우분투로 올라오지 않는다.

## 드라이버 변경

- 먼저 본인이 사용중인 Realtek Controller 확인

```bash
sudo lshw -C network
```

```text
  *-network
       description: Ethernet interface
       product: RTL8125 2.5GbE Controller
       vendor: Realtek Semiconductor Co., Ltd.
       # ...
       configuration: autonegotiation=on broadcast=yes driver=r8169 driverversion=6.8.0-38-generic duplex=full firmware=rtl8125b-2_0.0.2 07/13/20 ip=192.168.0.100 latency=0 link=yes multicast=yes port=twisted pair speed=100Mbit/s
       # ...
```

- `product` 항목에서 Controller 종류를 알 수 있고, `configuration.driver` 항목에서 현재 사용 중인 드라이버를 확인 할 수 있다.
- 현재 컨트롤러가 `RTL8125 2.5GbE Controller` 이므로, 아래에서는 `r8125` 드라이버로 변경하는 것으로 진행

> - 아래에서는 Realtek 드라이버로 변경하는 2가지 방법을 설명한다. 
> - **반드시 `apt 사용`, `수동 설치` 둘 중에 하나의 방법만 사용하자.** 둘다 쓰면 나중에 둘 중 하나를 제거하기 매우 까다롭다.

### 방법 1. apt 사용 (권장)

```bash
sudo apt install r8125-dkms -y
```

```bash
echo "blacklist r8169" | sudo tee -a /etc/modprobe.d/blacklist.conf
```

- DKMS(Dynamic Kernel Module Support) 방식으로 제공하는 드라이버다.
- 수동 설치보다는 업데이트 주기가 느리지만, 한번 해두면 이후에 `apt upgrade` 를 통해 드라이버 버전을 자동으로 관리할 수 있다.

### 방법 2. 수동 설치

- [Realtek PCIe FE / GBE / 2.5G / 5G Ethernet Family Controller Software](https://www.realtek.com/Download/List?cate_id=584): realtek.com

1. 위 사이트에 방문해서 `Unix (Linux)` 항목의 본인에게 맞는 드라이버를 우분투를 다운 받는다.
2. 압축을 해제하고 (ex. `tar -xvf`) 디렉토리 내부의 `autorun.sh` 를 root 권한으로 실행한다.

```bash
sudo ./r8125-9.013.02/autorun.sh
```

### 후속 조치

- 설치 중에 `update-initramfs -u` 가 자동으로 진행된다.
- 이제 시스템에 `r8169` 드라이버와 방금 신규로 설치한 Realtek 드라이버가 공존한다.
- 시스템이 부팅될 때 `r8169` 드라이버가 올라오는 것을 방지하기 위해서 `modprobe` blacklist 에 `r8169` 를 등록해둔다.

```bash
echo "blacklist r8169" | sudo tee -a /etc/modprobe.d/blacklist.conf
```

- 만약 `modprobe` blacklist 에 `r8169` 를 등록했다면, `update-initramfs` 를 다시 실행해서 부팅시 블랙리스트 내용이 반영되게 한다.

```bash
sudo update-initramfs -u
```

- 이제 재부팅 후에 드라이버가 설치한 Realtek 제공 드라이버로 변경되었는지 확인

```bash
sudo lshw -C network
```

```text
  *-network
       description: Ethernet interface
       product: RTL8125 2.5GbE Controller
			 # ...
       # 아래 항목의 driver=r8125
       configuration: autonegotiation=on broadcast=yes driver=r8125 driverversion=9.011.00-NAPI duplex=full ip=192.168.0.100 latency=0 link=yes multicast=yes port=twisted pair speed=100Mbit/s
       # ...
```

---

> - 원래는 `ethtool` 로 네트워크 인터페이스 속도를 `1000` 으로 변경해주려 했는데, 설정 변경시 계속 네트워크 인터페이스가 `link down` 되고, DHCP IP 할당이 제대로 되지 않는 문제가 있어서 파다보니 여기까지 왔다.
> 
> ```bash
> sudo ethtool -s eno1 autoneg off speed 1000 duplex full
> ```
> 
> - 여진히 네트워크 인터페이스를 Gigabit 로 제대로 전환하는 방법은 찾지 못했다. (2500 mbps 를 지언하는 네트워크 컨트롤러를 100 mbps 로 밖에 쓰지 못하는 슬픔...)
>
