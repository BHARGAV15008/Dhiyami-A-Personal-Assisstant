import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeMarkdownMath } from './mathFormat';

describe('normalizeMarkdownMath', () => {
  it('separates consecutive display math blocks onto clean blank-line-padded lines', () => {
    const input = 'Substitute:\n$$(u + v)^3 = 0$$\n$$u^3 + v^3 = 1$$';
    const out = normalizeMarkdownMath(input);
    assert.ok(out.includes('$$\n(u + v)^3 = 0\n$$\n\n$$\nu^3 + v^3 = 1\n$$'));
  });

  it('normalizes \\[...\\] and \\(...\\) delimiters cleanly', () => {
    const out = normalizeMarkdownMath('Inline \\(x + 1\\) and block \\[x^2 = 4\\]');
    assert.ok(out.includes('$x + 1$'));
    assert.ok(out.includes('$$\nx^2 = 4\n$$'));
  });

  it('converts 1) and 2) step lines into proper Markdown ordered list items with leading blank line', () => {
    const input = 'Set coefficient to zero:\n1) $3uv + 1 = 0$\n2) $u^3 + v^3 = 1$';
    const out = normalizeMarkdownMath(input);
    assert.equal(out, 'Set coefficient to zero:\n\n1. $3uv + 1 = 0$\n2. $u^3 + v^3 = 1$');
  });

  it('leaves fenced code blocks, inline code, and currency values untouched', () => {
    const input = [
      'Price is $50 to $100 and inline `$$raw$$` stays raw.',
      '```bash',
      'echo "$$keep$$"',
      '1) keep this line',
      '```',
    ].join('\n');
    const out = normalizeMarkdownMath(input);
    assert.ok(out.includes('Price is $50 to $100'));
    assert.ok(out.includes('`$$raw$$`'));
    assert.ok(out.includes('echo "$$keep$$"\n1) keep this line'));
  });
});
