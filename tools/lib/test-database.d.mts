export function requireAdminUrl(value: string | undefined): string;

export function createTestDatabase(options: {
  adminUrl: string | undefined;
  migrationsDir?: string;
}): Promise<{ name: string; url: string; drop: () => Promise<void> }>;
