// Small choices about the editor itself. Without storage they last for this page.
export const recall = (name: string): string | null => {
  try {
    return localStorage.getItem(`wiki-editor-${name}`);
  } catch {
    return null;
  }
};

export const remember = (name: string, value: string): void => {
  try {
    localStorage.setItem(`wiki-editor-${name}`, value);
  } catch {
    // Private mode, or the storage is full
  }
};
