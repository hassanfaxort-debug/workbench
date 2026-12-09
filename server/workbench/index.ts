import { router } from '../middleware';
import { workbenchTodoRouter } from './todoRouter';
import { workbenchBookmarkRouter } from './bookmarkRouter';
import { workbenchRssRouter } from './rssRouter';
import { workbenchToolRouter } from './toolRouter';
import { workbenchVaultRouter } from './vaultRouter';
import { workbenchPrefsRouter } from './prefsRouter';
import { workbenchBillRouter } from './billRouter';
import { workbenchBillShareRouter } from './billShareRouter';
import { workbenchCryptoRouter } from './cryptoRouter';
import { workbenchObsidianRouter } from './obsidianRouter';
import { workbenchBrandingRouter } from './brandingRouter';

export const workbenchRouter = router({
  todo: workbenchTodoRouter,
  bookmarks: workbenchBookmarkRouter,
  rss: workbenchRssRouter,
  tools: workbenchToolRouter,
  vault: workbenchVaultRouter,
  prefs: workbenchPrefsRouter,
  bills: workbenchBillRouter,
  billShare: workbenchBillShareRouter,
  crypto: workbenchCryptoRouter,
  obsidian: workbenchObsidianRouter,
  branding: workbenchBrandingRouter,
});
