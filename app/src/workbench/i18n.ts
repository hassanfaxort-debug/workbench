import i18n from '@/lib/i18n';

const workbenchTranslations: Record<string, string> = {
  'workbench-home': '今日工作台',
  bookmarks: '书签与导航',
  rss: 'RSS 订阅',
  'password-vault': '密码保险箱',
  'ai-assistant': 'AI 助手',
  bills: '账单',
};

let registered = false;

export function registerWorkbenchI18n() {
  if (registered) return;
  registered = true;

  // Add fallback keys only AFTER i18next-http-backend finishes loading a language,
  // otherwise calling addResourceBundle synchronously prevents the HTTP backend from fetching translation.json.
  i18n.on('loaded', (loaded) => {
    for (const lng of Object.keys(loaded || {})) {
      for (const [key, val] of Object.entries(workbenchTranslations)) {
        if (!i18n.exists(key, { lng })) {
          i18n.addResource(lng, 'translation', key, val);
        }
      }
    }
  });
}
