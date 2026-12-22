export async function copyToClipboard(
  text: string,
  notify: (message: string) => void,
  success: string,
  failure: string,
): Promise<void> {
  try {
    if (!navigator.clipboard) {
      notify(failure);
      return;
    }
    await navigator.clipboard.writeText(text);
    notify(success);
  } catch {
    notify(failure);
  }
}
