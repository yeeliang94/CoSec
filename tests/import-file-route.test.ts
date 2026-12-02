import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ capabilities: [] as string[], openFile: vi.fn() }));
vi.mock('@/server/auth', () => ({
  requireActor: async () => ({ id: 'reviewer', capabilities: mock.capabilities }),
}));
vi.mock('@/server/imports/store', () => ({
  readImportFile: async () => ({
    file: { kind: 'word', name: 'Form 49.docx' },
    bytes: Buffer.from('fake'),
  }),
}));
vi.mock('@/server/imports/readers', () => ({
  openFile: mock.openFile,
  ReadError: class extends Error {},
}));
import { GET } from '../src/app/api/imports/[id]/files/[fileId]/route';

const origin = new URL(process.env.BETTER_AUTH_URL ?? 'http://127.0.0.1:4300').origin;
const params = { params: Promise.resolve({ id: 'import', fileId: 'file' }) };
const get = (query: string) =>
  GET(new Request(`${origin}/api/imports/import/files/file${query}`), params);

describe('import source file route', () => {
  beforeEach(() => {
    mock.openFile.mockReset();
    mock.openFile.mockResolvedValue({
      pages: ['Passport A12345678, born 12 March 1980'],
      visual: [false],
    });
  });
  it('refuses page text and the original file without view_identity', async () => {
    mock.capabilities = [];
    expect((await get('?page=1')).status).toBe(403);
    expect((await get('')).status).toBe(403);
    expect(mock.openFile).not.toHaveBeenCalled();
  });
  it('returns the page text as read with view_identity', async () => {
    mock.capabilities = ['view_identity'];
    const response = await get('?page=1');
    expect(response.status).toBe(200);
    expect((await response.json()).text).toContain('A12345678');
  });
});
