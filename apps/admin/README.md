# 위키 어드민

브라우저에서 글을 쓰고 GitHub PR로 저장하고 번역해서 게시합니다. 위키 배포에는 들어가지 않습니다. 화면은 1개의 빌드이고 여는 방법에 따라 기능이 다릅니다.

| 여는 방법 | 할 수 있는 일 |
|---|---|
| [서버](#서버)로 연다 | 글 목록, 편집, AI 도움, 저장과 번역, PR과 게시 |
| 정적 파일로 연다 | 편집기와 미리보기. 글은 그 브라우저에만 저장한다. GitHub에 저장하는 버튼과 AI는 나오지 않는다 |

서버가 `index.html`에 넣는 `<meta name="admin-server">`로 둘을 구분합니다(`src/main.tsx`).

## 실행

저장소 최상위에서 `pnpm install`을 한 뒤 이 폴더에서 실행합니다.

```sh
pnpm demo       # http://127.0.0.1:4410 가짜 GitHub과 가짜 모델로 어드민 전체를 연다. PORT로 포트를 바꾼다
pnpm build      # dist/에 빌드. 글 목록, 예시 글, 글꼴도 이때 저장소에서 가져온다
pnpm preview    # http://127.0.0.1:4329/wiki-editor/ 서버 없는 편집기
pnpm preview --host=0.0.0.0 --port=4329  # 같은 네트워크의 다른 컴퓨터에서 열 때
pnpm dev        # 서버 없는 편집기를 고치면서 볼 때
```

`demo`는 이 저장소의 글을 복사해서 씁니다. 실제 GitHub과 모델에는 연결하지 않고 끝내면 저장한 내용이 모두 사라집니다. 첫 스페인어 번역은 일부러 실패하고, 본문에 `검사 실패`라고 쓴 글은 PR 검사에 실패합니다.

상대 경로로 빌드하므로 `dist/`를 어느 하위 경로에 두어도 편집기가 열립니다.

## 검사

`test:ui`, `test:admin`, `parity`, `measure`, `shots`는 `pnpm build` 뒤에 실행하고 `CHROME_PATH`가 필요합니다. `test:ui`와 `test:admin`은 Chrome을 여러 개 띄우므로 동시에 실행하지 않습니다. 시간이 모자라 실패하는 검사가 나옵니다.

| 명령 | 하는 일 |
|---|---|
| `pnpm check`, `pnpm test` | 타입 검사, 단위 검사와 서버 검사. 서버 검사는 가짜 GitHub과 가짜 Cloudflare Access에 HTTP로 요청한다 |
| `pnpm test:admin` | 가짜 GitHub, Access, 모델을 붙인 서버로 새 글부터 게시까지와 문제 상황을 Chrome에서 검사. 이름 일부를 붙이면 그 검사만 실행 |
| `pnpm shots:admin` | 어드민의 모든 화면을 3개 너비와 2개 테마로 `tmp/admin`에 저장. 대비, 가로 넘침, 버튼 크기도 잰다 |
| `pnpm measure:admin` | 저장소의 실제 글로 목록, 검색, 긴 글 입력에 걸린 시간 |
| `pnpm test:screens` | 서버 뒤에 둔 편집기를 Chrome으로 열어 로그인, 미리보기, 저장, 로그아웃을 검사. `pnpm build`와 `CHROME_PATH`가 필요하다 |
| `pnpm test:bundle` | 빌드한 서버를 임시 폴더에만 쓸 수 있는 권한으로 실행해 검사. `pnpm build`와 `pnpm build:server`를 먼저 한다 |
| `pnpm test:ui` | 보안, 한국어 입력, 줄 번호, 문법 색, 경로 고르기, 이미지, 단축키, 저장, 키보드, 대비를 Chrome에서 검사. 이름 일부를 붙이면 그 검사만 실행 |
| `pnpm parity` | 모든 글의 미리보기 HTML과 예시 글의 모양을 위키 빌드와 비교. 최상위에서 `pnpm build`를 먼저 한다 |
| `pnpm measure` | 입력과 미리보기에 걸린 시간, 처음 여는 데 받는 용량 |
| `pnpm shots` | `tmp/shots`에 화면 저장 |
| `node scripts/dist-hashes.ts write 이름.json` | 위키 빌드의 해시 기록. `compare 이름.json`은 지금 빌드와 비교한다 |

## 구조

| 위치 | 내용 |
|---|---|
| `src/editor/` | CodeMirror 설정, 문법 색과 코드 언어, `/` 메뉴, 넣기, 한국어 조합 처리 |
| `src/preview/` | Web Worker 변환, 격리한 iframe, 스크롤 맞춤 |
| `src/post/` | 글 파일 읽고 쓰기, 임시 저장, 이미지 줄이기, 입력 안내 |
| `src/ui/` | 어드민과 서버 없는 편집기가 함께 쓰는 화면 |
| `src/App.tsx`, `src/app.css` | 서버 없는 편집기와 공통 스타일 |
| `src/admin/`, `src/admin.css` | 어드민. 서버로 열었을 때만 받는다 |
| `server/` | 서버. 화면과 함께 쓰는 타입은 `server/api.ts` |
| `server/ai/` | 번역, 추천, 초안, 다듬기 함수. [server/ai/README.md](server/ai/README.md) |
| `tests/admin/` | 어드민의 브라우저 검사, 측정, 데모. `stage.ts`가 가짜 GitHub과 모델을 붙인 서버를 만든다 |
| `scripts/prepare.ts` | 위키에서 글꼴, 이미지, 글 목록을 가져와 `.generated/`에 쓴다 |

## 어드민 화면

| 주소 | 화면 | 파일 |
|---|---|---|
| `#posts` | 글 목록과 하던 일 | `Posts.tsx` |
| `#new`, `#draft/<id>`, `#edit/<언어>/<경로>` | 편집, AI 도움, 차이, 겹친 곳 | `Edit.tsx`, `Editor.tsx`, `AiPane.tsx`, `Diff.tsx` |
| 편집 화면의 창 | 저장과 번역할 언어 | `SaveDialog.tsx` |
| `#pull/<번호>`, `#translating/<작업 id>` | 번역, 검사, 게시 | `Pull.tsx`, `Review.tsx` |

- **초안**: 글마다 하나씩 브라우저의 `localStorage`에 저장합니다(`drafts.ts`). 서버 없는 편집기에서 쓰던 초안 1개는 같은 주소에서 처음 열 때 옮깁니다. 저장하지 못하면 화면에 알립니다.
- **AI의 답**: 본문에 바로 넣지 않습니다. 고르거나 차이를 본 뒤 적용하고 되돌릴 수 있습니다. 기다리는 동안 본문이 바뀌었으면 적용하기 전에 알립니다.
- **다른 곳에서 바뀐 글**: 글을 연 때, 내 글, GitHub의 글을 비교해 겹치지 않은 곳은 합치고 겹친 곳은 고르게 합니다(`merge.ts`).
- **게시**: 화면에 보인 커밋을 지정해 병합합니다. 그 뒤에 커밋이 더해졌으면 서버가 거절합니다.
- **글자로만 그리기**: 글, AI의 답, GitHub에서 온 값은 React의 글자로만 넣습니다. `dangerouslySetInnerHTML`을 쓰지 않습니다. HTML은 격리된 미리보기 iframe에서만 만듭니다.

## 경로 칸

- 폴더를 단계별로 고르거나 직접 씁니다. `dev/Mon`처럼 치는 동안에는 마지막 부분으로 `dev` 아래의 폴더를 찾고, 맞는 폴더가 없으면 파일 이름으로 봅니다. 폴더 이름과 `src/data/categories.ts`의 한국어, 영어 이름으로 찾습니다.
- 글 수는 하위 폴더의 글을 더한 값이고 번역은 원문과 함께 1개로 셉니다.
- `PathPicker`는 값을 갖고 있지 않습니다. 밖에서 `value`를 바꾸면 단계와 목록이 따라갑니다.

## 위키에서 불러 쓰는 파일

markdown 변환은 `@dev-wiki/markdown` 패키지로 씁니다. 아래는 위키가 주인이라 패키지로 옮기지 않고 상대 경로로 읽는 파일입니다. 옮기거나 내보내는 이름을 바꾸면 편집기도 고쳐야 합니다.

| 파일 | 쓰는 곳 |
|---|---|
| `src/lib/markdown.ts` | 미리보기 변환. 위키의 언어, 문구, 주소를 패키지에 넣는다 |
| `src/i18n/langs.ts`, `src/i18n/ui.ts` | 언어 목록과 이름, 미리보기 버튼의 문구 |
| `src/data/categories.ts`, `src/data/image-sizes.json` | 분류 이름, 외부 이미지의 크기 |
| `src/lib/site-index.ts`, `src/lib/text.ts`, `src/lib/urls.ts` | 폴더 계산, 읽는 시간, 글 주소 |
| `src/lib/fonts.ts`, `src/styles/code-font.css`, `src/assets/fonts/wikimono/` | `scripts/prepare.ts`가 가져오는 글꼴 |
| `src/styles/`의 `base`, `categories`, `layout`, `list`, `markdown`, `narrow`, `post`, `profile`, `tokens` | 미리보기의 스타일. `base`와 `tokens`는 편집기 화면에도 쓴다 |
| `src/scripts/mermaid.ts` | 도표 |
| `site.config.ts` | 위키의 실제 주소 |
| `scripts/authoring/repo.ts`, `scripts/authoring/text-rules.ts`, `scripts/serve.ts` | 글 읽기, 태그와 길이 기준, `pnpm preview` |
| `src/content/posts/`, `public/files/`, `public/logo-mark.svg` | 글 목록, 예시 글, 이미지 |
| `scripts/authoring/`의 `check`, `new`, `touch`, `secrets`, `markdown`, `repo` | 서버가 저장할 글을 쓰고 검사한다 |
| `tests/ui/audit.ts`, `tests/fixtures/posts/` | 검사에서만 |

서버 빌드는 위 파일을 `dist-server/`에 함께 넣습니다. 글 검사 규칙이나 분류, 주소 이동(`src/data/redirects.ts`)을 바꾸면 이미지를 다시 만들어 배포해야 서버에도 적용됩니다.

`src/preview/frame/wide.ts`는 넓은 코드와 표를 처리하는 코드로 위키의 `src/scripts/post.ts`와 겹칩니다. `post.ts`는 불러오는 순간 페이지 전체에서 실행되어 그대로 쓸 수 없습니다. 공통 부분을 별도 파일로 나누면 위키의 글 페이지 스크립트 내용과 파일 이름이 바뀌므로 합치지 않았습니다. 한쪽의 `markEdge`를 고치면 다른 쪽도 고칩니다.

## 서버

GitHub App으로 로그인한 위키 주인의 권한으로 글을 읽고 저장합니다. DB는 없고 로그인 정보는 메모리에만 둡니다. 서버를 다시 켜면 다시 로그인합니다.

### 설정

| 환경 변수 | 값 |
|---|---|
| `ADMIN_ORIGIN` | 브라우저에서 여는 주소. `https://`로 시작하고 끝에 `/`가 없다 |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub App의 client ID와 secret |
| `ACCESS_TEAM_DOMAIN` | Cloudflare Access의 팀 도메인. `<팀>.cloudflareaccess.com` |
| `ACCESS_AUD` | Access 애플리케이션의 AUD 태그 |
| `BASALT_URL`, `BASALT_API_KEY` | 언어 모델의 주소와 키. 둘 다 없으면 AI만 꺼진 채 동작하고 하나만 있으면 서버가 켜지지 않는다. [server/ai/README.md](server/ai/README.md) |
| `HOST`, `PORT` | 기본값은 `127.0.0.1`, `8080`. 이미지에서는 `0.0.0.0`, `8080` |
| `ACCESS_DISABLED` | `1`이면 Access를 검사하지 않는다. 개발용이며 `HOST`가 `127.0.0.1`이고 `ADMIN_ORIGIN`이 `http://127.0.0.1:<포트>`일 때만 켜진다 |

`GITHUB_CLIENT_SECRET_FILE`처럼 이름 뒤에 `_FILE`을 붙이면 그 경로의 파일에서 값을 읽습니다. `BASALT_*`는 환경 변수로만 받고, 서버는 모델을 만든 뒤 `BASALT_API_KEY`를 자신의 환경에서 지웁니다. 값이 없거나 형식이 틀리면 서버는 설정 이름을 출력하고 끝납니다. 로그인할 수 있는 계정의 번호와 저장소 이름은 `server/config.ts`의 상수입니다.

GitHub App에는 아래 설정이 필요합니다.

- 콜백 주소: `<ADMIN_ORIGIN>/auth/callback`
- 사용자 토큰 만료(Expire user authorization tokens): 켬
- 저장소 권한: Contents 쓰기, Pull requests 쓰기, Checks 읽기

Access 쿠키의 `SameSite`는 `None`으로 둡니다. 미리보기 iframe은 출처가 없어서 `Lax`나 `Strict`이면 iframe의 스크립트와 이미지 요청에 쿠키가 붙지 않습니다.

### 실행

개발할 때는 `pnpm build`로 화면을 만든 뒤 `ACCESS_DISABLED=1`과 나머지 값을 넣어 `pnpm server`를 실행합니다.

배포할 이미지는 `compose.yaml`이 저장소에서 만듭니다. Portainer에서는 이 저장소의 Git 스택으로 등록하고 환경 변수는 스택에 넣습니다.

```sh
docker compose -f apps/admin/compose.yaml --env-file <git에 없는 파일> up -d --build
```

`compose.yaml`에 넣을 값은 위의 `ADMIN_ORIGIN`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `ACCESS_*`, `BASALT_*`와 아래 변수입니다. 비밀값도 환경 변수로 넣습니다.

| 변수 | 값 |
|---|---|
| `ADMIN_IMAGE` | 이미지 이름과 태그. 기본값은 `dev-wiki-admin:local` |
| `ADMIN_PORT` | 호스트의 nginx가 접속할 `127.0.0.1`의 포트. 밖으로는 열지 않는다 |
| `ADMIN_NETWORK` | 언어 모델이 있는 docker 네트워크 |
| `ADMIN_MEMORY`, `ADMIN_PIDS`, `ADMIN_CPUS`, `ADMIN_TMP_SIZE` | 제한. 기본값은 `1g`, `100`, `2`, `64m` |

### 앞단의 nginx

요청은 Cloudflare Access와 호스트의 nginx를 거쳐 옵니다. nginx에는 아래 설정이 필요합니다.

- `Host`를 그대로 넘긴다. 다르면 서버가 거절한다. `Cf-Access-Jwt-Assertion`도 지우지 않는다
- 본문은 24MB까지 받는다
- 접근 로그에 query를 남기지 않는다. `/auth/callback`의 query에는 로그인 코드가 있다
- 보안 헤더와 CSP를 더하지 않는다. 서버가 보낸다

### API

요청과 응답의 타입, 오류 코드는 `server/api.ts`에 있습니다.

| 주소 | 하는 일 |
|---|---|
| `GET /healthz` | 상태 검사. 같은 컨테이너에서 부를 때만 Access 토큰 없이 답한다 |
| `GET /auth/login`, `GET /auth/callback` | GitHub 로그인 |
| `POST /auth/logout` | 세션을 지우고 GitHub 토큰을 취소한다 |
| `GET /api/session` | 로그인한 이름, CSRF 값, 로그인이 끝나는 때 |
| `GET /api/posts` | `main`의 글 목록과 기준 커밋 |
| `GET /api/post?path=&pull=` | 글 하나의 모든 언어와 기준 커밋 |
| `POST /api/saves` | 글과 이미지를 한 커밋으로 저장하고 PR을 만들거나 있는 PR에 더한다 |
| `GET /api/pulls`, `GET /api/pulls/:number` | 열린 어드민 PR, PR 하나의 검사와 배포 상태 |
| `POST /api/pulls/:number/publish` | 검사를 통과한 커밋을 지정해 병합한다. `main`에 병합되므로 위키가 배포된다 |
| `POST /api/ai/titles`, `/api/ai/place`, `/api/ai/draft`, `/api/ai/refine` | 제목과 부제목, 경로와 태그, 초안, 다듬기. 작업을 만들고 바로 답한다 |
| `POST /api/translations` | 번역을 시작한다. 끝나면 PR에 한 커밋으로 더한다 |
| `GET /api/jobs`, `GET /api/jobs/:id?after=` | 내 번역 작업의 목록, 작업 하나의 상태와 결과 |
| `POST /api/jobs/:id/cancel`, `POST /api/jobs/:id/choose` | 작업을 그만둔다, 번역에서 고른 것을 보낸다 |

상태를 바꾸는 요청에는 `X-CSRF-Token` 헤더와 JSON 본문이 필요합니다.

- **충돌**: 저장할 때 글을 연 커밋을 `base`로 보냅니다. 그 뒤에 같은 글이 바뀌었으면 서버는 저장하지 않고 `conflict`와 상대의 글을 보냅니다.
- **날짜**: `createdAt`과 `updatedAt`은 서버가 `post:new`, `post:touch`와 같은 코드로 넣습니다.
- **글 검사**: GitHub에 보내기 전에 `post:check`의 규칙으로 검사합니다. 비밀값으로 의심된 곳은 응답의 `id`를 `accepted`로 다시 보내면 저장합니다. 이때 글에 `post-check-allow` 주석이 들어갑니다.
- **배포 상태**: 병합한 커밋의 check run으로 판단합니다. Actions 권한이 없어 배포를 다시 실행할 수는 없습니다.
- **오래 걸리는 작업**: 화면이 `GET /api/jobs/:id?after=<version>`을 반복해서 부릅니다. 새 소식이 없으면 서버는 20초까지 기다렸다가 답합니다. 작업은 만든 세션만 보고 취소할 수 있고 다른 세션에는 `not_found`로 답합니다. 동시에 6개까지 실행하고 끝난 작업은 60분 동안 보관합니다. 메모리에만 두므로 서버를 다시 켜면 사라집니다.
- **번역**: 한국어 글의 PR이 먼저 생기고 번역은 모두 끝난 뒤 한 커밋으로 더합니다. 창을 닫아도 계속됩니다. 실패한 언어나 사람이 고친 번역이 있으면 커밋하지 않고 선택을 기다립니다. 빼고 저장하거나 그 언어만 다시 번역합니다. 커밋 메시지에 [번역 기록](server/ai/README.md#사람이-고친-절)을 넣습니다.
- **요청 수**: 화면 파일은 1분에 3,000개, 그 밖의 요청은 300개까지 받습니다. 상태를 바꾸는 요청은 1분에 30개, 로그인은 10분에 20개입니다.

### 서버를 고칠 때

- 새 주소는 `server/app.ts`의 `#api()`에 추가합니다. 그래야 Access, 세션, `Origin`, CSRF, 요청 수 검사를 거칩니다.
- 쓸 수 있는 경로는 `server/paths.ts`의 허용 목록으로 정합니다.
- 로그에는 `server/log.ts`에 정한 필드만 씁니다. GitHub이 보낸 오류 원문은 로그와 응답에 넣지 않습니다.
- `import.meta.main`으로 스스로 실행되는 파일은 불러오지 않습니다. 빌드하면 서버와 한 파일이 됩니다.

### 의존성

빌드한 서버에 필요한 패키지는 이미지를 다시 만드는 `sharp`(Apache-2.0)와 여기에 딸린 패키지입니다. 그중 libvips는 LGPL-3.0-or-later입니다.

## 문법 색

색은 `src/app.css`의 `--syn-*`, 적용하는 곳은 `src/editor/highlight.ts`입니다. 색조는 미리보기의 코드 테마(`packages/markdown/src/rehype-wiki.ts`의 `THEMES`)에 맞췄습니다. 본문 글자에는 색을 쓰지 않습니다.

| 토큰 | markdown | 코드 |
|---|---|---|
| `--syn-blue` | 제목 | 문자열, 숫자, 상수 |
| `--syn-purple` | 링크 글자, 이미지, 각주 | 함수, 명령 |
| `--syn-orange` | 줄 앞의 기호: 목록, 할 일, 인용 | 타입, 애너테이션, 셸 변수 |
| `--syn-green` | markdown이 아닌 것: HTML 태그, 수식, 코드의 언어 이름 | 태그, JSON과 YAML의 키, 추가한 행 |
| `--syn-red` | | 키워드, 삭제한 행 |
| `--syn-grey` | 주소, 주석, 나머지 기호 | 주석 |

- 알림 5개는 위키의 `--note`, `--tip`, `--important`, `--warning`, `--caution`을 씁니다.
- 제목 단계는 `#`의 수와 밑줄(1단계 두 줄, 2단계 굵게, 3단계 가늘게, 4단계부터 없음)로 구분합니다. 글자 크기를 바꾸면 줄 높이가 달라져 줄 번호와 스크롤 맞춤이 어긋납니다.
- 색이나 바탕을 바꾸면 `pnpm test:ui highlight`로 대비를 확인합니다. 모든 색을 모든 바탕(편집기, 코드, 인라인 코드, 선택 영역, 찾은 글자) 위에서 재고 4.5:1보다 낮으면 실패합니다.

### 코드의 언어

`src/editor/languages.ts`에 있는 언어만 강조합니다. bash, java, kotlin, python, mermaid, json, javascript, typescript, tsx, yaml, nginx, xml, sql, dockerfile, diff, c, cpp, html, css와 줄인 이름(`sh`, `kt`, `py`, `js`, `ts`, `yml` 등)입니다. `text`와 목록에 없는 언어는 그대로 둡니다.

- `@codemirror/language-data` 대신 직접 골랐습니다. `language-data`는 언어가 100개가 넘어 빌드 파일이 그만큼 늘고, mermaid가 없습니다. 이름의 일부만 같아도 언어로 보는 CodeMirror의 검색도 쓰지 않습니다.
- 언어 파일은 글에 그 언어가 나올 때 받습니다. javascript, typescript, html, css는 `@codemirror/lang-markdown`이 글 속 HTML을 읽는 데 쓰므로 처음부터 들어 있습니다.
- `@codemirror/lang-*`, `@codemirror/legacy-modes`, `@lezer/*`는 모두 MIT 라이선스입니다. mermaid는 `src/editor/mermaid.ts`에 직접 만들었습니다.

## 꼭 지킬 것

- 변환은 `packages/markdown`과 위키의 `src/lib/markdown.ts`를, 스타일과 도표는 `src/styles`, `src/scripts/mermaid.ts`를 불러 씁니다. 복사하지 않습니다.
- 미리보기 iframe에 `allow-same-origin`을 넣지 않습니다. 글 속 HTML이 편집기와 저장한 글에 닿게 됩니다.
- 글을 바꾸는 기능은 `whenSettled()`를 거칩니다. 한글을 조합하는 중에 문서를 바꾸면 글자가 깨집니다.
- HTTPS가 아닌 주소에서도 열리므로 `navigator.clipboard`, `crypto.randomUUID`처럼 보안 컨텍스트가 필요한 API를 쓰지 않습니다.
