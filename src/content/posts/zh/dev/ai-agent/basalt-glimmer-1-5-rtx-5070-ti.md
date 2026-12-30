---
title: "在 16GB 的 RTX 5070 Ti 上运行 Glimmer 1.5 30B"
description: "为什么选择 Basalt 和 STQ 3.00，256K 上下文下实测的显存占用，以及让韩语生成提速 23% 的 DFlash2 补丁用法。"
createdAt: 2026-12-30T15:45:48.472Z
updatedAt: 2026-12-30T15:45:49.817Z
tags: ["rtx-5070-ti","docker","basalt","muse-glimmer","local-llm","quantization","stq","dflash2","speculative-decoding","korean"]
---

> [!NOTE]
> 本文记录了在一张 RTX 5070 Ti（16GB 显存）上运行 Muse Glimmer 1.5 30B 时，如何选择推理引擎、量化方式和草稿模型（drafter）。适合想在 16GB 显卡上运行 30B dense 模型，或觉得本地 LLM 生成韩语太慢的读者。最终配置为 Basalt v0.12.0、STQ 3.00、256K 上下文和韩语 DFlash2 补丁。所有数据和版本均以 2026-12-31 为准。

## 结果摘要

- 给草稿模型打上韩语补丁后，韩语生成速度平均从 86 t/s 提高到 106 t/s，提升 23%
- 温度为 0 时，打补丁前后的 14 个回答逐字相同
- 输入 242,777 个 token 时，对话状态（KV 缓存）仍全部留在显存中
- 在同一测试中，空闲显存最少为 888MiB

之前使用的 Ollama（IQ3_XXS）在输入约 14,000 个 token 时为 50.6 t/s。该数值使用的问题不同，也没有按语言区分，因此不能与 Basalt 的数据相比来计算提速倍数。

## 测试环境

| 项目 | 值 |
|---|---|
| GPU | RTX 5070 Ti 16GB，未连接显示器 |
| GPU 限制 | 最高 2,100MHz、250W |
| PCIe | 4.0 x4 |
| CPU / 内存 | Ryzen 5 8500G / 30GB |
| 系统 / 驱动 | Ubuntu 24.04 / 580.196.07 |
| 用途 | 使用工具的个人 AI 智能体、韩语摘要与判定 |

为了降低发热，我限制了 GPU 频率。在 Ollama 上，这项限制使生成速度从 58.4 t/s 降到 50.6 t/s，下降 13%。没有限制的 5070 Ti 可能比下文的 Basalt 数据更快。

## 术语

| 术语 | 含义 |
|---|---|
| dense 模型 | 每生成一个 token 都要读取全部权重的模型。权重放不进显存时会明显变慢 |
| STQ | Basalt 专用文件（`.basalt`）使用的低比特量化格式 |
| bpw | 每个权重平均占用的比特数 |
| KLD | 输出概率与原始模型的差异。数值越低越接近原始模型 |
| DFlash2 | 提前预测后续多个 token 的草稿模型。主模型会进行验证，只采用正确的部分 |

## 选择 Basalt 的原因

[Basalt](https://github.com/jesdga95/basalt) 是面向 NVIDIA GPU 的推理服务器，提供兼容 OpenAI 和 Anthropic 的 API。从 Ollama 迁移过来有 2 个原因。

1. 可以使用 Glimmer 1.5 的 DFlash2 草稿模型。STQ 文件中已经包含该草稿模型。
2. 有适合 16GB 显存的 STQ 文件。主模型、草稿模型、图像输入和 128K 上下文可以放进一张显卡。

GGUF 文件不能直接使用。Basalt 只读取 `.basalt` 文件，截至 2026-12-30，它还不能从 GGUF 转换 Glimmer 这类 dense 模型。即使已有 IQ3 文件，也需要重新下载 STQ 文件。

## 量化选择：STQ 3.00

原始模型仅权重就约有 55GB，所以 16GB 显卡必须使用量化模型。候选方案是 IQ4_XS、STQ 3.50 和 STQ 3.00。

### 排除 IQ4_XS 的原因

这是我还在使用 Ollama 时评估的。即使是最小的 IQ4_XS，也要在 GPU 上放置 13.5GB 权重。加上约 2.2GB 的图像模块和 KV 缓存后，64K 上下文就需要 16.9GB。把图像模块移到 CPU 可以放得下，但处理一张屏幕截图超过 40 秒仍未完成，而 GPU 只用了 1.2 秒。

### STQ 3.50 与 3.00 的比较

KLD 和 top-1 一致率来自 [Basalt 精度文档](https://github.com/jesdga95/basalt/blob/main/docs/precision/museglimmer.md)，不是我自己测量的。

| 项目 | STQ 3.50 | STQ 3.00 | 官方 NVFP4 |
|---|---:|---:|---:|
| 平均 bpw | 3.59 | 3.09 | 约 4.5 |
| 文本部分权重 | 11.93GiB | 10.47GiB | 14.59GiB |
| 总体 KLD | 0.035 | 0.064 | 0.049 |
| 与原始模型的 top-1 一致率 | 94.3% | 92.4% | 93.1% |
| 工具调用 KLD | 0.008 | 0.014 | 0.011 |

STQ 3.50 的质量数据更好。我仍然选择 3.00，是因为显存不足。对于同时处理长对话和图像输入的智能体，我认为充足的显存比微小的 KLD 差异更有用。

如果用 STQ 3.50 把 128K 上下文完全填满，只会剩下约 0.15GiB 显存。这是根据 3.00 的测量结果计算出来的，我没有实际运行过 3.50。

> [!WARNING]
> top-1 一致率不是正确率，而是模型与原始模型把同一个 token 排在第一位的比例。相差 1.8 个百分点，并不表示错误答案会增加 1.8 个百分点。

## 安装

### 构建镜像

构建时只包含 Glimmer 的代码。

```bash
git clone --depth 1 --branch v0.12.0 https://github.com/jesdga95/basalt src
docker buildx build --build-arg BASALT_MODELS=museglimmer \
  -t basalt:0.12.0-glimmer --load src
```

从 [STQ 发布仓库](https://huggingface.co/florian862-art/Muse-Glimmer-1.5-30B-STQ-Basalt)下载 `Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt`（14.9GB），放到 `models/` 中。

### Basalt 配置

保存为 `data/basalt_config.json`。容器以 uid 1000 运行，因此该用户需要拥有 `data/` 的写入权限。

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

| 设置 | 作用 |
|---|---|
| `kv: int8` | 以 8 比特保存 KV 缓存。官方文档给出的 KLD 增幅为 0.0002 |
| `kv-resident: auto` | 只把显存放不下的 KV 放到内存中 |
| `spec: 16` | 启用 DFlash2，每次最多预测 15 个 token |
| `vision: dynamic` | 图像模块放在内存中，需要时在 GPU 上使用 |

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

在 `secrets/api_key` 中保存自己生成的随机密钥。`memlock` 设为无限制，是因为容器的默认值为 8MB，可能导致 Basalt 无法分配固定（pinned）内存。

> [!WARNING]
> 如果驱动版本是 580，请检查 `LD_LIBRARY_PATH`。v0.12.0 镜像自带供 615 驱动使用的兼容版 `libcuda`，并且默认优先加载它。NVIDIA 不支持在 GeForce 上使用这种组合。上面的值会让容器优先查找宿主机驱动的 `libcuda`。

## 将上下文从 128K 扩展到 256K

Glimmer 1.5 的 KV 缓存较小，所以扩展上下文只增加了少量显存。把 `max-context` 改为 `262144` 并重启后，约 0.7GiB 的 token 嵌入移到了内存中，KV 缓存则全部留在显存里。

| 输入长度 | 首次读取时间 |
|---:|---:|
| 14,177 个 token | 4.7 秒 |
| 68,477 个 token | 27.7 秒 |
| 242,777 个 token | 159 秒 |

在这 3 个输入中，模型都找到了藏在正文里的短语。短问题的生成速度在 128K 和 256K 下相同。使用 256K 时，显存占用最高为 14,952MiB。

根据计算，从 384K 开始，部分 KV 缓存会转移到内存。这台机器的 PCIe 只有 x4，所以我停在了 256K。

> [!WARNING]
> 测量剩余显存时，必须把上下文完全填满。KV 缓存会随着对话变长而增加。我在 128K 设置下只填到 68K，就判断还剩 1.3GiB。按完全填满计算，实际约为 0.9GiB。

## 韩语 DFlash2 补丁

### 韩语较慢的原因

DFlash2 的提速幅度取决于预测的命中率。默认草稿模型对韩语的预测不如英语和代码准确。打补丁之前，同一台服务器的平均速度是韩语 86 t/s、英语 121 t/s、代码 184 t/s。

[KO-DFlash2 补丁](https://huggingface.co/bjh1004/Muse-Glimmer-1.5-KO-DFlash2-Basalt-Patch)是以韩语为主重新训练的草稿模型权重，不会改动主模型。作者称，在 DGX Spark 和本地构建的 v0.11.0 上，韩语散文的生成速度提高了 20–24%。

### 应用步骤

1. 从补丁仓库下载 `muse-glimmer-1.5-ko-dflash2-v1.df2patch`（1.5GB）和 `apply_basalt_ko_dflash2.py`，放在同一文件夹中。
2. 将文件的 `sha256sum` 结果与 `SHA256SUMS.txt` 中的值进行比较。
3. 阅读脚本内容。我检查的版本只使用标准库，不会连接网络。
4. 确认磁盘至少有 15GB 可用空间，然后运行下面的命令。这里用了 66 秒。出现 `integrity check PASSED` 即表示成功。
5. 把配置中的 `model` 改为新文件的路径并重启 Basalt。只要 `alias` 不变，客户端就无需修改。

```bash
python3 apply_basalt_ko_dflash2.py \
  --target models/Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt \
  --out models/Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50-KO-DFlash2.basalt
```

原文件不会被修改。如需还原，把 `model` 改回原文件路径并重启即可。

### 测量结果

我用 14 个问题在打补丁前后各运行 2 次，温度为 0，每次最多生成 600 个 token。速度从第一个 token 出现后开始计算。

| 类型 | 补丁前 | 补丁后 | 变化 |
|---|---:|---:|---:|
| 韩语 8 个 | 86 t/s | 106 t/s | +23% |
| 英语 3 个 | 121 t/s | 121 t/s | 相同 |
| 代码 3 个 | 184 t/s | 178 t/s | -3% |

- 各个韩语问题的提升幅度从 6% 到 44% 不等
- 代码的 -3% 小于补丁前 2 次测量之间的差距（3.5%）
- 打补丁后，工具调用、图像输入和 68K 输入均正常工作

如果分类或判定的答案只有 1–2 个 token，几乎不会提速，因为没有更多 token 可供预测。该补丁适合摘要、翻译和写作等需要生成较长韩语文本的任务。

[补丁介绍帖的评论](https://arca.live/b/alpaca/193477305)（韩语）中还有其他环境的结果：RTX 5090 Laptop 的韩语散文提速 21%，RTX 3090 Ti 的 2 个问题合计提速 30%，RTX 5080 提速 10–15%。

## 使用 API 时的注意事项

以下行为在 v0.12.0 上确认。

- `/v1/completions` 会忽略 `logprobs`，而且不报错。需要概率时请使用 `/v1/chat/completions`。
- Glimmer 的推理过程无法完全关闭。`reasoning_effort: "none"` 会按 `low` 处理。
- 如果只需要简短判定的概率，请使用 `reasoning_budget_tokens: 1`。每个问题用时 0.5 秒，而使用 `low` 时为 3.1 秒。
- 模型名称写错也会返回 200，因此无法通过名称发现配置错误。
- 默认一次只处理一个请求。读取长输入时，其他请求需要等待。
- 重启会中断正在处理的请求。重启约需 9 秒。

## 按显存容量选择文件

我只测试了 16GB 显存搭配 STQ 3.00。下表是 [Basalt 模型文档](https://github.com/jesdga95/basalt/blob/main/docs/models/museglimmer.md)中的推荐配置。

| 文件 | 推荐 GPU |
|---|---|
| STQ 3.50 | 24GB，或 2 张 16GB |
| STQ 3.00 | 16GB（含草稿模型、图像和 128K） |
| STQ 2.50 | 12GB（文本、128K），或 16GB（256K 以上） |
| STQ 2.00 | 12GB（含草稿模型、图像和 128K） |

如果使用 16GB 显卡，我建议从 STQ 3.00 和 128K 开始。先把上下文填满，确认剩余显存，再扩展到 256K。需要生成较长的韩语文本时，再应用 KO-DFlash2 补丁。

## 未验证的内容

- STQ 3.00 与之前使用的 IQ3_XXS 在韩语质量上的差异
- STQ 3.50 的速度和显存占用
- 并发数设为 2 或更高时的吞吐量
- GPU 连接显示器时填满 256K 的稳定性

## 参考资料

- [Basalt 仓库](https://github.com/jesdga95/basalt): github.com
- [Glimmer 1.5 STQ 文件](https://huggingface.co/florian862-art/Muse-Glimmer-1.5-30B-STQ-Basalt): huggingface.co
- [KO-DFlash2 补丁](https://huggingface.co/bjh1004/Muse-Glimmer-1.5-KO-DFlash2-Basalt-Patch): huggingface.co
- [KO-DFlash2 补丁介绍与使用反馈（韩语）](https://arca.live/b/alpaca/193477305): arca.live

## 相关页面

- [超越简单 RAG：混合检索、重排序、GraphRAG 与长上下文（韩语）](/ko/dev/ai-agent/rag-pragmatic-playbook): dev/ai-agent/rag-pragmatic-playbook
