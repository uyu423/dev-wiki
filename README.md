# 요우데브위키 | YOWU DEV WIKI

[wiki.yowu.dev](https://wiki.yowu.dev)를 Wiki.js에서 Astro와 GitHub Pages로 옮기는 저장소입니다.

## 실행

Node 24와 pnpm이 필요합니다.

```sh
pnpm install
pnpm dev       # 개발 서버
pnpm verify    # 타입 검사, 단위 테스트, 빌드, 빌드 결과 검사
pnpm test:production  # 실제 글을 wiki.yowu.dev 주소로 빌드해 tmp/production에서 검사
pnpm preview   # 빌드 결과를 GitHub Pages와 같은 주소 규칙으로 확인
pnpm test:ui   # 브라우저 테스트. CHROME_PATH에 Chrome 실행 파일 경로가 있어야 합니다
```

검색 색인은 `pnpm build`가 Astro 빌드 뒤에 `dist/pagefind`에 만듭니다. `pnpm dev`에는 색인이 없어 검색 창에 안내 문구만 나옵니다. 검색은 `pnpm build && pnpm preview`로 확인합니다.

검색 품질과 전송량은 빌드한 뒤 `pnpm search:report 코루틴을 샤드키 nginx`처럼 검색어를 붙여 잽니다. `--lang=en`으로 언어를 바꿉니다. 이 명령에도 `CHROME_PATH`가 필요합니다.

사이트 주소는 환경 변수 `SITE_URL`로 바꿉니다. 기본값은 `site.config.ts`에 있습니다.

## 글 쓰기

AI 에이전트에게 이 저장소에서 "위키에 …에 관한 글을 추가해줘"라고 말하면 됩니다. Claude Code는 `wiki-post` skill을 자동으로 쓰고, 다른 에이전트는 [AGENTS.md](AGENTS.md)를 따라 같은 문서를 읽습니다. 형식과 문체는 [docs/WRITING.md](docs/WRITING.md)에 있습니다.

| 명령 | 하는 일 |
|---|---|
| `pnpm post:find <검색어>` | 글 찾기. `--related <경로>`는 링크할 만한 글을 찾는다 |
| `pnpm post:new <경로> --title … --description …` | 새 글이나 번역 파일 만들기 |
| `pnpm post:image <그림> <이름>` | 캡처나 사진을 글에 넣을 크기로 줄이고 가릴 곳을 덮기 |
| `pnpm post:touch <경로>` | 수정일을 지금으로 바꾸기 |
| `pnpm post:check` | 바꾼 글의 형식, 링크, 이미지, 비밀값 검사 |
| `pnpm post:translations` | 원문보다 오래됐거나 원문과 다른 번역 찾기 |
| `pnpm images:sizes` | 외부 이미지의 크기를 `src/data/image-sizes.json`에 기록. 외부 이미지를 새로 넣은 뒤 실행하고 바뀐 파일을 함께 커밋한다. 빌드는 이 파일만 읽고 네트워크를 쓰지 않는다. `--refresh`는 모두 다시 확인한다 |
| `pnpm links:check` | 글의 바깥 링크와 이미지 검사. `--report <파일>.md`는 보고서를 쓰고, `--limit <수>`나 경로로 일부만 검사한다 |

바깥 링크는 `links.yml` workflow가 매달 1일에 검사해 이슈 하나에 결과를 씁니다. 죽은 링크가 없으면 이슈를 닫습니다. 배포와는 관계가 없습니다.

## 주소와 검색 노출

- 글을 지우거나 옮기면 `src/data/redirects.ts`에 이전 주소와 새 주소를 한 줄 추가합니다.
- `tests/data/old-addresses.txt`는 옛 위키의 주소 목록입니다. 하나라도 응답하지 않으면 `pnpm verify`가 실패합니다. 앞에 `?`가 붙은 주소는 글이 아직 없다는 표시이며, 글을 추가하면 `?`를 지워야 합니다.
- `/sitemap.xml`은 Search Console에 제출한 주소라 바꾸지 않습니다.
- Google Analytics와 Naver 사이트 확인 태그는 `wiki.yowu.dev`용 빌드에만 들어갑니다.
- AI가 읽을 수 있게 글 주소에 `.md`를 붙이면 markdown 원문이 나오고, 글 목록은 `/llms.txt`에 있습니다.

markdown 변환은 위키와 글 편집기가 함께 쓰는 `packages/markdown`에 있습니다. 글을 쓰고 게시하는 어드민은 [apps/admin](apps/admin/README.md)에 있습니다. 위키와 따로 빌드하고 위키 배포에 들어가지 않습니다.

디자인 규칙은 [docs/DESIGN.md](docs/DESIGN.md)에 있습니다. 진행 상황은 [Issues](https://github.com/uyu423/dev-wiki/issues)에서 관리합니다.
