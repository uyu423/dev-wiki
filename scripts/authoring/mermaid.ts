// Parses diagrams with the Mermaid of the site. Only the syntax: drawing needs a browser.
interface Parser {
  parse(source: string): Promise<unknown>;
}

let loading: Promise<Parser> | undefined;

const load = async (): Promise<Parser> => (await import('mermaid')).default as Parser;

/** The complaint of the parser and the line inside the block, or undefined when the diagram is fine. */
export async function mermaidError(source: string): Promise<{ line: number; message: string } | undefined> {
  const mermaid = await (loading ??= load());
  try {
    await mermaid.parse(source);
    return undefined;
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    const line = Number(/line (\d+)/i.exec(text)?.[1] ?? 0);
    // The lines in between quote the source.
    const lines = text.split('\n').map((part) => part.trim()).filter(Boolean);
    const last = lines.findLast((part) => part.startsWith('Expecting')) ?? lines[0] ?? 'syntax error';
    return { line, message: last.replace(/\s+/g, ' ').replace(/\.+$/, '').slice(0, 120) };
  }
}
