export interface DesktopNotifierOptions {
  disabled: boolean;
  supported: () => boolean;
  show: (title: string, body: string) => void;
}

export type DesktopNotifier = (title: string, body: string, id?: string) => void;

export function createDesktopNotifier(options: DesktopNotifierOptions): DesktopNotifier {
  const shown = new Set<string>();
  return (title, body, id) => {
    if (options.disabled) return;
    if (!options.supported()) throw new Error("系统通知暂不可用。");
    if (id) {
      if (shown.has(id)) return;
    }
    options.show(title, body);
    if (id) {
      shown.add(id);
      while (shown.size > 256) shown.delete(shown.values().next().value!);
    }
  };
}
