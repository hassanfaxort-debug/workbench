import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import express from 'express';
import fs from 'fs/promises';
import type { AddressInfo } from 'net';
import path from 'path';
import { UPLOAD_FILE_PATH } from '../../../shared/lib/pathConstant';
import { FileService, sanitizeUploadFolderPath } from '../../lib/files';
import { generateToken } from '../../lib/helper';
import { prisma } from '../../prisma';
import uploadRouter from '../../routerExpress/file/upload';
import { createCaller } from '../../routerTrpc/_app';

const RUN_ID = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function toDiskPath(apiPath: string): string {
  const rel = apiPath.replace(/^\/api\/file\//, '');
  return path.join(UPLOAD_FILE_PATH, rel);
}

function makeWebStream(content: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(content);
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

describe('Resources Upload & Standalone Attachment E2E (PostgreSQL)', () => {
  let testAccountId = 0;
  let otherAccountId = 0;
  let testToken = '';
  let caller: ReturnType<typeof createCaller>;
  let otherCaller: ReturnType<typeof createCaller>;
  let server: ReturnType<express.Express['listen']> | null = null;
  let baseUrl = '';
  const createdDiskPaths = new Set<string>();
  const testRootFolder = `__wb_res_folder_${RUN_ID}`;
  const testHttpFolder = `__wb_res_http_${RUN_ID}`;

  beforeAll(async () => {
    const acc = await prisma.accounts.create({
      data: {
        name: `__wb_res_user_${RUN_ID}`,
        nickname: 'ResourceUploader',
        password: 'pbkdf2:00:00',
        role: 'user',
      },
    });
    testAccountId = acc.id;
    testToken = await generateToken({
      id: acc.id,
      name: acc.name,
      role: acc.role,
    });

    const otherAcc = await prisma.accounts.create({
      data: {
        name: `__wb_res_other_${RUN_ID}`,
        nickname: 'OtherUser',
        password: 'pbkdf2:00:00',
        role: 'user',
      },
    });
    otherAccountId = otherAcc.id;

    caller = createCaller({
      id: String(acc.id),
      name: acc.name,
      sub: String(acc.id),
      role: 'user',
      exp: 0,
      iat: 0,
    });
    otherCaller = createCaller({
      id: String(otherAcc.id),
      name: otherAcc.name,
      sub: String(otherAcc.id),
      role: 'user',
      exp: 0,
      iat: 0,
    });

    const app = express();
    app.use('/api/file/upload', uploadRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server!.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    if (testAccountId || otherAccountId) {
      const accountIds = [testAccountId, otherAccountId].filter(Boolean);
      const remaining = await prisma.attachments.findMany({
        where: { accountId: { in: accountIds } },
      });
      for (const att of remaining) {
        if (att.path.startsWith('/api/file/')) {
          createdDiskPaths.add(toDiskPath(att.path));
        }
      }
      await prisma.attachments.deleteMany({
        where: { accountId: { in: accountIds } },
      });
      await prisma.accounts.deleteMany({
        where: { id: { in: accountIds } },
      });
    }

    for (const diskPath of createdDiskPaths) {
      await fs.rm(diskPath, { recursive: true, force: true }).catch(() => {});
    }
    await fs
      .rm(path.join(UPLOAD_FILE_PATH, testRootFolder), {
        recursive: true,
        force: true,
      })
      .catch(() => {});
    await fs
      .rm(path.join(UPLOAD_FILE_PATH, testHttpFolder), {
        recursive: true,
        force: true,
      })
      .catch(() => {});
  });

  test('sanitizeUploadFolderPath normalizes valid nested Unicode folders and rejects traversal', () => {
    expect(sanitizeUploadFolderPath(undefined)).toBe('');
    expect(sanitizeUploadFolderPath('')).toBe('');
    expect(sanitizeUploadFolderPath('   /   ')).toBe('');
    expect(sanitizeUploadFolderPath('Project Docs/2026 财报')).toBe(
      'Project Docs/2026 财报',
    );
    expect(sanitizeUploadFolderPath('/alpha/beta/')).toBe('alpha/beta');

    expect(() => sanitizeUploadFolderPath('../etc')).toThrow(
      'Invalid folder path',
    );
    expect(() => sanitizeUploadFolderPath('a/../b')).toThrow(
      'Invalid folder path',
    );
    expect(() => sanitizeUploadFolderPath('./sub')).toThrow(
      'Invalid folder path',
    );
    expect(() => sanitizeUploadFolderPath('a\\b')).toThrow(
      'Invalid folder path',
    );
  });

  test('HTTP POST /api/file/upload supports folder upload and returns 400 on invalid folder', async () => {
    const badForm = new FormData();
    badForm.append(
      'file',
      new File(['bad'], `bad-${RUN_ID}.txt`, { type: 'text/plain' }),
    );
    const badRes = await fetch(
      `${baseUrl}/api/file/upload?folder=${encodeURIComponent('../escape')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${testToken}`,
        },
        body: badForm,
      },
    );
    expect(badRes.status).toBe(400);

    const goodForm = new FormData();
    const content = `http upload body ${RUN_ID}`;
    goodForm.append('folder', testHttpFolder);
    goodForm.append(
      'file',
      new File([content], `http-doc-${RUN_ID}.txt`, { type: 'text/plain' }),
    );
    const okRes = await fetch(
      `${baseUrl}/api/file/upload?folder=${encodeURIComponent(testHttpFolder)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${testToken}`,
        },
        body: goodForm,
      },
    );
    expect(okRes.status).toBe(200);
    const payload = (await okRes.json()) as {
      status: number;
      filePath: string;
      fileName: string;
    };
    expect(payload.status).toBe(200);
    expect(payload.filePath.startsWith(`/api/file/${testHttpFolder}/`)).toBe(
      true,
    );
    createdDiskPaths.add(toDiskPath(payload.filePath));

    const diskBody = await fs.readFile(toDiskPath(payload.filePath), 'utf8');
    expect(diskBody).toBe(content);

    const dbRow = await prisma.attachments.findFirst({
      where: { path: payload.filePath, accountId: testAccountId },
    });
    expect(dbRow).not.toBeNull();
    expect(dbRow!.noteId).toBeNull();
    expect(dbRow!.depth).toBe(1);
    expect(dbRow!.perfixPath).toBe(testHttpFolder);

    const subList = await caller.attachments.list({
      page: 1,
      size: 50,
      folder: testHttpFolder,
    });
    expect(subList.some((item) => item.path === payload.filePath)).toBe(true);
  });

  test('standalone root & nested resource uploads support list, rename, move, isolation and delete', async () => {
    const rootContent = `root file ${RUN_ID}`;
    const rootUpload = await FileService.uploadFileStream({
      stream: makeWebStream(rootContent),
      originalName: `root-note-${RUN_ID}.txt`,
      fileSize: Buffer.byteLength(rootContent),
      type: 'text/plain',
      accountId: testAccountId,
    });
    createdDiskPaths.add(toDiskPath(rootUpload.filePath));
    expect(rootUpload.filePath.startsWith('/api/file/')).toBe(true);

    const rootAtt = await prisma.attachments.findFirst({
      where: { path: rootUpload.filePath, accountId: testAccountId },
    });
    expect(rootAtt).not.toBeNull();
    expect(rootAtt!.noteId).toBeNull();
    expect(rootAtt!.depth).toBe(0);
    expect(rootAtt!.perfixPath).toBe('');

    await caller.attachments.createFolder({
      folderName: testRootFolder,
    });

    const nestedFolder = `${testRootFolder}/2026 子目录`;
    const subContent = `sub file ${RUN_ID}`;
    const subUpload = await FileService.uploadFileStream({
      stream: makeWebStream(subContent),
      originalName: `sub-doc-${RUN_ID}.md`,
      fileSize: Buffer.byteLength(subContent),
      type: 'text/markdown',
      accountId: testAccountId,
      folder: nestedFolder,
    });
    createdDiskPaths.add(toDiskPath(subUpload.filePath));
    expect(subUpload.filePath.startsWith(`/api/file/${nestedFolder}/`)).toBe(
      true,
    );

    const subAtt = await prisma.attachments.findFirst({
      where: { path: subUpload.filePath, accountId: testAccountId },
    });
    expect(subAtt).not.toBeNull();
    expect(subAtt!.depth).toBe(2);
    expect(subAtt!.perfixPath).toBe(`${testRootFolder},2026 子目录`);

    // Root listing contains the standalone root file and top folder, but not the nested file
    const rootList = await caller.attachments.list({ page: 1, size: 50 });
    expect(rootList.some((i) => i.id === rootAtt!.id)).toBe(true);
    expect(
      rootList.some((i) => i.isFolder && i.folderName === testRootFolder),
    ).toBe(true);
    expect(rootList.some((i) => i.id === subAtt!.id)).toBe(false);

    // Other user cannot rename standalone resource
    await expect(
      otherCaller.attachments.rename({
        id: rootAtt!.id,
        newName: `hacked-${RUN_ID}.txt`,
        isFolder: false,
      }),
    ).rejects.toThrow();

    // Owner can rename standalone resource
    const renamedName = `renamed-root-${RUN_ID}.txt`;
    const renamed = await caller.attachments.rename({
      id: rootAtt!.id,
      newName: renamedName,
      isFolder: false,
    });
    createdDiskPaths.add(toDiskPath(renamed.path));
    expect(renamed.name).toBe(renamedName);
    expect(renamed.path).toBe(`/api/file/${renamedName}`);

    // Owner can move standalone file into folder and back to root
    await caller.attachments.move({
      sourceIds: [rootAtt!.id],
      targetFolder: testRootFolder,
    });
    const inFolderList = await caller.attachments.list({
      page: 1,
      size: 50,
      folder: testRootFolder,
    });
    const movedInFolder = inFolderList.find((i) => i.id === rootAtt!.id);
    expect(movedInFolder).toBeDefined();
    expect(movedInFolder!.path).toBe(`/api/file/${testRootFolder}/${renamedName}`);
    createdDiskPaths.add(toDiskPath(movedInFolder!.path));

    await caller.attachments.move({
      sourceIds: [rootAtt!.id],
      targetFolder: '',
    });
    const backInRoot = await caller.attachments.list({ page: 1, size: 50 });
    expect(backInRoot.some((i) => i.id === rootAtt!.id)).toBe(true);

    // Delete standalone root file
    await caller.attachments.delete({
      id: rootAtt!.id,
      isFolder: false,
    });
    const afterSingleDelete = await prisma.attachments.findUnique({
      where: { id: rootAtt!.id },
    });
    expect(afterSingleDelete).toBeNull();

    // Delete folder (including standalone files inside nested folder)
    await caller.attachments.delete({
      isFolder: true,
      folderPath: testRootFolder,
    });
    const remainingNested = await prisma.attachments.findUnique({
      where: { id: subAtt!.id },
    });
    expect(remainingNested).toBeNull();
  });
});
