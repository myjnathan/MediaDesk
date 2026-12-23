import type {
  BilingualDocument,
  BilingualEditionName,
  BilingualSummary,
  BilingualVideoMeta,
  GeneratedBilingualEdition,
  HandoffResult,
  HandoffTarget,
} from "../../shared/bilingual.ts";
import type { CreatorAccountState } from "../../shared/creator-account.ts";
import type { LlmStatus } from "../domain/model-status.ts";

export type Area = "home" | "sources" | "works" | "tasks";
export type WorkspaceMode = "A" | "B" | "C";
export type ViewTab = "xhs" | "x" | "video" | "delivery";
export type PartnerSkin = "red-panda" | "ragdoll-kitten" | "sea-otter";
export type Drawer =
  | null
  | "settings"
  | "api"
  | "accounts"
  | "tools"
  | "background"
  | "appearance"
  | "avatar"
  | "delivery"
  | "finder"
  | "web"
  | "history"
  | "workDetail";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  trace?: string[];
  workId?: string;
  workTitle?: string;
}

export interface AttachedRef {
  id: string;
  label: string;
  text: string;
  source: string;
  folderIds?: string[];
}

export interface StoryBilingualResponse {
  edition: GeneratedBilingualEdition;
  toolCalls?: Array<{ id?: string; name?: string; arguments?: string; result?: string }>;
  sources?: Array<{ title: string; snippet: string; url: string; date?: string }>;
  notice?: string;
}

export interface StoryRefSnapshot {
  id: string;
  text: string;
  folderIds?: string[];
}

export interface StoryRetryRequest {
  goal: string;
  message: string;
  localText?: string;
  refs: StoryRefSnapshot[];
}

export interface DeliveryResponse {
  results?: HandoffResult[];
  simulated?: boolean;
}

export interface CardPatch {
  title?: string;
  caption?: string;
}

export interface CopyPatch {
  deckTitle?: string;
  body?: string;
  tags?: string[];
}

export interface XTextPatch {
  text?: string;
  posts?: string[];
  includeCards?: boolean;
}

export interface AppState {
  area: Area;
  mode: WorkspaceMode;
  viewTab: ViewTab;
  cardIndex: number;
  conversationWidth: number;
  drawer: Drawer;
  drawerStack: Array<Exclude<Drawer, null>>;
  activeWorkId: string | null;
  activeWorkEdition: BilingualEditionName | null;
  accountEpoch: number;
  fullscreen: boolean;
  doc: BilingualDocument | null;
  bilingualList: BilingualSummary[];
  bilingualListError: string;
  account: CreatorAccountState | null;
  llmLabel: string;
  llmActiveId: string | null;
  llmStatus: LlmStatus;
  chatMessages: ChatMessage[];
  attachedRefs: AttachedRef[];
  busy: boolean;
  statusText: string;
  toast: string;
  error: string;
  storyRetry: StoryRetryRequest | null;
  storyRetryConfirmed: boolean;
  attachmentRevocationEpoch: number;
  revokedFolderEpochs: Record<string, number>;
  partnerName: string;
  partnerSkin: PartnerSkin;
  partnerSize: number;

  setArea(area: Area): void;
  setMode(mode: WorkspaceMode): void;
  setViewTab(tab: ViewTab): void;
  setCardIndex(index: number): void;
  setConversationWidth(width: number): void;
  setDrawer(drawer: Drawer): void;
  pushDrawer(drawer: Exclude<Drawer, null>): void;
  popDrawer(): void;
  setActiveWorkId(id: string | null): void;
  setActiveWorkEdition(edition: BilingualEditionName | null): void;
  resetForIdentity(account: CreatorAccountState): void;
  setFullscreen(fullscreen: boolean): void;
  toggleFullscreen(): void;
  addAttachedRef(ref: AttachedRef): void;
  removeAttachedRef(id: string): void;
  removeAttachedRefsForFolder(folderId: string): void;
  clearAttachedRefs(): void;
  setPartner(patch: { name?: string; skin?: PartnerSkin; size?: number }): void;
  startNewChat(): void;
  showToast(message: string): void;
  bootstrap(): Promise<void>;
  refreshLlmLabel(): Promise<boolean>;
  refreshBilingualList(): Promise<void>;
  refreshAccount(): Promise<void>;
  openBilingual(id: string, edition?: BilingualEditionName): Promise<void>;
  generateBilingual(goal: string): Promise<void>;
  stopCurrentOperation(): Promise<void>;
  retryStoryGeneration(): Promise<void>;
  setStoryRetryConfirmed(confirmed: boolean): void;
  editXhsCard(cardId: string, patch: CardPatch): Promise<BilingualDocument | null>;
  editXhsCopy(patch: CopyPatch): Promise<BilingualDocument | null>;
  editXText(patch: XTextPatch): Promise<BilingualDocument | null>;
  lockCard(cardId: string, locked: boolean): Promise<BilingualDocument | null>;
  reorderCard(cardId: string, delta: number): Promise<BilingualDocument | null>;
  restoreRevision(edition: BilingualEditionName, revision: number): Promise<BilingualDocument | null>;
  approveEdition(edition: BilingualEditionName, revision: number): Promise<BilingualDocument | null>;
  deliverBatch(targets: HandoffTarget[], confirmRetry?: boolean): Promise<HandoffResult[] | null>;
  renderVideo(seconds?: number): Promise<{ video: Uint8Array; meta: BilingualVideoMeta } | null>;
  saveBilingual(): Promise<void>;
}
