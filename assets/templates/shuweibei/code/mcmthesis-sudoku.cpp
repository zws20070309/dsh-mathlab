// 骨架占位（人工补齐，非 tools-src/scaffold-sections.mjs 生成）—— 正式论文请整段替换本文件内容。
//
// 【为什么有这个文件】shuweibei/main.tex:636 用
//   \lstinputlisting[language=C++]{./code/mcmthesis-sudoku.cpp}
// 引用它，源资产里没有 code/ 目录，缺文件会让 xelatex 直接 Emergency stop。
// 这里给出**可以编译的最小示例**，不是真实求解程序，正式论文请替换。
//
// 用法提示：把真正的 C++ 源码整段粘进来，语言高亮由 main.tex 的
//   \lstinputlisting[language=C++] 参数控制，文件里不需要任何 LaTeX 标记。

#include <cstdio>
#include <vector>

// PLACEHOLDER — 占位示例，非真实求解代码。
// 说明：演示一个最小 C++ 程序，供模板结构完整、可编译试跑。
int main() {
    std::vector<int> v = {1, 2, 3};
    int total = 0;
    for (int x : v) total += x;
    std::printf("placeholder total = %d\n", total);
    return 0;
}
