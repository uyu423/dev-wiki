// Files of this computer: one to open, and those to keep.
import { useEffect, useRef } from 'react';

export function download(name: string, content: Blob): void {
  const url = URL.createObjectURL(content);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Asks for a markdown file each time `asked` grows. */
export function FilePicker({ asked, onFile }: { asked: number; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (asked) input.current?.click();
  }, [asked]);
  return (
    <input
      type="file" accept=".md,.markdown,text/markdown" hidden ref={input} data-picker="post"
      onChange={(event) => {
        const [chosen] = event.target.files ?? [];
        event.target.value = '';
        if (chosen) onFile(chosen);
      }}
    />
  );
}
