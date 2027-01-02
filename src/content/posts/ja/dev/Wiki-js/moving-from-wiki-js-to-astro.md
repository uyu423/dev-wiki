---
title: "記事の投稿がAI経由になり、Wiki.jsからAstroに移った"
description: "数年間、個人サーバーで運用したWiki.jsを終了し、GitHub Pagesの静的サイトに移行した。一人で使うwikiに残す機能と、サーバーを守る負担を考えて決めた。"
createdAt: 2027-01-02T10:18:34.350Z
updatedAt: 2027-01-02T10:18:34.350Z
tags: ["wikijs", "astro", "github-pages", "ai-agent", "migration"]
---


2027年1月2日、`wiki.yowu.dev`で動かしていたWiki.jsを停止した。数年間、個人サーバーで自ら運用してきたwikiだ。いまこのURLにあるのはAstroで作った静的サイトで、ホスティングはGitHub Pagesが担っている。

Wiki.jsはいまも魅力的なオープンソースのwikiだ。変わったのは、私が記事を投稿する方法だ。その結果、wikiの機能で使うものはわずかになった。

## 4年近く経って登場した3.0

このwikiに残っているWiki.jsの記事で最も古いものは、2022年12月1日に書いた。その一つが[sitemap.xmlを自分で作る方法](/ko/dev/Wiki-js/How-to-add-temporary-sitemap-xml-to-Wiki-js)（韓国語）で、冒頭はこうなっている。

> Wiki.js 3.0でsitemap機能が正式にサポートされる予定のため、それまでの暫定的な方法である。

私が使っていた2.xは、その後大きく変わることはなかった。[3.0の正式版](https://js.wiki/blog/2026-wiki-js-3-release)は2026年11月1日にリリースされた。バックエンドとフロントエンドの両方を書き直したバージョンだ。そのため2.xからそのままアップグレードすることはできない。[公式の移行ツール](https://docs.js.wiki/setup/upgrade)でデータをエクスポートし、新規インストールした3.xにインポートする必要がある。

私にとっては、この移行の手間がハードルだった。新機能も調べた。複数サイトの運用、リアルタイム共同編集、高可用性構成が加わっている。しかし、このwikiを使うのは私一人だ。ほとんどは使わない機能だった。

## 出番が減ったエディター

Wiki.jsの強みは、ブラウザーでそのまま書けるMarkdownエディターだ。不便な点もあった。韓国語を入力するときや、画像を直接貼り付けるときには使いにくかった。3.xで改善されたかは確認していない。

ただ、このエディターで記事を書く機会は減った。韓国の文章投稿プラットフォームであるブランチ（Brunch）に載せる文章を除けば、技術記事もメモもすべてAIを通して投稿している。2026年2月には、AIエージェントがWiki.jsの記事を検索し、作成し、修正できるように[MCPサーバー](/ja/dev/ai-agent/requarks-wiki-mcp)も作った。このwikiに残っている韓国語の記事だけを数えると、2025年に書いたものが5本、2026年に書いたものが99本だ。

そこで、エディターと記事の管理画面は手放すことにした。必要な機能だけを入れたサイトを自分で作った。記事はMarkdownファイルとしてGitリポジトリに置き、AIがリポジトリのルールを読んで執筆し、チェックする。

## 個人サーバーに置く負担

Wiki.jsを使うにはサーバーが必要だ。数年間は私の個人サーバーがその役目を果たした。

AIによってセキュリティリスクが高まるにつれ、この構成が負担になってきた。Dockerで隔離していたとはいえ、記事の作成、修正、削除ができるアプリケーションが、個人サーバー上で外部に公開されていた。静的サイトに変えたことで、ログイン画面とデータベースはなくなった。wikiを閲覧するリクエストが私のサーバーに届くこともない。

## 3日かかった移行

移行作業もAIに任せた。新しいリポジトリの最初のコミットが2026年12月31日、ドメインを切り替えたのが1月2日だ。旧wikiの382件の文書のうち369件を移し、最初の作成日とURLを維持した。移さなかった13件のURLも404にならないように対応した。ドメインの切り替えでは、[HTTPSで開けるようになるまで約10分](/ko/dev/WAS/dev-domain-github-pages-certificate)（韓国語）かかった。

最近のAIモデルは性能が上がっていて、既存の記事を移す作業はそれほど難しくなかった。

## 名前はそのまま

「YOWU DEV WIKI」という名前は、ひとまず残す。ここは個人の技術ブログであり、wikiでもあるサイトになりそうだ。それでも、これまでの`wiki.yowu.dev`を引き継ぐ場所なので、名前は変えなかった。

Wiki.jsの原作者へのスポンサー支援は、2027年1月2日をもって終了する。3.0が出て2か月で離れることになったが、Wiki.jsがうまくいくことをいまも願っている。

## 関連記事

- [requarks-wiki-mcp — Wiki.js MCP Server](/ja/dev/ai-agent/requarks-wiki-mcp)
- [.devドメインはGitHub Pagesの証明書が発行されるまで開けない](/ko/dev/WAS/dev-domain-github-pages-certificate)（韓国語）
- [Wiki.jsに暫定的にsitemap.xmlを追加する](/ko/dev/Wiki-js/How-to-add-temporary-sitemap-xml-to-Wiki-js)（韓国語）

## 参考

- [Wiki.js 3.0 Release](https://js.wiki/blog/2026-wiki-js-3-release): js.wiki
- [Upgrade from 2.x](https://docs.js.wiki/setup/upgrade): docs.js.wiki
- [uyu423/dev-wiki](https://github.com/uyu423/dev-wiki): 新しいサイトのリポジトリ
