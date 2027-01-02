---
title: "改用 AI 发文章后，我从 Wiki.js 迁到了 Astro"
description: "我停掉了在个人服务器上运行多年的 Wiki.js，改用 GitHub Pages 上的静态站点。做决定时，我权衡了一个人用的 wiki 需要保留哪些功能，以及维护服务器安全的负担。"
createdAt: 2027-01-02T10:18:36.139Z
updatedAt: 2027-01-02T10:18:36.139Z
tags: ["wikijs", "astro", "github-pages", "ai-agent", "migration"]
---


2027年1月2日，我停掉了 `wiki.yowu.dev` 上的 Wiki.js。这是我在个人服务器上自行运维了好几年的 wiki。现在这个地址上是一个用 Astro 构建的静态站点，由 GitHub Pages 托管。

Wiki.js 至今仍是一个有吸引力的开源 wiki。变的是我发文章的方式。这样一来，wiki 里我还在用的功能就所剩不多了。

## 将近 4 年后发布的 3.0

这个 wiki 上现存的 Wiki.js 文章中，最早的写于2022年12月1日。其中一篇是[自己生成 sitemap.xml 的方法](/ko/dev/Wiki-js/How-to-add-temporary-sitemap-xml-to-Wiki-js)（韩语），开头是这样写的：

> Wiki.js 3.0 预计会正式支持 sitemap 功能，因此这是一个临时使用的方法。

我所用的 2.x 在那之后没有大的变化。[3.0 正式版](https://js.wiki/blog/2026-wiki-js-3-release)于2026年11月1日发布。这个版本的后端和前端都是重新编写的，所以无法从 2.x 直接升级。需要用[官方迁移工具](https://docs.js.wiki/setup/upgrade)导出数据，全新安装 3.x，再在其中导入。

对我来说，这个迁移过程是一道门槛。我也看了新功能。3.0 加入了多站点管理、实时协作编辑和高可用部署。但这个 wiki 只有我一个人用，其中大部分功能我都用不上。

## 用得越来越少的编辑器

Wiki.js 的长处是可以直接在浏览器里写作的 Markdown 编辑器。它也有不方便的地方：输入韩语或直接粘贴图片时不好用。3.x 是否有所改善，我没有确认过。

不过，我用这个编辑器写文章的机会变少了。除了发在韩国写作平台 Brunch 上的文章，我的技术文章和笔记现在全部通过 AI 发布。2026年2月，我还做了一个 [MCP 服务器](/zh/dev/ai-agent/requarks-wiki-mcp)，让 AI 代理能够查找、撰写和修改 Wiki.js 里的文章。只计这个 wiki 上现存的韩语文章，写于2025年的有 5 篇，写于2026年的有 99 篇。

于是我决定放弃 Wiki.js 的编辑器和文章管理界面，自己做了一个只包含所需功能的站点。文章以 Markdown 文件的形式存放在 Git 仓库中，由 AI 读取仓库里的规则来撰写和检查。

## 放在个人服务器上的负担

使用 Wiki.js 需要服务器。几年来，这项工作一直由我的个人服务器承担。

随着 AI 让安全风险不断上升，这种部署方式开始让我感到有负担。虽然用 Docker 做了隔离，但一个能够创建、修改和删除文章的应用，就在我的个人服务器上对外开放着。改成静态站点后，登录界面和数据库都没有了。访问 wiki 的请求也不会再到达我的服务器。

用来手动修改文章的编辑器，我正在另外开发。我打算把它与 wiki 分开，只允许我自己访问。

## 历时三天的迁移

迁移工作我也交给了 AI。新仓库的第一次提交是在2026年12月31日，切换域名是在1月2日。旧 wiki 的 382 篇文档中迁移了 369 篇，并保留了最初的撰写日期和地址。没有迁移的 13 篇，其地址也做了处理，不会出现 404。切换域名时，[过了约 10 分钟才能通过 HTTPS 打开](/ko/dev/WAS/dev-domain-github-pages-certificate)（韩语）。

如今 AI 模型的性能提高了，迁移原有文章并不是很难。

## 名字保持不变

“YOWU DEV WIKI”这个名字暂时保留。这里大概会成为一个既是个人技术博客、又是 wiki 的网站。不过它延续的是原来的 `wiki.yowu.dev`，所以我没有改名。

我对 Wiki.js 原作者的赞助，自2027年1月2日起结束。3.0 发布才两个月我就离开了，但我依然希望 Wiki.js 发展顺利。

## 相关文章

- [requarks-wiki-mcp — Wiki.js MCP Server](/zh/dev/ai-agent/requarks-wiki-mcp)
- [.dev 域名要等 GitHub Pages 证书签发后才能打开](/ko/dev/WAS/dev-domain-github-pages-certificate)（韩语）
- [给 Wiki.js 临时添加 sitemap.xml](/ko/dev/Wiki-js/How-to-add-temporary-sitemap-xml-to-Wiki-js)（韩语）

## 参考

- [Wiki.js 3.0 Release](https://js.wiki/blog/2026-wiki-js-3-release): js.wiki
- [Upgrade from 2.x](https://docs.js.wiki/setup/upgrade): docs.js.wiki
- [uyu423/dev-wiki](https://github.com/uyu423/dev-wiki): 新站点的仓库
