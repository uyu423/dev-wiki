---
title: "histogram_quantile이 실제 값과 다른 이유"
description: "버킷 경계 사이를 선형으로 보간하기 때문이다."
createdAt: 2023-01-10T00:00:00.000Z
updatedAt: 2023-01-10T00:00:00.000Z
tags: [prometheus]
---

임시 글이다.

## 보간

버킷 안에서 값이 고르게 퍼져 있다고 가정한다.
