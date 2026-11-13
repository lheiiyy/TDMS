/** Test helper: capture what is written to stdout as parsed JSON lines. */
export function captureStdout(): {
  lines: () => Record<string, unknown>[];
  raw: () => string;
  stop: () => void;
} {
  const original = process.stdout.write.bind(process.stdout);
  let buffer = '';
  process.stdout.write = ((chunk: string | Uint8Array): boolean => {
    buffer += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    return true;
  }) as typeof process.stdout.write;
  return {
    raw: () => buffer,
    lines: () =>
      buffer
        .split('\n')
        .filter((l) => l.trim().startsWith('{'))
        .map((l) => JSON.parse(l) as Record<string, unknown>),
    stop: () => {
      process.stdout.write = original;
    },
  };
}
