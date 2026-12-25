import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { BlockEditor } from './BlockEditor';

describe('Frontend BlockEditor', () => {
  test('renders initial heading and paragraph blocks safely without raw HTML', () => {
    const html = renderToStaticMarkup(createElement(BlockEditor));
    expect(html).toContain('Security Architecture Overview');
    expect(html).toContain('Add heading');
    expect(html).toContain('Add paragraph');
    expect(html).not.toContain('<script>');
  });
});
