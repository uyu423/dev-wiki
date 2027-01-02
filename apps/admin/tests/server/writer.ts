// What the fake model says when it does its work well. The tests and the demo share it.
import { partOf, translated, type Question } from '../unit/fake-model.ts';

export type Task = 'titles' | 'place' | 'draft' | 'lead' | 'check' | 'refine' | 'translate';

export function taskOf({ system }: Question): Task {
  if (system.includes('제목과 부제목을 제안한다')) return 'titles';
  if (system.includes('경로와 태그를 제안한다')) return 'place';
  if (system.startsWith('메모로 쓴 초안을 검사한다')) return 'check';
  if (system.includes('첫 문단을 한국어로 쓴다')) return 'lead';
  if (system.startsWith('메모를 바탕으로')) return 'draft';
  if (system.includes('일부를 다듬는다')) return 'refine';
  return 'translate';
}
/** The language that a translation is made into: `English` */
export const langOf = ({ system }: Question): string => /from Korean into (.+)\.$/m.exec(system)?.[1] ?? '';

export const TITLES = ['git worktree로 브랜치 두 개 열기', '하던 일을 두고 다른 브랜치 열기', 'git worktree 사용법'];
export const DESCRIPTIONS = [
  '하던 일을 커밋하거나 치워 두지 않고 다른 브랜치를 새 폴더에 연다. 만들고 지우는 명령과 같은 브랜치를 두 번 열지 못하는 까닭을 적었다.',
  '한 저장소의 브랜치를 폴더마다 하나씩 열어 두고 일하는 방법이다. 다 쓴 폴더를 지우는 명령과 그때 주의할 점을 예시와 함께 적었다.',
  '급한 수정이 들어왔을 때 하던 일을 그대로 두고 다른 브랜치에서 일하는 명령을 적었다. 폴더를 만들고 지우는 순서와 주의할 점도 함께 적었다.',
];
export const DRAFT = `\`git worktree\`를 쓰면 하던 일을 치우지 않고 다른 브랜치를 새 폴더에 열 수 있다.

## 여는 방법

저장소 폴더에서 새 폴더의 이름과 브랜치를 적는다. 디스크를 거의 쓰지 않는다.

\`\`\`bash
git worktree add ../hotfix main
\`\`\`

같은 브랜치를 두 폴더에서 열 수는 없다. 폴더는 30개까지 만들 수 있다.

<!-- 확인할 것: git 버전 -->
<!-- 확인할 것: 다 쓴 폴더를 지우는 명령 -->
`;
/** Two sentences that the notes do not have */
const INVENTED = ['디스크를 거의 쓰지 않는다', '30개까지 만들 수 있다'];

export function wellSaid(question: Question): string {
  switch (taskOf(question)) {
    case 'titles':
      return JSON.stringify({ titles: TITLES, descriptions: DESCRIPTIONS });
    case 'place':
      return JSON.stringify({ paths: ['dev/Git/git-worktree', 'dev/Git/open-two-branches'], tags: ['git', 'worktree', 'branch'] });
    case 'draft':
      return DRAFT;
    case 'lead':
      return '하던 일을 치우지 않고 다른 브랜치를 연다.';
    case 'check':
      return JSON.stringify({
        results: [...partOf(question, 'draft').matchAll(/^\[(\d+)\](.*)$/gm)].map(([, number, text = '']) => {
          const invented = INVENTED.find((one) => text.includes(one));
          return [Number(number), invented ? [] : [1], invented ?? ''];
        }),
      });
    case 'refine':
      return partOf(question, 'text').replaceAll('하는 것이 가능하다', '할 수 있다').replaceAll('할 수가 있습니다', '할 수 있다').replaceAll('매우 ', '');
    case 'translate':
      return translated(question);
  }
}
