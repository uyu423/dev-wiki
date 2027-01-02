// Loaded by the frame for the first diagram. It is the drawing code of the wiki.
import { drawDiagrams } from '../../../../../src/scripts/mermaid.ts';

declare global {
  interface Window {
    drawDiagrams?: typeof drawDiagrams;
  }
}

window.drawDiagrams = drawDiagrams;
