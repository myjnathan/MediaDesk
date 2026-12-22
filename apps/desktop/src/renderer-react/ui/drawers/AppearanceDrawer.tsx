import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useAppStore, type PartnerSkin } from "../../state/app-store.ts";
import { Dialog } from "../Dialog.tsx";

const SKINS: Array<{ id: PartnerSkin; label: string; hint: string }> = [
  { id: "red-panda", label: "小熊猫", hint: "暖红熊猫伙伴" },
  { id: "ragdoll-kitten", label: "布偶猫", hint: "浅色布偶猫伙伴" },
  { id: "sea-otter", label: "海獭", hint: "水边海獭伙伴" },
];

export function AppearanceDrawer() {
  const setDrawer = useAppStore((state) => state.setDrawer);
  const popDrawer = useAppStore((state) => state.popDrawer);
  const partnerName = useAppStore((state) => state.partnerName);
  const partnerSkin = useAppStore((state) => state.partnerSkin);
  const partnerSize = useAppStore((state) => state.partnerSize);
  const setPartner = useAppStore((state) => state.setPartner);
  const [nameDraft, setNameDraft] = useState(partnerName);

  return (
    <Dialog title="外观" side onClose={() => setDrawer(null)} onEscape={popDrawer}>
      <button type="button" className="soft drawer-back" onClick={() => setDrawer("settings")}>
        <ArrowLeft size={14} aria-hidden="true" />
        返回设置
      </button>
      <label className="field">
        伙伴名称
        <input
          value={nameDraft}
          maxLength={12}
          onChange={(event) => {
            setNameDraft(event.target.value);
            if (event.target.value.trim()) setPartner({ name: event.target.value });
          }}
          onBlur={() => {
            if (!nameDraft.trim()) {
              setNameDraft("Muse");
              setPartner({ name: "Muse" });
            }
          }}
        />
      </label>
      <div className="field">
        形象
        {SKINS.map((skin) => (
          <button
            type="button"
            key={skin.id}
            className={partnerSkin === skin.id ? "drawer-row current" : "drawer-row"}
            aria-pressed={partnerSkin === skin.id}
            onClick={() => setPartner({ skin: skin.id })}
          >
            <img
              className="work-thumb"
              src={`./muse/skins/${skin.id}/idle.webp`}
              alt=""
              aria-hidden="true"
            />
            <span>
              {skin.label}
              <small>{skin.hint}</small>
            </span>
            {partnerSkin === skin.id ? <span className="badge ok">当前</span> : null}
          </button>
        ))}
      </div>
      <label className="field">
        头像大小 · {Math.round(partnerSize * 100)}%
        <input
          type="range"
          min={0.7}
          max={1.6}
          step={0.05}
          value={partnerSize}
          onChange={(event) => setPartner({ size: Number(event.target.value) })}
        />
      </label>
      <p className="muted-note small">外观偏好仅保存在本机界面，不影响作品内容与账号授权。</p>
    </Dialog>
  );
}
