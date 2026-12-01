import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { App } from './App';

describe('App', () => {
  it('starts in the loading state: no shell and no sign-in form until GET /auth/me answers', () => {
    const html = renderToString(<App />);
    expect(html).toContain('Loading');
    expect(html).not.toContain('Skip to main content');
    expect(html).not.toContain('type="password"');
  });
});
