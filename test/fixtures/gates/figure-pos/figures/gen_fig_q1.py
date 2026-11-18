"""正例夹具：合规出图脚本，figure_check.sh 应退出 0。

对齐的判据（figure_check.sh 行号见 lib/gates.js 里 figure_check 条目的 notes）：
  - setup_style() + PALETTE，无整图标题，无默认蓝，无红绿灯 colormap
  - figsize=(6.4, 4.0) 属横图档（_want=6.4，不超 1.15 倍）
  - 无手动 grid、图例无灰框、无随机数（因此不需要不确定带）
  - 标注 ≤3 处、有 save_fig、前 12 行内有 docstring

⛔ 本文件的注释里**不能出现**被 grep 的规则字样：figure_check.sh 是逐行 grep
   源码文本（含注释），把禁用 API 的名字写进说明里会自己触发 CRITICAL。
"""
from _utils.plot_utils import PALETTE, save_fig, setup_style
import matplotlib.pyplot as plt


def main():
    setup_style()
    fig, ax = plt.subplots(figsize=(6.4, 4.0))
    ax.plot([1, 2, 3], [1, 2, 3], color=PALETTE[0], label="方案 A")
    ax.set_xlabel("迭代次数")
    ax.set_ylabel("目标函数值")
    ax.legend(frameon=False, labelspacing=0.35, handlelength=1.6)
    ax.axhline(2.0, color=PALETTE[1], linewidth=0.8, linestyle="--")
    save_fig(fig, "figures/fig_q1.pdf")


if __name__ == "__main__":
    main()
