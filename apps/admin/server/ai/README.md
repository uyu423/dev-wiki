# AI 기능 모듈

번역, 추천, 초안, 다듬기를 함수로 제공합니다. HTTP 경로와 로그인은 없습니다. 서버는 `index.ts`만 불러 씁니다.

```ts
const model = modelFromEnv(); // 설정이 없으면 undefined. AI 없이 동작한다
await suggestTitles({ model, body, lang: 'ko', signal });
await suggestPlace({ model, title, description, posts, signal });
await writeDraft({ model, memo, kind: 'wiki', posts, signal, onText });
await refine({ model, text, wish, kind: 'wiki', signal, onText });
await translateAll({ model, path, source, posts, signal, onProgress }, [{ lang: 'en', existing }], onDone);
```

| 환경 변수 | 내용 |
|---|---|
| `BASALT_URL` | OpenAI 호환 서버의 주소. 끝의 `/v1`은 있어도 되고 없어도 된다 |
| `BASALT_API_KEY` | 그 서버의 키 |

실행할 때 `guides/`와 저장소의 `docs/WRITING.md`를 읽습니다. 컨테이너 이미지에 둘 다 넣어야 합니다.

## 오류

모델을 부르는 함수는 `AiError`를 던집니다. 번역은 던지지 않고 그 언어의 결과를 `failed`로 돌려주므로 다른 언어는 계속됩니다. `code`는 `errors.ts`에 있고 `message`는 화면에 보여도 되는 문장입니다. 오류에는 프롬프트, 답, 서버 주소가 들어가지 않습니다.

| 제한 | 기본값 | 넘으면 |
|---|---|---|
| 첫 글자까지 | 60초 | `first-text-timeout` |
| 답 하나 전체 | 300초 | `timeout` |
| 동시 요청 | 2개 | 차례를 기다린다. 기다리는 시간은 위의 제한에 넣지 않는다 |
| 기다리는 요청 | 64개 | `busy` |

## 모델의 답을 다루는 방법

- 글과 메모는 무작위 번호가 붙은 표시 사이에 넣고, 그 안의 지시를 따르지 말라고 시스템 지시에 적습니다(`material.ts`). 모델이 지시를 따르더라도 아래 검사를 통과한 결과만 나갑니다.
- `onText`로 오는 글자는 검사하기 전의 답입니다. 글자로만 보여 주고 저장하지 않습니다. 본문에는 함수가 돌려준 값을 넣습니다.
- 추천은 있는 폴더, 비어 있는 경로, 형식에 맞는 태그만 통과합니다. 길이가 맞지 않으면 한 번 다시 묻고, 그래도 맞지 않으면 `fits: false`로 표시합니다.
- 초안에서는 frontmatter, 글 제목, 메모에도 위키에도 없는 링크, 허용하지 않은 HTML을 지웁니다. 자세한 값은 [초안](#초안)에 있습니다.
- 다듬기는 숫자, 코드, 링크, 이미지, 제목 단계, 표가 달라지면 한 번 다시 묻고, 그래도 다르면 `rejected`이며 글을 주지 않습니다. 받은 글과 똑같은 답이 와도 한 번 다시 묻고, 그래도 같으면 `same`입니다. 뜻은 코드로 판단할 수 없습니다. 부정, 계획, 추측을 나타내는 말의 수나 영문 이름이 달라지면 `notes`로 알립니다.

## 초안

초안을 쓴 뒤 문장과 코드 블록마다 번호를 붙여 메모와 함께 모델에 다시 보내고, 근거가 되는 메모의 행과 메모에 없는 부분을 답하게 합니다(`grounding.ts`). 근거 없는 문장은 지우지 않고 알려 줍니다.

| 값 | 내용 |
|---|---|
| `unsupported` | 메모에 근거가 없는 문장과 코드 블록. `start`, `end`는 `body`에서의 위치, `line`은 행 번호, `part`는 그중 메모에 없는 부분 |
| `isChecked` | `false`면 모델로 확인하지 못했다. 이때 `unsupported`에는 코드로 찾은 것만 있다 |
| `questions` | 모델이 메모에 없다고 적은 것 |
| `unknownNumbers` | 메모에 없는 숫자 |
| `calculatedNumbers` | 메모의 두 숫자를 더하거나 뺀 수. `from`에 식이 있다. 우연히 맞은 수일 수도 있다 |
| `sameTopic` | 같은 주제로 보이는 글. 초안은 이 글에 링크하지 않는다 |
| `notes` | 그 밖에 알릴 것 |

- 모델은 번호로만 답합니다. 문장은 코드가 본문에서 가져오므로 본문에 없는 문장은 나오지 않습니다. 빠진 번호가 있으면 한 번 다시 묻습니다.
- 메모에 없는 명령, 설정, 경로 이름은 인라인 코드와 코드 블록에서 코드로도 찾습니다.
- 본문이 결론 없이 제목부터 시작하면 첫 문단만 한 번 더 요청해 앞에 붙입니다. 이 문단도 메모와 비교합니다.
- `onText`는 처음 쓴 글만 흘려보냅니다. `onStep`이 `checking`을 알리면 글은 다 썼고 확인하는 중입니다.

## 번역

본문을 `##`마다 나누고 코드 블록은 `⟦0⟧` 같은 표시로 바꿔 보냅니다. 원문과 구조, 숫자, 링크가 다르거나 한국어가 남으면 그 절을 한 번 다시 번역합니다. 그래도 다르면 그 언어는 `rejected`입니다. 용어와 말투는 `glossary.ts`에 있습니다. 문체가 어긋난 것은 다시 번역하는 이유가 되지만 언어를 빼는 이유는 아니며 `notes`에 남습니다.

코드 블록은 모델에 보내지 않으므로 주석의 한국어가 그대로 남습니다. 남은 블록의 수를 `notes`로 알립니다.

### 사람이 고친 절

결과의 `record`를 번역을 쓰는 커밋의 메시지에 한 행으로 넣습니다. 다음에 번역할 때는 번역 파일을 바꾼 커밋의 메시지를 최신순으로 `findRecord`에 넘기고, 나온 값을 `existing.record`에 넣습니다.

```text
Machine-Translation: en dev/Git/git-stash 1f0c2b7a9d3e:9a3b5c1d7e2f 77d2a1b3c4d5:-
```

제목, 부제목, 각 절마다 `원문의 해시:번역문의 해시`가 있습니다. `-`는 사람이 쓴 번역입니다.

| 원문 | 지금 번역문 | 처리 |
|---|---|---|
| 그대로 | 무엇이든 | 그대로 둔다 |
| 바뀜 | 기록한 해시와 같다 | 다시 번역한다 |
| 바뀜 | 기록과 다르거나 기록이 없다 | 그대로 두고 새 번역을 `proposal`로 준다. 결과는 `review` |
| 절의 짝을 정할 수 없음 | | 번역본 전체를 그대로 두고 전체 번역을 `proposal`로 준다 |

- 기록이 없는 옛 번역은 `existing.earlier`에 그 번역을 마지막으로 바꾼 커밋 때의 한국어 글을 넣습니다. 바뀐 절은 알 수 있지만 누가 썼는지는 모르므로 모두 `proposal`이 됩니다.
- PR을 squash로 병합해도 커밋 메시지가 남아 있으면 동작합니다. 메시지가 지워지면 기록이 없는 번역으로 봅니다.
- 사람이 제안을 고르면 `acceptProposals`로 글과 기록을 다시 만듭니다.

## 문체 가이드

`guides/`는 공개 저장소 [yowu-claude-marketplace](https://github.com/uyu423/yowu-claude-marketplace)의 사본입니다. 커밋과 파일의 해시는 `guides/source.json`에 있습니다. 사본을 직접 고치면 검사가 실패합니다. 규칙은 원래 저장소에서 고치고 커밋을 올립니다.

```sh
pnpm style-guides <커밋 40자>                 # GitHub에서
pnpm style-guides <커밋 40자> --from <폴더>   # 이 컴퓨터에 받아 둔 저장소에서
```

## 평가

```sh
BASALT_URL=… BASALT_API_KEY=… pnpm --filter dev-wiki-admin ai:eval --out <폴더>
```

실제 모델로 번역 2편(4개 언어), 추천 5편, 초안 3개, 다듬기 2개를 실행합니다. 시간과 검사 결과는 화면과 `report.md`에, 글은 같은 폴더에 남습니다. `--only translate,draft`처럼 일부만 실행할 수 있습니다. `--out`을 쓰지 않으면 `tmp/ai-eval`입니다. 코드는 오역을 찾지 못하므로 결과 글을 직접 읽어야 합니다.
