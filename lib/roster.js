/**
 * dsh-mathlab — 角色编制
 *
 * 状态：脚手架。用于未来「建模团队」多角色分工。
 */

export const ROLES = [
  { id: 'lead',     label: '总控',     desc: '拆题、定路线、验收' },
  { id: 'modeler',  label: '建模',     desc: '模型选择、推导、假设' },
  { id: 'coder',    label: '编程',     desc: '实现、跑数、自检' },
  { id: 'figurer',  label: '图表',     desc: '数据图、流程架构图' },
  { id: 'writer',   label: '论文',     desc: '正文、摘要、参考文献' },
  { id: 'reviewer', label: '评审',     desc: '模拟审稿、问题清单' },
];

export default ROLES;
