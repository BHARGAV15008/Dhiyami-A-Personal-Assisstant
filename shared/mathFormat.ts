/**
 * Normalizes LLM-generated Markdown & LaTeX math so remark-math + rehype-katex
 * always render crisp, properly spaced equations without breaking fenced code
 * blocks or normal currency values like "$50".
 */
export function normalizeMarkdownMath(raw: string): string {
  if (!raw) return '';

  // Split out fenced code blocks (```...``` or ~~~...~~~) so we never touch code
  const segments = raw.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g);

  return segments
    .map((segment, idx) => {
      // Odd segments are fenced code blocks — leave verbatim
      if (idx % 2 === 1) return segment;

      // Protect inline code spans (`...`) using placeholders
      const inlineCodes: string[] = [];
      let text = segment.replace(/`[^`\n]+`/g, (match) => {
        const token = `\u0000CODE_${inlineCodes.length}\u0000`;
        inlineCodes.push(match);
        return token;
      });

      // Normalize LaTeX bracket/paren delimiters \[ ... \] and \( ... \)
      text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_m, expr: string) => {
        const clean = expr.trim();
        return clean ? `\n\n$$\n${clean}\n$$\n\n` : '';
      });
      text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_m, expr: string) => {
        const clean = expr.trim();
        return clean ? `$${clean}$` : '';
      });

      // Ensure every display math block ($$...$$) sits on its own blank-line-padded block
      // so consecutive equations like "$$a=1$$\n$$b=2$$" render cleanly one per line.
      text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_m, expr: string) => {
        const clean = expr.trim();
        if (!clean) return '';
        return `\n\n$$\n${clean}\n$$\n\n`;
      });

      // Convert CommonMark-unfriendly "1) item" / "2) item" lines into proper "1. item" lists
      // and insert a blank line before the list starts so it never glues onto the preceding paragraph.
      const lines = text.split('\n');
      const out: string[] = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const parenMatch = line.match(/^(\s*)(\d+)\)\s+(.+)$/);
        if (parenMatch) {
          const prev = out[out.length - 1] ?? '';
          const prevIsList = /^\s*\d+\.\s+/.test(prev);
          if (out.length > 0 && prev.trim() !== '' && !prevIsList) {
            out.push('');
          }
          out.push(`${parenMatch[1]}${parenMatch[2]}. ${parenMatch[3]}`);
        } else {
          out.push(line);
        }
      }
      text = out.join('\n');

      // Trim excessive blank lines created by spacing display math blocks
      text = text.replace(/\n{3,}/g, '\n\n');

      // Restore inline code spans
      text = text.replace(/\u0000CODE_(\d+)\u0000/g, (_m, num: string) => {
        return inlineCodes[Number(num)] ?? '';
      });

      return text;
    })
    .join('');
}
