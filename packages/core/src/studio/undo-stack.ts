export interface UndoStack<T> {
  push(value: T): void;
  undo(): T | undefined;
  redo(): T | undefined;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly current: T | undefined;
  readonly size: number;
}

export interface UndoStackOptions {
  limit?: number;
}

export function createUndoStack<T>(options: UndoStackOptions = {}): UndoStack<T> {
  const limit = Math.max(1, Math.floor(options.limit ?? 100));
  const history: T[] = [];
  let index = -1;

  return {
    push(value: T): void {
      if (index >= 0 && Object.is(history[index], value)) return;
      history.splice(index + 1);
      history.push(value);
      if (history.length > limit) history.splice(0, history.length - limit);
      index = history.length - 1;
    },
    undo(): T | undefined {
      if (index <= 0) return undefined;
      index -= 1;
      return history[index];
    },
    redo(): T | undefined {
      if (index < 0 || index >= history.length - 1) return undefined;
      index += 1;
      return history[index];
    },
    get canUndo(): boolean {
      return index > 0;
    },
    get canRedo(): boolean {
      return index >= 0 && index < history.length - 1;
    },
    get current(): T | undefined {
      return index >= 0 ? history[index] : undefined;
    },
    get size(): number {
      return history.length;
    },
  };
}
