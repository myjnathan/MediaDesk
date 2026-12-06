import { useState } from "react";
import { useAccountsStore } from "../../stores/accounts-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { StatusLine } from "../StatusLine.tsx";

export function LicenseSection() {
  const billing = useAccountsStore((state) => state.billing);
  const activateLicense = useAccountsStore((state) => state.activateLicense);
  const [token, setToken] = useState("");

  const detail = billing?.license
    ? `License：${billing.license.userId}，到期 ${billing.license.expiresAt}`
    : "尚未激活订阅。";

  return (
    <details className="settings-disclosure">
      <summary>订阅</summary>
      <p id="billing-detail" className="muted">
        {detail}
      </p>
      <form
        id="license-form"
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          const value = token.trim();
          if (value.length === 0) {
            useWorkspaceStore.getState().setStatus("license-message", "请输入 License Token。", "error");
            return;
          }
          void activateLicense(value).then(() => setToken(""));
        }}
      >
        <label htmlFor="license-token">License Token</label>
        <input
          id="license-token"
          className="text-input"
          type="password"
          autoComplete="off"
          placeholder="粘贴订阅令牌"
          value={token}
          onChange={(event) => setToken(event.target.value)}
        />
        <button type="submit" className="btn">
          激活
        </button>
      </form>
      <StatusLine id="license-message" />
    </details>
  );
}
