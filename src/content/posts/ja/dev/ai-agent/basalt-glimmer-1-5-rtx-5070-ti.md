---
title: "RTX 5070 Ti 16GB で Glimmer 1.5 30B を動かす"
description: "Basalt と STQ 3.00 を選んだ理由、256K コンテキストで測った VRAM、韓国語生成を23%速くした DFlash2 パッチの適用方法をまとめた。"
createdAt: 2026-12-30T15:45:08.816Z
updatedAt: 2026-12-30T15:45:10.131Z
tags: ["korean","docker","basalt","muse-glimmer","local-llm","quantization","stq","dflash2","speculative-decoding","rtx-5070-ti"]
---

> [!NOTE]
> RTX 5070 Ti（VRAM 16GB）1枚で Muse Glimmer 1.5 30B を動かすために、推論エンジン、量子化、ドラフトモデル（drafter）を選んだ体験記である。16GB のカードで 30B の dense モデルを使いたい人や、ローカル LLM の韓国語生成が遅いと感じている人に向けて書いた。最終構成は Basalt v0.12.0、STQ 3.00、コンテキスト 256K、韓国語 DFlash2 パッチである。数値とバージョンはすべて 2026-12-31 時点のものである。

## 結果の要約

- ドラフトモデルに韓国語パッチを適用し、韓国語の生成速度が平均 86 t/s から 106 t/s へ23%向上
- 温度 0 では、パッチ前後の回答14件が1文字も違わず一致
- 242,777トークンの入力でも、会話の状態（KV キャッシュ）はすべて VRAM に残った
- 同じテストで、VRAM の空きは最小でも 888MiB

以前使っていた Ollama（IQ3_XXS）は、約14,000トークンの入力で 50.6 t/s だった。質問が異なり、言語別にも測っていないため、Basalt の数値と比べて何倍速いかは計算できない。

## テスト環境

| 項目 | 値 |
|---|---|
| GPU | RTX 5070 Ti 16GB、モニター接続なし |
| GPU の制限 | 最大 2,100MHz、250W |
| PCIe | 4.0 x4 |
| CPU / RAM | Ryzen 5 8500G / 30GB |
| OS / ドライバー | Ubuntu 24.04 / 580.196.07 |
| 用途 | ツールを使う個人用 AI エージェント、韓国語の要約と判定 |

発熱を抑えるため、GPU のクロックを制限している。Ollama ではこの制限によって生成速度が 58.4 t/s から 50.6 t/s へ13%下がった。制限のない 5070 Ti なら、以下の Basalt の数値より速くなる可能性がある。

## 用語

| 用語 | 意味 |
|---|---|
| dense モデル | 1トークンごとにすべての重みを読むモデル。重みが VRAM に収まらないと大幅に遅くなる |
| STQ | Basalt 専用ファイル（`.basalt`）で使う低ビットの量子化形式 |
| bpw | 重み1個あたりの平均ビット数 |
| KLD | 元のモデルと出力確率がどれだけ違うか。低いほど元のモデルに近い |
| DFlash2 | 続く複数のトークンを先に予測するドラフトモデル。本体のモデルが検証し、正しいものだけを採用する |

## Basalt を選んだ理由

[Basalt](https://github.com/jesdga95/basalt) は NVIDIA GPU 向けの推論サーバーで、OpenAI 互換と Anthropic 互換の API を備える。Ollama から移行した理由は2つある。

1. Glimmer 1.5 の DFlash2 ドラフトモデルを使える。STQ ファイルにはドラフトモデルも含まれている。
2. 16GB 向けの STQ ファイルが公開されている。本体のモデル、ドラフトモデル、画像入力、128K コンテキストがカード1枚に収まる。

GGUF ファイルはそのままでは使えない。Basalt が読めるのは `.basalt` ファイルだけで、2026-12-30 の時点では Glimmer のような dense モデルを GGUF から変換する機能がなかった。IQ3 のファイルを持っていても、STQ ファイルを新たにダウンロードする必要がある。

## 量子化の選択：STQ 3.00

元のモデルは重みだけで約 55GB あり、16GB のカードでは量子化が欠かせない。候補は IQ4_XS、STQ 3.50、STQ 3.00 だった。

### IQ4_XS を外した理由

Ollama を使っていたときに検討した。最も小さい IQ4_XS でも、GPU に置く重みは 13.5GB になる。画像モジュール約 2.2GB と KV キャッシュを加えると、64K コンテキストでも 16.9GB が必要になる。画像モジュールを CPU に移せば収まるが、画面キャプチャ1枚の処理が40秒を過ぎても終わらなかった。GPU では1.2秒だった。

### STQ 3.50 と 3.00 の比較

KLD と top-1 一致率は [Basalt の精度ドキュメント](https://github.com/jesdga95/basalt/blob/main/docs/precision/museglimmer.md)に載っている値で、自分では測っていない。

| 項目 | STQ 3.50 | STQ 3.00 | 公式 NVFP4 |
|---|---:|---:|---:|
| 平均 bpw | 3.59 | 3.09 | 約 4.5 |
| テキスト部分の重み | 11.93GiB | 10.47GiB | 14.59GiB |
| 全体の KLD | 0.035 | 0.064 | 0.049 |
| 元のモデルとの top-1 一致率 | 94.3% | 92.4% | 93.1% |
| ツール呼び出しの KLD | 0.008 | 0.014 | 0.011 |

品質の数値は STQ 3.50 のほうが良い。それでも 3.00 を選んだのは VRAM が足りないからである。長い会話と画像入力を併用するエージェントでは、わずかな KLD の差よりも VRAM の余裕のほうが必要だと判断した。

STQ 3.50 で 128K を最後まで埋めると、空きは約 0.15GiB しか残らない。これは 3.00 の測定値から計算した値で、3.50 は実際には動かしていない。

> [!WARNING]
> top-1 一致率は正答率ではない。元のモデルと同じトークンを1位に選んだ割合である。1.8ポイントの差は、誤答が1.8ポイント増えるという意味ではない。

## インストール

### イメージのビルド

Glimmer 用のコードだけを含めてビルドする。

```bash
git clone --depth 1 --branch v0.12.0 https://github.com/jesdga95/basalt src
docker buildx build --build-arg BASALT_MODELS=museglimmer \
  -t basalt:0.12.0-glimmer --load src
```

モデルは [STQ の配布リポジトリ](https://huggingface.co/florian862-art/Muse-Glimmer-1.5-30B-STQ-Basalt)から `Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt`（14.9GB）をダウンロードし、`models/` に置く。

### Basalt の設定

`data/basalt_config.json` に保存する。コンテナは uid 1000 で動くため、このユーザーに `data/` への書き込み権限が必要である。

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

| 設定 | 役割 |
|---|---|
| `kv: int8` | KV キャッシュを8ビットで保存する。公式ドキュメントによると KLD の増加は 0.0002 |
| `kv-resident: auto` | VRAM に収まらない KV だけを RAM に置く |
| `spec: 16` | DFlash2 を使う。一度に最大15トークンを予測する |
| `vision: dynamic` | 画像モジュールを RAM に置き、必要なときに GPU で使う |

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

`secrets/api_key` には、自分で作ったランダムなキーを保存する。`memlock` を無制限にするのは、コンテナの既定値が 8MB で、Basalt が固定（pinned）RAM を確保できないことがあるためである。

> [!WARNING]
> ドライバーが 580 の場合は `LD_LIBRARY_PATH` を確認する。v0.12.0 のイメージには 615 ドライバー用の互換 `libcuda` が含まれ、既定ではこちらが先に読み込まれる。NVIDIA は GeForce でのこの組み合わせをサポートしていない。上の値にすると、ホストのドライバーの `libcuda` を先に探す。

## コンテキストを 128K から 256K へ拡張

Glimmer 1.5 は KV キャッシュが小さいため、コンテキストを増やしても VRAM の増加は少なかった。`max-context` を `262144` に変えて再起動すると、約 0.7GiB のトークン埋め込みが RAM に移った。KV キャッシュはすべて VRAM に残った。

| 入力の長さ | 最初の読み込み時間 |
|---:|---:|
| 14,177トークン | 4.7秒 |
| 68,477トークン | 27.7秒 |
| 242,777トークン | 159秒 |

3つの入力すべてで、本文に隠した語句を見つけられた。短い質問の生成速度は 128K と 256K で同じだった。256K での VRAM 使用量は最大 14,952MiB だった。

計算では、384K からは KV キャッシュの一部が RAM にあふれる。PCIe が x4 の環境なので、256K にとどめた。

> [!WARNING]
> VRAM の余裕は、コンテキストを最後まで埋めて測る必要がある。KV キャッシュは会話が長くなるにつれて増える。128K の設定で 68K までしか埋めずに空きを 1.3GiB と判断したが、最後まで埋めた場合を計算すると約 0.9GiB だった。

## 韓国語 DFlash2 パッチ

### 韓国語が遅い理由

DFlash2 は、予測が当たった分だけ速くなる。標準のドラフトモデルは、英語やコードに比べて韓国語の予測が当たりにくい。パッチ前の平均は、同じサーバーで韓国語が 86 t/s、英語が 121 t/s、コードが 184 t/s だった。

[KO-DFlash2 パッチ](https://huggingface.co/bjh1004/Muse-Glimmer-1.5-KO-DFlash2-Basalt-Patch)は、ドラフトモデルを韓国語中心に学習し直した重みである。本体のモデルは変更しない。作者は、DGX Spark と v0.11.0 のローカルビルドで韓国語の散文が20〜24%速くなったと報告している。

### 適用手順

1. パッチのリポジトリから `muse-glimmer-1.5-ko-dflash2-v1.df2patch`（1.5GB）と `apply_basalt_ko_dflash2.py` を同じフォルダーにダウンロードする。
2. `SHA256SUMS.txt` の値と、ダウンロードしたファイルの `sha256sum` を比べる。
3. スクリプトの中身を読む。確認したバージョンは標準ライブラリだけを使い、ネットワークには接続しなかった。
4. ディスクに 15GB 以上の空きがあることを確認し、下のコマンドを実行する。この環境では66秒かかった。`integrity check PASSED` と表示されれば成功である。
5. 設定の `model` を新しいファイルのパスに変えて Basalt を再起動する。`alias` を変えなければ、クライアント側の変更は不要である。

```bash
python3 apply_basalt_ko_dflash2.py \
  --target models/Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt \
  --out models/Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50-KO-DFlash2.basalt
```

元のファイルは変更されない。元に戻すには、`model` を元のファイルのパスに変えて再起動する。

### 測定結果

14件の質問を、温度 0、最大600トークンの条件で、パッチの前後に2回ずつ実行した。速度は最初のトークンが出た後から測った。

| 種類 | パッチ前 | パッチ後 | 変化 |
|---|---:|---:|---:|
| 韓国語 8件 | 86 t/s | 106 t/s | +23% |
| 英語 3件 | 121 t/s | 121 t/s | 同じ |
| コード 3件 | 184 t/s | 178 t/s | -3% |

- 韓国語の質問ごとの向上幅は6%から44%
- コードの -3% は、パッチ前の2回の測定差（3.5%）より小さい
- ツール呼び出し、画像入力、68K の入力はパッチ後も正常に動作

答えが1〜2トークンの分類や判定では、ほとんど効果がない。先に予測するトークンがないためである。要約、翻訳、文章作成のように、韓国語を長く生成する作業に向いている。

[パッチ紹介記事のコメント](https://arca.live/b/alpaca/193477305)（韓国語）には、ほかの環境の結果もある。韓国語の散文は RTX 5090 Laptop で21%、RTX 3090 Ti では質問2件の合算で30%、RTX 5080 では10〜15%速くなったという。

## API を使うときの注意点

v0.12.0 で確認した動作である。

- `/v1/completions` は `logprobs` をエラーなしで無視する。確率が必要なら `/v1/chat/completions` を使う。
- Glimmer の推論は完全には無効にできない。`reasoning_effort: "none"` は `low` として扱われる。
- 短い判定の確率だけが必要なら `reasoning_budget_tokens: 1` を使う。1問あたり0.5秒で、`low` では3.1秒だった。
- モデル名が間違っていても 200 を返す。名前から設定ミスを見つけることはできない。
- 既定ではリクエストを1件ずつ処理する。長い入力を読んでいる間、ほかのリクエストは待つ。
- 再起動すると処理中のリクエストは切断される。再起動には約9秒かかった。

## VRAM 容量に応じた選択

自分で確認したのは 16GB と STQ 3.00 の組み合わせだけである。次の表は [Basalt のモデルドキュメント](https://github.com/jesdga95/basalt/blob/main/docs/models/museglimmer.md)の推奨構成である。

| ファイル | 推奨 GPU |
|---|---|
| STQ 3.50 | 24GB、または 16GB 2枚 |
| STQ 3.00 | 16GB（ドラフトモデル、画像、128K を含む） |
| STQ 2.50 | 12GB（テキスト、128K）、または 16GB（256K 以上） |
| STQ 2.00 | 12GB（ドラフトモデル、画像、128K を含む） |

16GB のカードなら、STQ 3.00 と 128K から始めることを勧める。コンテキストを最後まで埋めて VRAM の空きを確認してから、256K に増やす。韓国語を長く生成するなら KO-DFlash2 パッチを適用する。

## 確認していないこと

- STQ 3.00 と以前の IQ3_XXS の韓国語品質の差
- STQ 3.50 の速度と VRAM 使用量
- 同時処理数を2以上にしたときのスループット
- モニターを接続した GPU で 256K を埋めたときの安定性

## 参考資料

- [Basalt リポジトリ](https://github.com/jesdga95/basalt): github.com
- [Glimmer 1.5 STQ ファイル](https://huggingface.co/florian862-art/Muse-Glimmer-1.5-30B-STQ-Basalt): huggingface.co
- [KO-DFlash2 パッチ](https://huggingface.co/bjh1004/Muse-Glimmer-1.5-KO-DFlash2-Basalt-Patch): huggingface.co
- [KO-DFlash2 パッチの紹介と使用報告（韓国語）](https://arca.live/b/alpaca/193477305): arca.live

## 関連ページ

- [単純な RAG を超えて：ハイブリッド検索、リランク、GraphRAG、長いコンテキスト（韓国語）](/ko/dev/ai-agent/rag-pragmatic-playbook): dev/ai-agent/rag-pragmatic-playbook
