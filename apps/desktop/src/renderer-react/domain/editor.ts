export interface EditorState {
  selectedDraftId: string | null;
  editorContent: string;
  editorTitle: string;
  editorDirty: boolean;
}

export interface DraftLike {
  id?: unknown;
  title?: unknown;
  markdown?: unknown;
}

export interface EditorResult {
  content?: unknown;
  title?: unknown;
}

export function createEditorState(): EditorState {
  return {
    selectedDraftId: null,
    editorContent: "",
    editorTitle: "",
    editorDirty: false,
  };
}

export function selectDraft(state: EditorState, draft: DraftLike | null): EditorState {
  return {
    ...state,
    selectedDraftId: draft && typeof draft.id === "string" ? draft.id : null,
    editorContent: draft && typeof draft.markdown === "string" ? draft.markdown : "",
    editorTitle: draft && typeof draft.title === "string" ? draft.title : "",
    editorDirty: false,
  };
}

export function setEditorContent(state: EditorState, content: string, title?: string): EditorState {
  return {
    ...state,
    editorContent: typeof content === "string" ? content : "",
    editorTitle: typeof title === "string" ? title : state.editorTitle,
    editorDirty: true,
  };
}

export function markEditorSaved(state: EditorState, result: EditorResult | null): EditorState {
  return {
    ...state,
    editorContent: result && typeof result.content === "string" ? result.content : state.editorContent,
    editorTitle: result && typeof result.title === "string" ? result.title : state.editorTitle,
    editorDirty: false,
  };
}

export function clearDraftSelection(state: EditorState): EditorState {
  return { ...state, selectedDraftId: null, editorContent: "", editorTitle: "", editorDirty: false };
}

export interface EditorValues {
  title: string;
  markdown: string;
}

export function editorValues(state: EditorState): EditorValues {
  return { title: state.editorTitle, markdown: state.editorContent };
}
