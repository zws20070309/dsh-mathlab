"""正例夹具：完全合规的数据图脚本（figure_check.sh 应 rc=0）。
用途：与 figure-title 反例成对，证明"反例红 / 正例绿"不是闸随便报的。

合规点（对齐 figure_check.sh 的判据）：
  - setup_style() + PALETTE，无整图标题，无默认蓝，无红绿灯 colormap
  - figsize=(6.4, 4.0) 属横图档；图例 frameon=False；参考线用 PALETTE 色
  - 有 save_fig；标注 ≤3 处；无随机数（因此无需不确定带）

⛔ 注释里不要出现被 grep 的禁用字面量（见 figure-title 夹具说明）。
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
