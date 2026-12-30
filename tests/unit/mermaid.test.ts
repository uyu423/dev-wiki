import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mermaidError } from '../../scripts/authoring/mermaid.ts';

describe('diagrams', () => {
  it('accept the usual kinds, also with labels', async () => {
    for (const source of [
      'flowchart TD\n  A[Start<br/>here] -->|"yes"| B(End)\n  subgraph S["group"]\n    B --> C{{x}}\n  end',
      'graph LR\n  A["a (b)"] --> B',
      'sequenceDiagram\n  participant A\n  A->>B: hi\n  Note over A,B: note',
      'classDiagram\n  class A {\n    +int x\n  }\n  A <|-- B',
      'stateDiagram-v2\n  [*] --> Still',
      'erDiagram\n  A ||--o{ B : has',
      'gantt\n  title t\n  section s\n  task :a1, 2024-01-01, 3d',
      'pie title p\n  "a" : 1',
      'gitGraph\n  commit\n  branch dev',
      'mindmap\n  root((a))\n    b',
      'timeline\n  title t\n  2024 : a',
    ]) {
      assert.equal(await mermaidError(source), undefined, source);
    }
  });
  it('name the line of a mistake', async () => {
    const found = await mermaidError('flowchart TD\n  A --> B\n  B -->');
    assert.ok(found, 'no error');
    assert.ok(found.line >= 2, `line ${found.line}`);
    assert.ok(await mermaidError('sequenceDiagram\n  A->>B hi'));
    assert.ok(await mermaidError('nonsense'));
  });
});
