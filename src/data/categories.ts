// Top-level categories in display order. Colours are in src/styles/tokens.css, one line per id.
export const TOP_CATEGORIES = ['dev', 'tips', 'book', 'cooking', 'notes', 'reading', 'research', 'study'];

// Display names by folder path. A folder that is not listed shows its own name.
const NAMES: Record<string, string> = {
  dev: 'Dev',
  tips: 'Tips',
  book: 'Book',
  cooking: 'Cooking',
  notes: 'Notes',
  reading: 'Reading',
  research: 'Research',
  study: 'Study',
  'dev/ai-agent': 'AI Agent',
};

export function categoryName(folder: string): string {
  return NAMES[folder] ?? folder.slice(folder.lastIndexOf('/') + 1);
}
