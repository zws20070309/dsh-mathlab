"""反例夹具（figure 步）：出图脚本里留了整图标题 plt.title。

figure_check.sh:97-98 的硬规则：整图标题只能由 LaTeX caption 管，图内不许出现整图标题。
预期：figure_check.sh 退出码 1（rc 是 CRITICAL 计数），runChecker 映射为 status='fail'。

夹具刻意在其他方面完全合规（setup_style + PALETTE、figsize 落横图档、
无 matplotlib 默认蓝、无红绿灯 colormap、无硬编码十六进制色），
保证失败原因唯一（恰好 1 个 CRITICAL），测试不会因为夹具的其它毛病而"碰巧"变红。

⛔ 本文件（含注释与 docstring）不要出现被 grep 的禁用字面量：figure_check.sh 逐行 grep
   源码文本，把禁用 API 名字或默认蓝的十六进制值写进说明会自己触发 CRITICAL。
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
