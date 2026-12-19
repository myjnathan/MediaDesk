import type { DraftTargetPlatform } from '../../../shared/ipc-contract.ts';
import { useAccountsStore } from '../../stores/accounts-store.ts';
import { platformLabel, sessionStateText } from '../../domain/labels.ts';

type Props = { targets: DraftTargetPlatform[] };

export function PlatformCapabilities({ targets }: Props) {
  const sessions = useAccountsStore((state) => state.sessions);

  return (
    <details id="platform-capabilities">
      <summary>平台能力与登录状态</summary>
      <p>视频仅在本地导出。登录后仍需核实草稿是否送达。这里不会公开发布。</p>
      <table className="delivery-table">
        <thead>
          <tr>
            <th scope="col">平台</th>
            <th scope="col">会话</th>
            <th scope="col">交付方式</th>
          </tr>
        </thead>
        <tbody>
          {targets.map((target) => {
            const session = sessions.find((item) => item.platform === target);
            return (
              <tr key={target} data-capability={target}>
                <th scope="row" className="platform">{platformLabel(target)}</th>
                <td><span className="state">{session ? sessionStateText(session) : '未核实'}</span></td>
                <td>{target === 'x' ? '手动复制' : '草稿待核实'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}
