---
title: "RTX 5070 Ti 16GB에서 Glimmer 1.5 30B 돌리기"
description: "Basalt와 STQ 3.00을 고른 이유, 256K 컨텍스트에서 잰 VRAM, 한국어 생성을 23% 빠르게 한 DFlash2 패치 적용법을 정리했다."
createdAt: 2026-12-30T15:31:21.237Z
updatedAt: 2026-12-30T15:31:23.100Z
tags: ["dflash2","basalt","muse-glimmer","local-llm","quantization","stq","docker","speculative-decoding","rtx-5070-ti","korean"]
---

> [!NOTE]
> RTX 5070 Ti(VRAM 16GB) 1장으로 Muse Glimmer 1.5 30B를 돌리며 추론 엔진, 양자화, 초안 모델(drafter)을 고른 경험기다. 16GB 카드에서 30B dense 모델을 쓰려거나 로컬 LLM의 한국어 생성이 느린 사람이 읽으면 된다. 최종 구성은 Basalt v0.12.0, STQ 3.00, 컨텍스트 256K, 한국어 DFlash2 패치다. 모든 수치와 버전은 2026-12-31 기준이다.

## 결과 요약

- 한국어 생성은 초안 모델에 한국어 패치를 적용해 평균 86 t/s에서 106 t/s로 23% 빨라짐
- 온도 0에서 패치 전후의 답 14개가 글자까지 같음
- 242,777토큰 입력에서도 대화 기록(KV 캐시)이 모두 VRAM에 남음
- 같은 상황에서 VRAM은 최소 888MiB 남음

이전에 쓰던 Ollama(IQ3_XXS)는 약 1만 4천 토큰을 입력했을 때 50.6 t/s였다. 질문이 다르고 언어도 구분하지 않은 값이라 Basalt 수치와 나란히 놓고 배수를 계산할 수는 없다.

## 테스트 환경

| 항목 | 값 |
|---|---|
| GPU | RTX 5070 Ti 16GB, 모니터 연결 없음 |
| GPU 제한 | 최대 2,100MHz, 250W |
| PCIe | 4.0 x4 |
| CPU / RAM | Ryzen 5 8500G / 30GB |
| OS / 드라이버 | Ubuntu 24.04 / 580.196.07 |
| 용도 | 도구를 쓰는 개인 AI 에이전트, 한국어 요약과 판정 |

발열을 줄이려고 GPU 클럭을 제한했다. Ollama에서 이 제한을 적용하자 생성 속도가 58.4 t/s에서 50.6 t/s로 13% 줄었다. 제한이 없는 5070 Ti라면 아래 Basalt 수치보다 빠를 수 있다.

## 용어

| 용어 | 뜻 |
|---|---|
| dense 모델 | 토큰 1개를 만들 때 가중치를 전부 읽는 모델. 가중치가 VRAM을 넘으면 크게 느려짐 |
| STQ | Basalt 전용 파일(`.basalt`)에 쓰는 저비트 양자화 형식 |
| bpw | 가중치 1개에 쓰는 평균 비트 수 |
| KLD | 원본 모델과 출력 확률이 다른 정도. 낮을수록 원본에 가까움 |
| DFlash2 | 다음 토큰 여러 개를 미리 예측하는 초안 모델. 본 모델이 검증해 맞는 것만 채택 |

## Basalt를 고른 이유

[Basalt](https://github.com/jesdga95/basalt)는 NVIDIA GPU용 추론 서버다. OpenAI와 Anthropic 호환 API를 제공한다. Ollama에서 옮긴 이유는 2개다.

1. Glimmer 1.5의 DFlash2 초안 모델을 쓸 수 있다. STQ 파일에는 초안 모델이 함께 들어 있다.
2. 16GB에 맞춘 STQ 파일이 공개돼 있다. 본 모델, 초안 모델, 이미지 입력, 128K 컨텍스트가 카드 1장에 들어간다.

GGUF 파일은 그대로 쓸 수 없다. Basalt는 `.basalt` 파일만 읽고 2026-12-30에는 Glimmer 같은 dense 모델을 GGUF에서 변환하는 기능이 없었다. 쓰던 IQ3 파일이 있어도 STQ 파일을 새로 받아야 한다.

## 양자화 선택: STQ 3.00

원본은 가중치만 약 55GB라 16GB 카드에서는 양자화가 필수다. 후보는 IQ4_XS, STQ 3.50, STQ 3.00이었다.

### IQ4_XS를 제외한 이유

Ollama를 쓸 때 검토했다. 가장 작은 IQ4_XS도 GPU에 두는 가중치가 13.5GB다. 이미지 모듈 약 2.2GB와 KV 캐시를 더하면 64K 컨텍스트에서도 16.9GB가 필요하다. 이미지 모듈을 CPU로 옮기면 들어가지만 화면 캡처 1장을 40초 넘게 처리하고도 끝나지 않았다. GPU에서는 1.2초가 걸렸다.

### STQ 3.50과 3.00 비교

KLD와 top-1 일치율은 [Basalt 품질 문서](https://github.com/jesdga95/basalt/blob/main/docs/precision/museglimmer.md)에 실린 값이다. 직접 재지 않았다.

| 항목 | STQ 3.50 | STQ 3.00 | 공식 NVFP4 |
|---|---:|---:|---:|
| 평균 bpw | 3.59 | 3.09 | 약 4.5 |
| 텍스트 가중치 | 11.93GiB | 10.47GiB | 14.59GiB |
| 전체 KLD | 0.035 | 0.064 | 0.049 |
| 원본과 top-1 일치 | 94.3% | 92.4% | 93.1% |
| 도구 호출 KLD | 0.008 | 0.014 | 0.011 |

품질 수치는 STQ 3.50이 낫다. 그런데도 3.00을 고른 것은 VRAM이 부족해서다. 긴 대화와 이미지 입력을 함께 쓰는 에이전트에는 작은 KLD 차이보다 VRAM 여유가 더 필요하다고 판단했다.

STQ 3.50으로 128K를 끝까지 채우면 여유가 약 0.15GiB만 남는다. 이 값은 3.00 측정치로 계산한 것이다. 3.50은 직접 돌려 보지 않았다.

> [!WARNING]
> top-1 일치율은 정답률이 아니다. 원본 모델과 같은 토큰을 1순위로 고른 비율이다. 1.8%p 차이를 오답이 1.8%p 늘어난다는 뜻으로 읽으면 안 된다.

## 설치

### 이미지 빌드

Glimmer용 코드만 포함해 빌드한다.

```bash
git clone --depth 1 --branch v0.12.0 https://github.com/jesdga95/basalt src
docker buildx build --build-arg BASALT_MODELS=museglimmer \
  -t basalt:0.12.0-glimmer --load src
```

모델은 [STQ 배포 저장소](https://huggingface.co/florian862-art/Muse-Glimmer-1.5-30B-STQ-Basalt)에서 `Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt`(14.9GB)를 받아 `models/`에 둔다.

### Basalt 설정

`data/basalt_config.json`에 저장한다. 컨테이너가 uid 1000으로 실행되므로 `data/`에 이 사용자의 쓰기 권한이 있어야 한다.

```json
{
  "version": 2,
  "models": [
    {
      "model": "/models/Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt",
      "alias": "glimmer15-stq3",
      "gpu": "0",
      "max-context": 131072,
      "kv": "int8",
      "kv-resident": "auto",
      "spec": 16,
      "vision": "dynamic",
      "vram-reserve-mib": 300,
      "reasoning-effort": "medium"
    }
  ],
  "server": { "host": "0.0.0.0", "port": 8080 }
}
```

| 설정 | 역할 |
|---|---|
| `kv: int8` | KV 캐시를 8비트로 저장. 공식 문서 기준 KLD 증가는 0.0002 |
| `kv-resident: auto` | VRAM에 다 들어가지 않는 KV만 RAM에 둠 |
| `spec: 16` | DFlash2 사용. 한 번에 최대 15토큰을 예측 |
| `vision: dynamic` | 이미지 모듈을 RAM에 두고 필요할 때 GPU에서 사용 |

### Docker Compose

```yaml
services:
  basalt:
    image: basalt:0.12.0-glimmer
    pull_policy: never
    command: ["--api-key-file", "/run/secrets/api_key"]
    runtime: nvidia
    restart: unless-stopped
    ulimits:
      memlock: -1
    environment:
      - NVIDIA_VISIBLE_DEVICES=0
      - NVIDIA_DRIVER_CAPABILITIES=compute,utility,video
      - LD_LIBRARY_PATH=/lib/x86_64-linux-gnu:/usr/local/cuda/lib64
    volumes:
      - ./models:/models:ro
      - ./secrets:/run/secrets:ro
      - ./data:/data
    ports:
      - 127.0.0.1:8080:8080
```

`secrets/api_key`에는 직접 만든 임의의 키를 저장한다. `memlock`을 해제하는 이유는 컨테이너 기본값이 8MB라 Basalt가 고정(pinned) RAM을 잡지 못할 수 있어서다.

> [!WARNING]
> 드라이버가 580이면 `LD_LIBRARY_PATH`를 확인한다. v0.12.0 이미지에는 615 드라이버용 호환 `libcuda`가 들어 있고 기본 상태에서는 이 파일이 먼저 로드된다. NVIDIA는 GeForce에서 이 조합을 지원하지 않는다. 위 값은 호스트 드라이버의 `libcuda`를 먼저 찾게 한다.

## 컨텍스트 확장: 128K에서 256K로

Glimmer 1.5는 KV 캐시가 작아 컨텍스트를 늘려도 VRAM이 적게 늘었다. `max-context`를 `262144`로 바꾸고 재시작하자 약 0.7GiB인 토큰 임베딩이 RAM으로 옮겨졌다. KV 캐시는 모두 VRAM에 남았다.

| 입력 길이 | 처음 읽는 시간 |
|---:|---:|
| 14,177토큰 | 4.7초 |
| 68,477토큰 | 27.7초 |
| 242,777토큰 | 159초 |

3개 입력 모두 본문에 숨긴 문구를 찾아냈다. 짧은 질문의 생성 속도는 128K와 256K에서 같았다. 256K에서 VRAM은 최대 14,952MiB를 썼다.

384K부터는 KV 캐시 일부가 RAM으로 넘어가는 것으로 계산됐다. PCIe가 x4인 환경이라 256K에서 멈췄다.

> [!WARNING]
> VRAM 여유는 컨텍스트를 끝까지 채워서 재야 한다. KV 캐시는 대화가 길어지는 만큼 늘어난다. 128K 설정에서 68K까지만 채우고 여유를 1.3GiB로 판단했는데 끝까지 채운 경우를 계산하니 약 0.9GiB였다.

긴 컨텍스트가 검색을 대신할 수 있는지는 [RAG와 긴 컨텍스트 비교](/ko/dev/ai-agent/rag-pragmatic-playbook)에서 다룬다.

## 한국어 DFlash2 패치

### 한국어가 느린 이유

DFlash2는 예측이 맞은 만큼 빨라진다. 기본 초안 모델은 한국어를 영어나 코드보다 덜 맞힌다. 패치 전 같은 서버에서 한국어는 평균 86 t/s, 영어는 121 t/s, 코드는 184 t/s였다.

[KO-DFlash2 패치](https://huggingface.co/bjh1004/Muse-Glimmer-1.5-KO-DFlash2-Basalt-Patch)는 초안 모델을 한국어 위주로 다시 학습한 가중치다. 본 모델은 바꾸지 않는다. 제작자는 DGX Spark와 v0.11.0 로컬 빌드에서 한국어 산문이 20~24% 빨라졌다고 밝혔다.

### 적용 절차

1. 패치 저장소에서 `muse-glimmer-1.5-ko-dflash2-v1.df2patch`(1.5GB)와 `apply_basalt_ko_dflash2.py`를 같은 폴더에 받는다.
2. `SHA256SUMS.txt`의 값과 받은 파일의 `sha256sum` 결과를 비교한다.
3. 스크립트 내용을 읽어 본다. 확인한 버전은 표준 라이브러리만 쓰고 네트워크에 접속하지 않았다.
4. 디스크에 15GB 이상 남아 있는지 확인하고 아래 명령을 실행한다. 66초가 걸렸고 `integrity check PASSED`가 나오면 성공이다.
5. 설정의 `model`을 새 파일 경로로 바꾸고 Basalt를 재시작한다. `alias`를 그대로 두면 클라이언트는 고치지 않아도 된다.

```bash
python3 apply_basalt_ko_dflash2.py \
  --target models/Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt \
  --out models/Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50-KO-DFlash2.basalt
```

원본 파일은 바뀌지 않는다. 되돌리려면 `model`을 원본 경로로 바꾸고 재시작한다.

### 측정 결과

질문 14개를 온도 0, 최대 600토큰으로 패치 전후에 2번씩 실행했다. 속도는 첫 토큰이 나온 뒤부터 쟀다.

| 종류 | 패치 전 | 패치 후 | 변화 |
|---|---:|---:|---:|
| 한국어 8개 | 86 t/s | 106 t/s | +23% |
| 영어 3개 | 121 t/s | 121 t/s | 같음 |
| 코드 3개 | 184 t/s | 178 t/s | -3% |

- 한국어 질문마다 향상 폭은 6%에서 44%까지 차이가 남
- 코드의 -3%는 패치 전 2번의 측정이 서로 달랐던 폭(3.5%)보다 작음
- 도구 호출, 이미지 입력, 68K 입력도 패치 후 정상 동작함

답이 1~2토큰인 분류나 판정 요청에는 효과가 거의 없다. 미리 예측할 토큰이 없어서다. 요약, 번역, 글쓰기처럼 한국어를 길게 생성하는 작업에 맞는 패치다.

[패치 소개 글의 댓글](https://arca.live/b/alpaca/193477305)에는 다른 환경의 결과도 있다. RTX 5090 Laptop은 한국어 산문이 21%, RTX 3090 Ti는 2개 질문 합산 30%, RTX 5080은 10~15% 빨라졌다고 한다.

## API를 쓸 때 주의할 점

v0.12.0에서 확인한 동작이다.

- `/v1/completions`는 `logprobs`를 오류 없이 무시한다. 확률이 필요하면 `/v1/chat/completions`를 쓴다.
- Glimmer의 추론은 완전히 끌 수 없다. `reasoning_effort: "none"`은 `low`로 처리된다.
- 짧은 판정에서 확률만 필요하면 `reasoning_budget_tokens: 1`을 쓴다. 질문당 0.5초가 걸렸고 `low`에서는 3.1초였다.
- 모델 이름이 틀려도 200을 반환한다. 설정 오류를 이름으로 잡을 수 없다.
- 기본값에서는 요청을 1건씩 처리한다. 긴 입력을 읽는 동안 다른 요청은 기다린다.
- 재시작하면 처리하던 요청이 끊긴다. 재시작에는 약 9초가 걸렸다.

## VRAM 용량에 따른 선택

16GB의 STQ 3.00 외에는 직접 확인하지 않았다. 아래 표는 [Basalt 모델 문서](https://github.com/jesdga95/basalt/blob/main/docs/models/museglimmer.md)의 권장 사양이다.

| 파일 | 권장 GPU |
|---|---|
| STQ 3.50 | 24GB, 또는 16GB 2장 |
| STQ 3.00 | 16GB (초안 모델, 이미지, 128K 포함) |
| STQ 2.50 | 12GB (텍스트, 128K), 또는 16GB (256K 이상) |
| STQ 2.00 | 12GB (초안 모델, 이미지, 128K 포함) |

16GB 카드라면 STQ 3.00과 128K로 시작하는 것을 권한다. 컨텍스트를 끝까지 채워 VRAM 여유를 확인한 뒤 256K로 늘린다. 한국어를 길게 생성한다면 KO-DFlash2 패치를 적용한다.

## 확인하지 않은 것

- STQ 3.00과 이전에 쓰던 IQ3_XXS의 한국어 품질 차이
- STQ 3.50의 속도와 VRAM 사용량
- 동시 처리 수를 2 이상으로 늘렸을 때의 처리량
- 모니터가 연결된 GPU에서 256K를 채웠을 때의 안정성

## 참고 자료

- [Basalt 저장소](https://github.com/jesdga95/basalt): github.com
- [Glimmer 1.5 STQ 파일](https://huggingface.co/florian862-art/Muse-Glimmer-1.5-30B-STQ-Basalt): huggingface.co
- [KO-DFlash2 패치](https://huggingface.co/bjh1004/Muse-Glimmer-1.5-KO-DFlash2-Basalt-Patch): huggingface.co
- [KO-DFlash2 패치 소개와 사용 후기](https://arca.live/b/alpaca/193477305): arca.live

## 관련 문서

- [단순 RAG를 넘어서: 하이브리드 검색·리랭크·GraphRAG·긴 컨텍스트의 현실](/ko/dev/ai-agent/rag-pragmatic-playbook): dev/ai-agent/rag-pragmatic-playbook
