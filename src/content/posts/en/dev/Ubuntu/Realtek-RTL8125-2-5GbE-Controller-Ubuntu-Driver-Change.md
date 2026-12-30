---
title: "Switching the Realtek RTL8125 driver to r8125 on Ubuntu"
description: "Replace the default r8169 driver on Ubuntu 24.04 with the r8125 one that matches the 2.5GbE controller, using apt or a manual build."
createdAt: 2024-07-26T09:51:18.063Z
updatedAt: 2024-07-26T09:51:18.063Z
tags: ["ubuntu"]
---

> I've been using Ubuntu for over 10 years, but dealing with Realtek LAN drivers is always a pain.

- The default Realtek LAN Controller driver installed on Ubuntu 24.04 LTS (Kernel 6.8) is `r8169`.
- Driver distinctions:
  - `r8169`: Included by default in the Linux kernel
  - `r8125`, `r8126`, `r8168`, `r8101`:
    - Provided by Realtek:
    	- `r8125`: Supports 2.5G Ethernet (2500mbps)
      - `r8126`: Supports 5G Ethernet (5000mbps)
      - `r8168`: Supports GBE Ethernet (1000mbps)
      - `r8101`: Supports FE Ethernet (100mbps)

> [!WARNING]
> When searching the internet, many people switch from `r8169` to `r8168`, but you should use the driver that matches your controller. For example, if your controller is `Realtek RTL8125 2.5GbE Controller`, switching to `r8169` will obviously prevent the driver from being recognized by Ubuntu.

## Changing the Driver

- First, identify your Realtek Controller.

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

- From the `product` field, you can identify the controller type, and the current driver in use can be seen in the `configuration.driver` field.
- Since the current controller is `RTL8125 2.5GbE Controller`, the process below will switch to the `r8125` driver.

> - Below are two methods to switch to the Realtek driver.
> - **Be sure to use only one method, either `apt` or `manual installation`.** Using both can make it very difficult to remove one later.

### Method 1. Using apt (Recommended)

```bash
sudo apt install r8125-dkms -y
```

```bash
echo "blacklist r8169" | sudo tee -a /etc/modprobe.d/blacklist.conf
```

- This driver is provided via DKMS (Dynamic Kernel Module Support).
- Although it updates less frequently than manual installation, once set up, the driver version can be managed automatically via `apt upgrade`.

### Method 2. Manual Installation

- [Realtek PCIe FE / GBE / 2.5G / 5G Ethernet Family Controller Software](https://www.realtek.com/Download/List?cate_id=584): realtek.com

1. Visit the site above and download the appropriate driver for your Ubuntu from the `Unix (Linux)` section.
2. Extract the archive (e.g., `tar -xvf`) and run the `autorun.sh` script inside the directory with root privileges.

```bash
sudo ./r8125-9.013.02/autorun.sh
```

### Follow-up Steps

- During installation, `update-initramfs -u` runs automatically.
- Now both the `r8169` driver and the newly installed Realtek driver coexist on the system.
- To prevent the `r8169` driver from loading at boot, add it to the `modprobe` blacklist.

```bash
echo "blacklist r8169" | sudo tee -a /etc/modprobe.d/blacklist.conf
```

- If you added `r8169` to the `modprobe` blacklist, run `update-initramfs` again to apply the blacklist at boot.

```bash
sudo update-initramfs -u
```

- After rebooting, verify that the driver has switched to the Realtek-provided driver.

```bash
sudo lshw -C network
```

```text
  *-network
       description: Ethernet interface
       product: RTL8125 2.5GbE Controller
			 # ...
       # The driver in the configuration field should now be r8125
       configuration: autonegotiation=on broadcast=yes driver=r8125 driverversion=9.011.00-NAPI duplex=full ip=192.168.0.100 latency=0 link=yes multicast=yes port=twisted pair speed=100Mbit/s
       # ...
```

---

> - Initially, I tried to change the network interface speed to `1000` using `ethtool`, but the interface kept going `link down`, and DHCP IP allocation failed. This led me to explore further.
> 
> ```bash
> sudo ethtool -s eno1 autoneg off speed 1000 duplex full
> ```
> 
> - I still haven't found a way to switch the network interface to Gigabit properly. (The sorrow of using a 2500 mbps capable network controller at only 100 mbps...)
