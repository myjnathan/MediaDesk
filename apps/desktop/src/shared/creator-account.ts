export const CREATOR_DEFAULT_ACCOUNT_NAME = "默认账号";
/** Persistent scope key for the built-in account; generated named-account IDs start with "acct_". */
export const CREATOR_BUILTIN_ACCOUNT_SCOPE = "default";
export const CREATOR_ACCOUNT_NAME_MAX = 24;
export const CREATOR_ACCOUNT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export interface CreatorAccountSummary {
  id: string | null;
  name: string;
  builtin: boolean;
}

export interface CreatorAccountState {
  currentId: string | null;
  currentName: string;
  accounts: CreatorAccountSummary[];
}
