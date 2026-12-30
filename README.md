# 요우데브위키 | YOWU DEV WIKI

[wiki.yowu.dev](https://wiki.yowu.dev)를 Wiki.js에서 Astro와 GitHub Pages로 옮기는 저장소입니다.

## 실행

Node 24와 pnpm이 필요합니다.

```sh
pnpm install
pnpm dev       # 개발 서버
pnpm verify    # 타입 검사, 단위 테스트, 빌드
pnpm preview   # 빌드 결과를 GitHub Pages와 같은 주소 규칙으로 확인
pnpm test:ui   # 브라우저 테스트. CHROME_PATH에 Chrome 실행 파일 경로가 있어야 합니다
```

검색 색인은 `pnpm build`가 Astro 빌드 뒤에 `dist/pagefind`에 만듭니다. `pnpm dev`에는 색인이 없어 검색 창에 안내 문구만 나옵니다. 검색은 `pnpm build && pnpm preview`로 확인합니다.

검색 품질과 전송량은 빌드한 뒤 `pnpm search:report 코루틴을 샤드키 nginx`처럼 검색어를 붙여 잽니다. `--lang=en`으로 언어를 바꿉니다. 이 명령에도 `CHROME_PATH`가 필요합니다.

사이트 주소는 환경 변수 `SITE_URL`로 바꿉니다. 기본값은 `site.config.ts`에 있습니다.

진행 상황은 [Issues](https://github.com/uyu423/dev-wiki/issues)에서 관리합니다.
