export interface WgslPart {
  name: string;
  source: string;
}

export interface WgslSourceRange {
  name: string;
  firstLine: number;
  lastLine: number;
}

export interface ComposedWgsl {
  code: string;
  ranges: readonly WgslSourceRange[];
  sourceLocation: (composedLine: number) => { name: string; line: number } | null;
}

// Normalized endings make composed line ranges identical across all platforms
const normalizedSource = (source: string) => source.replaceAll('\r\n', '\n').replace(/\n*$/, '\n');

export const composeWgsl = (parts: readonly WgslPart[]): ComposedWgsl => {
  const names = new Set<string>();
  const ranges: WgslSourceRange[] = [];
  const chunks: string[] = [];
  let nextLine = 1;

  for (const part of parts) {
    // Duplicate names would make remapped compiler diagnostics ambiguous
    if (names.has(part.name)) {
      throw new Error(`Duplicate WGSL part name: ${part.name}`);
    }

    names.add(part.name);

    // A visible header and recorded range turn browser WGSL diagnostics back into source-part locations
    const source = normalizedSource(part.source);
    const header = `// ===== WGSL source: ${part.name} =====\n`;
    const sourceLineCount = source.split('\n').length - 1;
    const firstLine = nextLine + 1;
    const lastLine = firstLine + Math.max(0, sourceLineCount - 1);
    ranges.push({ name: part.name, firstLine, lastLine });
    chunks.push(`${header}${source}`);
    nextLine = lastLine + 2;
  }

  return {
    code: chunks.join('\n'),
    ranges,
    sourceLocation: (composedLine) => {
      // Generated source headers occupy the gaps and intentionally map to no source part
      const range = ranges.find(
        ({ firstLine, lastLine }) => composedLine >= firstLine && composedLine <= lastLine,
      );

      return range ? { name: range.name, line: composedLine - range.firstLine + 1 } : null;
    },
  };
};
