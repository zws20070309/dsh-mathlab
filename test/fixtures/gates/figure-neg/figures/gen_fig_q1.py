"""反例夹具：图内整图标题（plt.title）。

figure_check.sh:97-99 的硬规则：整图标题必须只在 LaTeX caption 中。
预期：CRITICAL 1 处 ⇒ 退出码 1，status='fail'。

除此之外本脚本刻意完全合规（setup_style / PALETTE / save_fig /
figsize 落在横图档 6.4in / 无随机数 / 无 frameon=True），
保证失败原因唯一，测试不会因为夹具的别的问题而"碰巧"变红。
"""
from _utils.plot_utils import PALETTE, save_fig, setup_style
import matplotlib.pyplot as plt


def main():
    setup_style()
    fig, ax = plt.subplots(figsize=(6.4, 4.0))
    ax.plot([1, 2, 3], [1, 2, 3], color=PALETTE[0], label="方案 A")
    ax.set_xlabel("迭代次数")
    ax.set_ylabel("目标函数值")
    ax.legend(frameon=False)
    plt.title("图 1 结果对比")
    save_fig(fig, "figures/fig_q1.pdf")


if __name__ == "__main__":
    main()
