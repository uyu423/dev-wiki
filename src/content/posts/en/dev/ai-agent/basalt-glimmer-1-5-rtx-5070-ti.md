---
title: "Running Glimmer 1.5 30B on a 16GB RTX 5070 Ti"
description: "Why I chose Basalt and STQ 3.00, the VRAM measured at a 256K context, and a DFlash2 patch that made Korean generation 23% faster."
createdAt: 2026-12-30T15:43:43.051Z
updatedAt: 2026-12-30T15:43:44.411Z
tags: ["local-llm","docker","basalt","quantization","muse-glimmer","stq","dflash2","speculative-decoding","rtx-5070-ti","korean"]
---

> [!NOTE]
> These are field notes on choosing an inference engine, a quantization and a drafter to run Muse Glimmer 1.5 30B on a single RTX 5070 Ti (16GB VRAM). They are for anyone who wants to run a 30B dense model on a 16GB card, or whose local LLM is slow at generating Korean. The final setup is Basalt v0.12.0, STQ 3.00, a 256K context and a Korean DFlash2 patch. All figures and versions are as of 2026-12-31.

## Results

- Applying a Korean patch to the drafter raised average Korean generation from 86 t/s to 106 t/s, a 23% gain
- At temperature 0, all 14 answers were identical, character for character, before and after the patch
- With a 242,777-token input, the whole conversation state (KV cache) stayed in VRAM
- In that same test, free VRAM never fell below 888MiB

The previous setup, Ollama with IQ3_XXS, ran at 50.6 t/s on an input of about 14,000 tokens. That figure comes from a different prompt and was not split by language, so it cannot be used to work out a speedup over the Basalt numbers.

## Test environment

| Item | Value |
|---|---|
| GPU | RTX 5070 Ti 16GB, no monitor attached |
| GPU limits | 2,100MHz and 250W maximum |
| PCIe | 4.0 x4 |
| CPU / RAM | Ryzen 5 8500G / 30GB |
| OS / driver | Ubuntu 24.04 / 580.196.07 |
| Use | Personal AI agent with tools, Korean summaries and classification |

The GPU clock is capped to reduce heat. On Ollama, the cap lowered generation from 58.4 t/s to 50.6 t/s, or 13%. An uncapped 5070 Ti may be faster than the Basalt figures below.

## Terms

| Term | Meaning |
|---|---|
| Dense model | Reads all of its weights for every token. It slows down sharply when the weights do not fit in VRAM |
| STQ | A low-bit quantization format used in Basalt's own `.basalt` files |
| bpw | Average number of bits per weight |
| KLD | How far the output probabilities are from the original model. Lower is closer |
| DFlash2 | A drafter that predicts several upcoming tokens. The main model checks them and keeps only the correct ones |

## Why Basalt

[Basalt](https://github.com/jesdga95/basalt) is an inference server for NVIDIA GPUs with OpenAI- and Anthropic-compatible APIs. There were 2 reasons to move from Ollama.

1. It can use Glimmer 1.5's DFlash2 drafter, which is bundled in the STQ files.
2. An STQ file sized for 16GB is available. The main model, the drafter, image input and a 128K context all fit on one card.

GGUF files cannot be reused. Basalt reads only `.basalt` files, and as of 2026-12-30 it could not convert dense models such as Glimmer from GGUF. Even if you already have an IQ3 file, you need to download an STQ file.

## Quantization: STQ 3.00

The original weights alone take about 55GB, so a 16GB card needs a quantized model. The candidates were IQ4_XS, STQ 3.50 and STQ 3.00.

### Why not IQ4_XS

I looked at this option while still on Ollama. Even the smallest IQ4_XS puts 13.5GB of weights on the GPU. With the image module (about 2.2GB) and the KV cache, a 64K context already needs 16.9GB. Moving the image module to the CPU makes it fit, but a single screenshot was still not finished after more than 40 seconds. The GPU took 1.2 seconds.

### STQ 3.50 versus 3.00

The KLD and top-1 figures come from the [Basalt precision document](https://github.com/jesdga95/basalt/blob/main/docs/precision/museglimmer.md). I did not measure them myself.

| Item | STQ 3.50 | STQ 3.00 | Official NVFP4 |
|---|---:|---:|---:|
| Average bpw | 3.59 | 3.09 | about 4.5 |
| Text weights | 11.93GiB | 10.47GiB | 14.59GiB |
| Overall KLD | 0.035 | 0.064 | 0.049 |
| Top-1 agreement with the original | 94.3% | 92.4% | 93.1% |
| Tool-call KLD | 0.008 | 0.014 | 0.011 |

STQ 3.50 has the better quality figures. I still chose 3.00 because of VRAM. For an agent that combines long conversations with image input, I judged spare VRAM to be worth more than a small difference in KLD.

With STQ 3.50 and a completely full 128K context, only about 0.15GiB would remain. That is calculated from the 3.00 measurements. I have not run 3.50.

> [!WARNING]
> Top-1 agreement is not accuracy. It is how often the model ranks the same token first as the original does. A gap of 1.8 percentage points does not mean 1.8 points more wrong answers.

## Installation

### Build the image

Build with only the Glimmer code included.

```bash
git clone --depth 1 --branch v0.12.0 https://github.com/jesdga95/basalt src
docker buildx build --build-arg BASALT_MODELS=museglimmer \
  -t basalt:0.12.0-glimmer --load src
```

Download `Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt` (14.9GB) from the [STQ repository](https://huggingface.co/florian862-art/Muse-Glimmer-1.5-30B-STQ-Basalt) into `models/`.

### Basalt configuration

Save this as `data/basalt_config.json`. The container runs as uid 1000, so that user needs write access to `data/`.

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

| Setting | Effect |
|---|---|
| `kv: int8` | Stores the KV cache in 8 bits. The official document reports a KLD increase of 0.0002 |
| `kv-resident: auto` | Places in RAM only the KV that does not fit in VRAM |
| `spec: 16` | Enables DFlash2, with up to 15 predicted tokens at a time |
| `vision: dynamic` | Keeps the image module in RAM and uses it on the GPU when needed |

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

Put a random key of your own in `secrets/api_key`. `memlock` is unlimited because the container default is 8MB, which can stop Basalt from allocating pinned RAM.

> [!WARNING]
> Check `LD_LIBRARY_PATH` if you use driver 580. The v0.12.0 image ships a compatibility `libcuda` for driver 615 and loads it first by default. NVIDIA does not support that combination on GeForce. The value above makes the container look for the host driver's `libcuda` first.

## Extending the context from 128K to 256K

Glimmer 1.5 has a small KV cache, so a longer context added little VRAM. After I set `max-context` to `262144` and restarted, the token embedding (about 0.7GiB) moved to RAM. The whole KV cache stayed in VRAM.

| Input length | Time for the first read |
|---:|---:|
| 14,177 tokens | 4.7 s |
| 68,477 tokens | 27.7 s |
| 242,777 tokens | 159 s |

The model found a phrase hidden in the text for all 3 inputs. Generation speed on short prompts was the same at 128K and 256K. VRAM use peaked at 14,952MiB with the 256K setting.

By calculation, part of the KV cache spills into RAM from 384K upward. This machine has only a PCIe x4 link, so I stopped at 256K.

> [!WARNING]
> Fill the context completely when you measure spare VRAM. The KV cache grows with the conversation. With the 128K setting, I filled only 68K and concluded that 1.3GiB was free. The calculated figure for a full context was about 0.9GiB.

## Korean DFlash2 patch

### Why Korean is slower

DFlash2 speeds things up only as far as its predictions are right. The stock drafter predicts Korean less accurately than English or code. Before the patch, this server averaged 86 t/s for Korean, 121 t/s for English and 184 t/s for code.

The [KO-DFlash2 patch](https://huggingface.co/bjh1004/Muse-Glimmer-1.5-KO-DFlash2-Basalt-Patch) contains drafter weights retrained mainly on Korean. It does not change the main model. Its author reports 20–24% faster Korean prose on a DGX Spark with a local v0.11.0 build.

### Applying the patch

1. Download `muse-glimmer-1.5-ko-dflash2-v1.df2patch` (1.5GB) and `apply_basalt_ko_dflash2.py` from the patch repository into the same folder.
2. Compare the `sha256sum` of each file with `SHA256SUMS.txt`.
3. Read the script. The version I checked uses only the standard library and makes no network connections.
4. Make sure at least 15GB of disk space is free, then run the command below. It took 66 seconds here. `integrity check PASSED` means it succeeded.
5. Change `model` in the configuration to the new file and restart Basalt. If you keep the same `alias`, clients need no changes.

```bash
python3 apply_basalt_ko_dflash2.py \
  --target models/Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt \
  --out models/Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50-KO-DFlash2.basalt
```

The original file is left unchanged. To undo the patch, point `model` back to the original file and restart.

### Measurements

I ran 14 prompts twice before and twice after the patch, at temperature 0 with up to 600 tokens each. Speed is measured from the first generated token.

| Type | Before | After | Change |
|---|---:|---:|---:|
| Korean, 8 prompts | 86 t/s | 106 t/s | +23% |
| English, 3 prompts | 121 t/s | 121 t/s | none |
| Code, 3 prompts | 184 t/s | 178 t/s | -3% |

- The gain on individual Korean prompts ranged from 6% to 44%
- The 3% drop for code is smaller than the 3.5% gap between the 2 runs before the patch
- Tool calls, image input and a 68K input all worked after the patch

Classification requests with 1- or 2-token answers gain almost nothing, because there are no further tokens to predict. The patch suits work that generates longer Korean text, such as summaries, translation and writing.

[Comments on the announcement post](https://arca.live/b/alpaca/193477305) (in Korean) report results from other hardware: 21% faster Korean prose on an RTX 5090 Laptop, 30% over 2 combined prompts on an RTX 3090 Ti, and 10–15% on an RTX 5080.

## API behavior to watch for

I confirmed the following on v0.12.0.

- `/v1/completions` ignores `logprobs` without an error. Use `/v1/chat/completions` if you need probabilities.
- Glimmer's reasoning cannot be turned off completely. `reasoning_effort: "none"` is treated as `low`.
- If you only need the probability of a short answer, use `reasoning_budget_tokens: 1`. It took 0.5 seconds per question, against 3.1 seconds with `low`.
- A wrong model name still returns 200, so the name will not reveal a configuration mistake.
- By default, requests are processed one at a time. Others wait while a long input is being read.
- A restart cuts off any request in progress. Restarting took about 9 seconds.

## Choosing a file by VRAM

I tested only STQ 3.00 on 16GB. The table below gives the recommendations from the [Basalt model document](https://github.com/jesdga95/basalt/blob/main/docs/models/museglimmer.md).

| File | Recommended GPU |
|---|---|
| STQ 3.50 | 24GB, or 2 × 16GB |
| STQ 3.00 | 16GB (with drafter, images and 128K) |
| STQ 2.50 | 12GB (text, 128K), or 16GB (256K or more) |
| STQ 2.00 | 12GB (with drafter, images and 128K) |

On a 16GB card, I recommend starting with STQ 3.00 and 128K. Fill the context to check how much VRAM is left before moving to 256K. Apply the KO-DFlash2 patch if you generate long Korean text.

## Not tested

- The difference in Korean quality between STQ 3.00 and the previous IQ3_XXS
- Speed and VRAM use of STQ 3.50
- Throughput with 2 or more concurrent requests
- Stability with a full 256K context on a GPU that also drives a monitor

## References

- [Basalt repository](https://github.com/jesdga95/basalt): github.com
- [Glimmer 1.5 STQ files](https://huggingface.co/florian862-art/Muse-Glimmer-1.5-30B-STQ-Basalt): huggingface.co
- [KO-DFlash2 patch](https://huggingface.co/bjh1004/Muse-Glimmer-1.5-KO-DFlash2-Basalt-Patch): huggingface.co
- [KO-DFlash2 announcement and user reports (in Korean)](https://arca.live/b/alpaca/193477305): arca.live

## Related pages

- [Beyond simple RAG: hybrid search, reranking, GraphRAG and long context (in Korean)](/ko/dev/ai-agent/rag-pragmatic-playbook): dev/ai-agent/rag-pragmatic-playbook
