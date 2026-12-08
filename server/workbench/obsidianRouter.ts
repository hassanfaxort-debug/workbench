import { z } from 'zod';
import { authProcedure, router } from '../middleware';
import {
  buildObsidianOpenUri,
  sanitizeObsidianSyncConfig,
} from '../../shared/workbench/obsidian';
import {
  detectLocalObsidianVaults,
  getObsidianVaultName,
  readUserObsidianConfig,
  syncAllNotesToObsidian,
  syncSingleNoteToObsidian,
  validateObsidianVaultDirectory,
  writeUserObsidianConfig,
} from './obsidianService';

const configInputSchema = z.object({
  enabled: z.boolean(),
  vaultPath: z.string().max(600),
  targetSubfolder: z.string().max(120).optional(),
  syncBlinkoNotes: z.boolean().optional(),
  syncLongNotes: z.boolean().optional(),
  syncTodoNotes: z.boolean().optional(),
  syncArchived: z.boolean().optional(),
  syncAttachments: z.boolean().optional(),
  includeFrontmatter: z.boolean().optional(),
  organizeByFolder: z.boolean().optional(),
  removeOnDelete: z.boolean().optional(),
});

export const workbenchObsidianRouter = router({
  getConfig: authProcedure.query(async ({ ctx }) => {
    const config = await readUserObsidianConfig(Number(ctx.id));
    const vaultName = getObsidianVaultName(config.vaultPath);
    return {
      config,
      vaultName,
      vaultUri: buildObsidianOpenUri(vaultName),
    };
  }),

  detectVaults: authProcedure.query(async () => {
    const vaults = await detectLocalObsidianVaults();
    return { vaults };
  }),

  saveConfig: authProcedure
    .input(configInputSchema)
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserObsidianConfig(accountId);
      const merged = sanitizeObsidianSyncConfig({
        ...current,
        ...input,
        lastError: null,
      });

      if (merged.enabled || merged.vaultPath) {
        const resolved = await validateObsidianVaultDirectory(merged.vaultPath);
        merged.vaultPath = resolved;
      }

      const saved = await writeUserObsidianConfig(accountId, merged);
      const vaultName = getObsidianVaultName(saved.vaultPath);
      return {
        config: saved,
        vaultName,
        vaultUri: buildObsidianOpenUri(vaultName),
      };
    }),

  syncAll: authProcedure
    .input(configInputSchema.partial().optional())
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      return await syncAllNotesToObsidian(accountId, input);
    }),

  syncNoteAndGetUri: authProcedure
    .input(z.object({ noteId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const res = await syncSingleNoteToObsidian(input.noteId, accountId, {
        force: true,
      });
      return {
        uri: res.uri || '',
        relPath: res.relPath || '',
        absPath: res.absPath || '',
        vaultName: res.vaultName || '',
      };
    }),
});
