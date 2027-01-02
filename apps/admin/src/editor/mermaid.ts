// Mermaid for the editor: what CodeMirror has no mode for. Only words, arrows and labels, for every kind of diagram.
import type { StreamParser } from '@codemirror/language';

const DIAGRAM = /^(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|gantt|pie|gitGraph|journey|mindmap|timeline|quadrantChart|xychart-beta|sankey-beta|block-beta|C4\w+)(?![\w-])/;
const WORD =
  /^(?:subgraph|end|participant|actor|as|activate|deactivate|autonumber|loop|alt|else|opt|par|and|critical|option|break|rect|box|note|over|left of|right of|class|classDef|style|linkStyle|click|state|namespace|direction|section|title|dateFormat|axisFormat|commit|branch|checkout|merge|accTitle|accDescr)(?![\w-])/i;
const ARROW = /^(?:<?\|?[-=.~]{2,}(?:\|?>{1,2}|[xo)](?!\w))?|[|}][|o][-.]{2}[|o][|{]|:::)/;

export const mermaid: StreamParser<{ isLabel: boolean }> = {
  name: 'mermaid',
  startState: () => ({ isLabel: false }),
  token(stream, state) {
    if (stream.sol()) state.isLabel = false;
    if (state.isLabel) {
      state.isLabel = false;
      stream.skipToEnd();
      return 'string';
    }
    if (stream.eatSpace()) return null;
    if (stream.match('%%')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(DIAGRAM) || stream.match(WORD)) return 'keyword';
    if (stream.match(/^(?:TB|TD|BT|LR|RL)(?!\w)/)) return 'atom';
    if (stream.match(/^"[^"]*"?/) || stream.match(/^\|[^|]+\|/)) return 'string';
    if (stream.match(ARROW)) return 'operator';
    if (stream.match(/^#[\da-f]{3,8}\b/i) || stream.match(/^\d+(?:\.\d+)?(?!\w)/)) return 'number';
    // The message of a sequence diagram: `A->>B: text`
    if (stream.match(/^:(?=\s)/)) {
      state.isLabel = true;
      return null;
    }
    // The text of a box: `A[text]`, `B(text)`, `C{text}`
    const before = stream.string[stream.start - 1] ?? '';
    if (/[[({]/.test(before) && stream.match(/^[^\])}"[({]+(?=[\])}])/)) return 'string';
    if (!stream.match(/^[\p{L}\p{N}_]+/u)) stream.next();
    return null;
  },
};
