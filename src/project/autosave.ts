// まだ書き出していない自動保存を、閉じる前や更新の前に済ませるための受け口

let pending: (() => Promise<void>) | null = null;

export function setPendingSave(save: (() => Promise<void>) | null): void {
  pending = save;
}

export async function flushPendingSave(): Promise<void> {
  const save = pending;
  pending = null;
  await save?.();
}
