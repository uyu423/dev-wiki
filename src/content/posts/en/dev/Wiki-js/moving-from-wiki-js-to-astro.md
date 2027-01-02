---
title: "I publish through AI now, so I moved from Wiki.js to Astro"
description: "I shut down the Wiki.js I ran on my own server and moved to a static site on GitHub Pages, weighing what a one-person wiki needs against guarding a server."
createdAt: 2027-01-02T10:18:32.519Z
updatedAt: 2027-01-02T10:18:32.519Z
tags: ["wikijs", "astro", "github-pages", "ai-agent", "migration"]
---


On January 2, 2027, I took Wiki.js down from `wiki.yowu.dev`. It was a wiki I had run on my own server for several years. The address now serves a static site built with Astro and hosted on GitHub Pages.

Wiki.js is still an appealing open-source wiki. What changed is the way I publish. After that change, I was using only a few of the wiki's features.

## 3.0, almost four years later

The oldest Wiki.js posts left on this wiki date from December 1, 2022. One of them explains [how to build sitemap.xml yourself](/en/dev/Wiki-js/How-to-add-temporary-sitemap-xml-to-Wiki-js). It opens like this:

> Since Wiki.js 3.0 will officially support the sitemap function, this is a temporary method.

The 2.x line I was running did not change much after that. [The official 3.0 release](https://js.wiki/blog/2026-wiki-js-3-release) arrived on November 1, 2026. Both the backend and the frontend were rewritten for it. That means you can't upgrade from 2.x in place. You export your data with the [official migration tool](https://docs.js.wiki/setup/upgrade), install 3.x from scratch, and import the data there.

That migration was a hurdle for me. I also looked at the new features. 3.0 brings multiple sites, real-time collaborative editing, and high-availability setups. But I am the only one who uses this wiki. I would not use most of them.

## An editor I needed less

The strength of Wiki.js is its Markdown editor, which works right in the browser. It had some rough spots. It was hard to use when typing Korean or pasting images directly. I haven't checked whether 3.x is better at this.

In any case, I had fewer reasons to write in that editor. Apart from what I post on Brunch, a Korean writing platform, all my technical posts and notes now go in through AI. In February 2026, I also built an [MCP server](/en/dev/ai-agent/requarks-wiki-mcp) so that AI agents could find, write, and edit pages in Wiki.js. Counting only the Korean posts still on this wiki, 5 were written in 2025 and 99 in 2026.

So I decided to give up the Wiki.js editor and its page management screens. I built a site with only the features I need. Posts live as Markdown files in a Git repository. AI reads the repository's rules, then writes and checks the posts.

## The burden of running it on my own server

Wiki.js needs a server. For several years, my own server did that job.

As AI raised security risks, this setup started to weigh on me. Wiki.js was isolated with Docker. Still, an application that could create, edit, and delete posts was running on my own server and open to the outside. Moving to a static site removed the login screen and the database. Requests to read the wiki no longer reach my server at all.

I am building a separate editor for working on posts by hand. I plan to keep it apart from the wiki and accessible only to me.

## A three-day migration

I handed the migration to AI as well. The first commit in the new repository was on December 31, 2026, and I switched the domain on January 2. Of the 382 pages on the old wiki, 369 moved over with their original creation dates and addresses. I also made sure that the addresses of the 13 pages left behind don't return a 404. After the domain switch, it took [about 10 minutes for the site to open over HTTPS](/ko/dev/WAS/dev-domain-github-pages-certificate) (in Korean).

AI models these days are good enough that moving the existing posts was not very hard.

## The name stays

For now, I'm keeping the name YOWU DEV WIKI. This site will probably end up as both a personal tech blog and a wiki. Even so, it carries on from the old `wiki.yowu.dev`, so I didn't rename it.

As of January 2, 2027, I'm ending my sponsorship of the original author of Wiki.js. I'm leaving just two months after 3.0 came out, but I still wish Wiki.js well.

## Related posts

- [requarks-wiki-mcp — Wiki.js MCP Server](/en/dev/ai-agent/requarks-wiki-mcp)
- [.dev domains don't open until GitHub Pages issues the certificate](/ko/dev/WAS/dev-domain-github-pages-certificate) (in Korean)
- [Adding a temporary sitemap.xml to Wiki.js 2.x](/en/dev/Wiki-js/How-to-add-temporary-sitemap-xml-to-Wiki-js)

## References

- [Wiki.js 3.0 Release](https://js.wiki/blog/2026-wiki-js-3-release): js.wiki
- [Upgrade from 2.x](https://docs.js.wiki/setup/upgrade): docs.js.wiki
- [uyu423/dev-wiki](https://github.com/uyu423/dev-wiki): the repository of the new site
