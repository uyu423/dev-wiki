import mermaid from 'mermaid';

const sources = new WeakMap<HTMLElement, string>();
let run = 0;

/**
 * The font stack of the page without the web fonts that its text did not need. mermaid downloads every
 * web font in the stack, also the Chinese one that the font of the system makes unnecessary.
 */
function fontStack(): string {
  const unquoted = (name: string): string => name.trim().replace(/^["']|["']$/g, '');
  const states = new Map<string, boolean>();
  for (const face of document.fonts) {
    const name = unquoted(face.family);
    states.set(name, states.get(name) || face.status === 'loaded');
  }
  const names = getComputedStyle(document.body).fontFamily.split(',');
  return names.filter((name) => states.get(unquoted(name)) !== false).join(',');
}

/** Draws every diagram in the colours of the current theme. Called again when the theme changes. */
export async function drawDiagrams(figures: HTMLElement[]): Promise<void> {
  // Labels are measured while drawing. With the fallback font they would not fit their boxes.
  await document.fonts.ready;
  const style = getComputedStyle(document.documentElement);
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const tokens = new Map<string, string>();
  // mermaid cannot read oklch, so let the browser turn each token into hex.
  const color = (token: string): string => {
    if (!context) return '#888888';
    context.fillStyle = style.getPropertyValue(token).trim();
    context.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
    const hex = `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
    if (!tokens.has(hex)) tokens.set(hex, `var(${token})`);
    return hex;
  };
  const [ink, box, line, note] = [color('--ink'), color('--fig-box'), color('--fig-line'), color('--fig-note')];

  mermaid.initialize({
    startOnLoad: false,
    suppressErrorRendering: true,
    theme: 'base',
    fontFamily: fontStack(),
    sequence: { useMaxWidth: true, mirrorActors: false, messageMargin: 26, boxMargin: 8, height: 44 },
    // The padding holds the names of the sections, which the bars would cover.
    gantt: { fontSize: 14, sectionFontSize: 14, leftPadding: 130 },
    themeVariables: {
      background: color('--bg'),
      primaryColor: box,
      primaryTextColor: ink,
      primaryBorderColor: line,
      lineColor: ink,
      textColor: ink,
      actorBkg: box,
      actorTextColor: ink,
      actorBorder: line,
      actorLineColor: line,
      signalColor: ink,
      signalTextColor: ink,
      noteBkgColor: note,
      noteTextColor: color('--fig-note-ink'),
      noteBorderColor: note,
      labelBoxBkgColor: box,
      labelBoxBorderColor: line,
      labelTextColor: ink,
      loopTextColor: ink,
      fontSize: '15px',
      commitLabelFontSize: '13px',
      tagLabelFontSize: '13px',
    },
  });

  const id = ++run;
  for (const [i, figure] of figures.entries()) {
    const source = sources.get(figure) ?? figure.textContent;
    sources.set(figure, source);
    try {
      const { svg } = await mermaid.render(`diagram-${id}-${i}`, source);
      if (id !== run) return; // the theme changed again meanwhile
      // The tokens again in place of their hex values: a page in the dark theme is printed in the light one.
      figure.innerHTML = svg.replace(/#[0-9a-f]{6}\b/gi, (hex) => tokens.get(hex.toLowerCase()) ?? hex);
      const drawing = figure.querySelector('svg');
      if (!drawing) continue;
      // mermaid stretches a drawing to the width of the page. The size comes from markdown.css instead.
      drawing.style.maxWidth = '';
      drawing.removeAttribute('width');
      drawing.style.setProperty('--w', String(Math.ceil(drawing.viewBox.baseVal.width)));
    } catch (error) {
      // The source stays visible, which is better than an empty box.
      console.warn('Diagram could not be drawn', error);
    }
  }
}
