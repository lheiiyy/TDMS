import { sameDatabase } from './backup.config.js';

describe('sameDatabase', () => {
  it('treats loopback aliases of one host as the same server', () => {
    expect(
      sameDatabase('postgres://u:p@localhost:5432/tdms', 'postgres://u:p@127.0.0.1/tdms'),
    ).toBe(true);
  });
  it('tells another database name, port or host apart', () => {
    expect(sameDatabase('postgres://u@localhost/a', 'postgres://u@localhost/b')).toBe(false);
    expect(sameDatabase('postgres://u@localhost:5433/a', 'postgres://u@localhost/a')).toBe(false);
    expect(sameDatabase('postgres://u@db1/a', 'postgres://u@db2/a')).toBe(false);
  });
});
