import { z } from 'zod';
import { authProcedure, publicProcedure, router, superAdminAuthMiddleware } from '../middleware';
import {
  detectMacAppBundle,
  readDesktopBrandingConfig,
  resetDesktopBranding,
  saveAndApplyDesktopBranding,
} from './brandingService';

export const workbenchBrandingRouter = router({
  get: publicProcedure.query(async ({ ctx }) => {
    const config = await readDesktopBrandingConfig();
    if (!ctx?.id) {
      return {
        config,
        macApp: null,
      };
    }
    const macApp = await detectMacAppBundle();
    return {
      config,
      macApp,
    };
  }),

  save: authProcedure
    .use(superAdminAuthMiddleware)
    .input(
      z.object({
        appName: z.string().max(80).optional(),
        logoUrl: z.string().max(2 * 1024 * 1024).optional(),
        syncWebTitle: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      return await saveAndApplyDesktopBranding(input);
    }),

  reset: authProcedure
    .use(superAdminAuthMiddleware)
    .mutation(async () => {
      return await resetDesktopBranding();
    }),
});
