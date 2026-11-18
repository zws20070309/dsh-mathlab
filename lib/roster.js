/**
 * dsh-mathlab — 角色编制（7 个）
 *
 * 与 `presets/mathlab.patch.yml` 的 persona `SUBAGENTS:` 段逐字一致：
 * 那份文本点名了这 7 个角色，并在 `lib/roster.js` 留下指路。两边改一个忘另一个
 * 就是「预设说有 verifier、代码里没有」的口径分裂，所以测试做集合比对。
 *
 * id 稳定：会出现在子代理简报与角色分派里，改名等于让既有引用失效。
 * `step` 指向该角色主要负责的流水线步骤（verify/reviewer 不属于七步，留空）。
 */
export const ROLES = [
  { id: 'lead',     label: '总控', desc: '拆题、定路线、验收',                       step: null },
  { id: 'modeler',  label: '建模', desc: '模型选择、推导、假设',                     step: 'modeling' },
  { id: 'coder',    label: '编程', desc: '实现、跑数、自检',                         step: 'coding' },
  { id: 'figurer',  label: '图表', desc: '数据图、流程架构图',                       step: 'figure' },
  { id: 'writer',   label: '论文', desc: '正文、摘要、参考文献',                     step: 'paper' },
  { id: 'reviewer', label: '评审', desc: '模拟审稿、问题清单',                       step: null },
  // verify 步的执行者：按用户原始要求逐条核对，产出 PASS/FAIL/NA + file:line 证据。
  // 与 reviewer 分开：reviewer 出「意见」（参考），verifier 出「核对结论」（验收依据）。
  { id: 'verifier', label: '核对', desc: '逐条核对要求与证据，出 PASS/FAIL/NA',     step: null },
];

/** 角色 id 列表，便于调用方做白名单校验。 */
export const ROLE_IDS = ROLES.map((r) => r.id);

export default ROLES;
