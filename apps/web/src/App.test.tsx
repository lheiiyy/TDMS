import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { App } from './App';

describe('App', () => {
  it('renders the hello page', () => {
    const html = renderToString(<App />);
    expect(html).toContain('TDMS');
    expect(html).toContain('Training and Development Management System');
  });
});
