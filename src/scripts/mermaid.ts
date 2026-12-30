import mermaid from 'mermaid';

const sources = new WeakMap<HTMLElement, string>();
let run = 0;

/** Draws every diagram in the colours of the current theme. Called again when the theme changes. */
export async function drawDiagrams(figures: HTMLElement[]): Promise<void> {
  const style = getComputedStyle(document.documentElement);
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  // mermaid cannot read oklch, so let the browser turn each token into hex.
  const color = (token: string): string => {
    if (!context) return '#888888';
    context.fillStyle = style.getPropertyValue(token).trim();
    context.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
    return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  };
  const [ink, box, line, note] = [color('--ink'), color('--fig-box'), color('--fig-line'), color('--fig-note')];

  mermaid.initialize({
    startOnLoad: false,
    suppressErrorRendering: true,
    theme: 'base',
    fontFamily: getComputedStyle(document.body).fontFamily,
    sequence: { useMaxWidth: true, mirrorActors: false, messageMargin: 26, boxMargin: 8, height: 44 },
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
    },
  });

  // Labels are measured while drawing. With the fallback font they would not fit their boxes.
  await document.fonts.ready;
  const id = ++run;
  for (const [i, figure] of figures.entries()) {
    const source = sources.get(figure) ?? figure.textContent;
    sources.set(figure, source);
    try {
      const { svg } = await mermaid.render(`diagram-${id}-${i}`, source);
      if (id !== run) return; // the theme changed again meanwhile
      figure.innerHTML = svg;
    } catch (error) {
      // The source stays visible, which is better than an empty box.
      console.warn('Diagram could not be drawn', error);
    }
  }
}
