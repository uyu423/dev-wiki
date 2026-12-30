---
title: "histogram_quantile が実際の値と違う理由"
description: "バケット境界の間を線形補間するためである。"
createdAt: 2023-01-10T00:00:00.000Z
updatedAt: 2023-01-10T00:00:00.000Z
tags: [prometheus]
---

本文です。

## 補間

バケットの中で値が均等に分布していると仮定する。
