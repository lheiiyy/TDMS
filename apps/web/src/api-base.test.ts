import { describe, expect, it } from 'vitest';
import { ApiBaseUrlError, resolveApiBaseUrl } from './api-base';

describe('resolveApiBaseUrl (FS-04)', () => {
  it('accepts an https origin in a production build', () => {
    expect(resolveApiBaseUrl('https://api.example.test', true)).toBe('https://api.example.test');
  });

  it('drops a single trailing slash', () => {
    expect(resolveApiBaseUrl('https://api.example.test/', true)).toBe('https://api.example.test');
  });

  it('refuses a missing or blank value', () => {
    expect(() => resolveApiBaseUrl(undefined, true)).toThrow(ApiBaseUrlError);
    expect(() => resolveApiBaseUrl('   ', true)).toThrow(/VITE_API_BASE_URL: is missing or blank/);
    expect(() => resolveApiBaseUrl(undefined, false)).toThrow(/is missing or blank/);
  });

  it('refuses a non-https value in a production build', () => {
    expect(() => resolveApiBaseUrl('http://api.example.test', true)).toThrow(/must be https/);
    expect(() => resolveApiBaseUrl('http://localhost:3000', true)).toThrow(/must be https/);
  });

  it('refuses a path, query or fragment', () => {
    expect(() => resolveApiBaseUrl('https://api.example.test/api/v1', true)).toThrow(/origin only/);
    expect(() => resolveApiBaseUrl('https://api.example.test/?a=1', true)).toThrow(/origin only/);
    expect(() => resolveApiBaseUrl('https://api.example.test/#x', true)).toThrow(/origin only/);
  });

  it('refuses a bare ? or # with nothing after it', () => {
    expect(() => resolveApiBaseUrl('https://api.example.test/?', true)).toThrow(/origin only/);
    expect(() => resolveApiBaseUrl('https://api.example.test/#', true)).toThrow(/origin only/);
    expect(() => resolveApiBaseUrl('https://api.example.test?', true)).toThrow(/origin only/);
  });

  it('refuses a user name or password', () => {
    expect(() => resolveApiBaseUrl('https://u:p@api.example.test', true)).toThrow(
      /must not carry a user name or password/,
    );
    expect(() => resolveApiBaseUrl('https://u@api.example.test', true)).toThrow(
      /must not carry a user name or password/,
    );
  });

  it('returns an uppercase origin in lowercase', () => {
    expect(resolveApiBaseUrl('HTTPS://API.Example.TEST', true)).toBe('https://api.example.test');
  });

  it('refuses a value that is not a URL', () => {
    expect(() => resolveApiBaseUrl('not a url', false)).toThrow(/not a valid URL/);
  });

  it('allows http://localhost in development only', () => {
    expect(resolveApiBaseUrl('http://localhost:3000', false)).toBe('http://localhost:3000');
    expect(resolveApiBaseUrl('http://127.0.0.1:3000', false)).toBe('http://127.0.0.1:3000');
    expect(resolveApiBaseUrl('https://api.example.test', false)).toBe('https://api.example.test');
    expect(() => resolveApiBaseUrl('http://api.example.test', false)).toThrow(/must be https/);
  });

  it('never puts the value in the message', () => {
    let message = '';
    try {
      resolveApiBaseUrl('http://private-host.example.test', true);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/VITE_API_BASE_URL/);
    expect(message).not.toContain('private-host');
  });
});
