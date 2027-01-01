/** Creator-facing copy for a round trip through a local photo editor. */
export const zh = {
  title: '跨软件修图',
  preview: '用预览打开副本',
  photoshop: '用 Photoshop 打开副本',
  intro: '只编辑当前图片的副本，原件和其他页不变。',
  save: '请在原位置保存为平面 PNG，再读回这张图。',
  read: '读回手改',
  undo: '撤销本次接续',
  forget: '断开关联并保留副本',
  unchanged: '副本与原图相同，请保存修改后重试。',
  failed: '未能完成接续，稿件保持不变。请检查副本和本机空间。',
  pending: '正在核对副本…',
  resume: '让小雀接着调暖',
  inserted: '已放入对话框，可继续修改要求。',
  retry: '未能放入对话框，请稍后再试。',
  prompt: (page: number) => `请先核对当前稿的第 ${page} 张图片，在手改后的构图上稍微调暖色温，保留其余页面和文案。请用工作室图片编辑接口处理，完成后回读。`,
}
