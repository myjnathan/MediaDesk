import { useAccountsStore } from "../../stores/accounts-store.ts";
import { StatusLine } from "../StatusLine.tsx";

export function LlmSection() {
  const form = useAccountsStore((state) => state.llmForm);
  const setLlmField = useAccountsStore((state) => state.setLlmField);
  const applyLlmPreset = useAccountsStore((state) => state.applyLlmPreset);
  const saveLlmConfig = useAccountsStore((state) => state.saveLlmConfig);
  const testLlmConnection = useAccountsStore((state) => state.testLlmConnection);

  return (
    <section className="pane-section bento-card accounts-config-card">
      <div className="section-head">
        <div>
          <h3>AI 模型（BYOK）</h3>
          <p className="section-hint">密钥仅加密存于本机保险库，驱动 Pi 助手对话改稿与选题提炼。</p>
        </div>
      </div>

      <div className="llm-preset-row" role="group" aria-label="LLM 预设">
        <button id="llm-preset-deepseek" type="button" className="btn small" onClick={() => applyLlmPreset("deepseek")}>
          DeepSeek
        </button>
        <button id="llm-preset-openai" type="button" className="btn small" onClick={() => applyLlmPreset("openai")}>
          OpenAI
        </button>
        <button id="llm-preset-anthropic" type="button" className="btn small" onClick={() => applyLlmPreset("anthropic")}>
          Anthropic Claude
        </button>
        <button id="llm-preset-google" type="button" className="btn small" onClick={() => applyLlmPreset("google")}>
          Google Gemini
        </button>
        <button id="llm-preset-ollama" type="button" className="btn small" onClick={() => applyLlmPreset("ollama")}>
          Ollama 本地
        </button>
      </div>

      <form
        id="llm-form"
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          void saveLlmConfig();
        }}
      >
        <label htmlFor="llm-api-key">API Key</label>
        <input
          id="llm-api-key"
          className="text-input"
          type="password"
          autoComplete="off"
          placeholder="只写入本地加密保险库"
          value={form.apiKey}
          onChange={(event) => setLlmField("apiKey", event.target.value)}
        />
        <label htmlFor="llm-model">模型</label>
        <input
          id="llm-model"
          className="text-input"
          type="text"
          placeholder="例如 gpt-4o-mini"
          value={form.model}
          onChange={(event) => setLlmField("model", event.target.value)}
        />
        <label htmlFor="llm-base-url">Base URL（可选）</label>
        <input
          id="llm-base-url"
          className="text-input"
          type="text"
          placeholder="自定义兼容端点"
          value={form.baseUrl}
          onChange={(event) => setLlmField("baseUrl", event.target.value)}
        />
        <label htmlFor="llm-temperature">Temperature</label>
        <input
          id="llm-temperature"
          className="text-input"
          type="number"
          step="0.1"
          min="0"
          max="2"
          value={form.temperature}
          onChange={(event) => setLlmField("temperature", event.target.value)}
        />
        <div className="button-row">
          <button type="submit" className="btn primary">
            保存配置
          </button>
          <button id="btn-llm-test" type="button" className="btn" onClick={() => void testLlmConnection()}>
            测试连接
          </button>
        </div>
      </form>
      <StatusLine id="llm-status" />
      <StatusLine id="llm-test-status" />
    </section>
  );
}
