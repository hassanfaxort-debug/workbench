import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';

export function triggerCustomUri(uri: string) {
  if (!uri) return;
  const anchor = document.createElement('a');
  anchor.href = uri;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export async function openNoteInObsidian(
  noteId: number,
  onNeedSetup?: () => void,
): Promise<boolean> {
  const toast = RootStore.Get(ToastPlugin);
  try {
    const res = await api.workbench.obsidian.syncNoteAndGetUri.mutate({ noteId });
    if (!res?.uri) {
      toast.error('未能生成 Obsidian 跳转链接，请先检查库配置');
      onNeedSetup?.();
      return false;
    }
    triggerCustomUri(res.uri);
    toast.success(`已同步并在 Obsidian 打开「${res.relPath.split('/').pop() || res.vaultName}」`);
    return true;
  } catch (err: any) {
    const message = err?.message || '同步到 Obsidian 失败';
    toast.error(message);
    if (message.includes('Vault') || message.includes('路径') || message.includes('Obsidian')) {
      onNeedSetup?.();
    }
    return false;
  }
}
