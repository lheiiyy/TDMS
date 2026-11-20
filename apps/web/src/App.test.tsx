import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { App } from './App';

describe('App', () => {
  it('renders the shell on the Dashboard by default', () => {
    const html = renderToString(<App />);
    expect(html).toContain('TDMS');
    expect(html).toContain('Skip to main content');
    expect(html).toMatch(/<h1[^>]*>Dashboard<\/h1>/);
    expect(html).toContain('This module is not built yet.');
  });
});
