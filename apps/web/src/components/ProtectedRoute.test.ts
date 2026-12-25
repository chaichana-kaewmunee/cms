import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { ProtectedRoute } from './ProtectedRoute';

describe('Frontend ProtectedRoute Guard', () => {
  test('shows loading state while checking session', () => {
    const html = renderToStaticMarkup(
      createElement(
        ProtectedRoute,
        { auth: { status: 'loading', user: null }, onRedirect: () => {} },
        createElement('div', null, 'Secret Dashboard')
      )
    );
    expect(html).toContain('Checking session...');
    expect(html).not.toContain('Secret Dashboard');
  });

  test('blocks protected content when unauthenticated', () => {
    const html = renderToStaticMarkup(
      createElement(
        ProtectedRoute,
        { auth: { status: 'unauthenticated', user: null }, onRedirect: () => {} },
        createElement('div', null, 'Secret Dashboard')
      )
    );
    expect(html).not.toContain('Secret Dashboard');
  });

  test('renders protected content when authenticated', () => {
    const html = renderToStaticMarkup(
      createElement(
        ProtectedRoute,
        {
          auth: { status: 'authenticated', user: { userId: 'u1', email: 'a@b.com' } },
          onRedirect: () => {},
        },
        createElement('div', null, 'Secret Dashboard')
      )
    );
    expect(html).toContain('Secret Dashboard');
  });
});
