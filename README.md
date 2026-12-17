# [haoshu.dev](https://haoshu.dev/)

Haoshu 的个人主页与交互数学实验。使用 HTML、CSS 和原生 JavaScript，直接由 GitHub Pages 提供。

## 本地预览

在仓库根目录运行 `python -m http.server 8000 --bind 127.0.0.1`，打开 [本地主页](http://127.0.0.1:8000/)。无需构建或安装前端依赖。

## 页面和交互

- `index.html` 和 `styles.css` 管理首页内容、项目入口与响应式布局。
- `notebook.js` 绘制随指针变化的实验插图，控制「随手翻一页」和笔记链接。[两列波](https://haoshu.dev/#half)、[一摞扑克牌](https://haoshu.dev/#deck)、[一千个点](https://haoshu.dev/#lottery) 各自关联一组可直接打开的实验参数。
- `forest.js` 绘制细雨、萤火、雾气与点击水纹。可用左右按钮或触屏横滑切换场景，按钮聚焦时也可使用方向键。系统设置为减少动态效果时默认暂停。
- `rain-audio.js` 在用户开启雨林声后通过 Web Audio 合成立体声雨声和滴水声。
- [雨滴干涉](https://haoshu.dev/ripples.html) 由 `ripples.html`、`ripples.js` 和 `ripples.css` 实现。拖动 A、B 或用方向键移动波源，比较不同相位下的水面剖面。自由落雨支持点按、划动与 PNG 导出。
- `linear-algebra-lab.html` 提供基向量拖动、矩阵预设和变换动画。
- `fern.html`、`fern.css` 和 `fern.js` 提供分形蕨叶实验，可拖动、调节参数并导出 PNG。
- `feed.js` 读取 Supabase 公开动态，连接实时更新并处理管理员登录及发布。

## 素材

三张场景图由 OpenAI 图像生成工具创作，转码为 WebP。[Newsreader](https://fontsource.org/fonts/newsreader) 字体遵循 [SIL Open Font License 1.1](assets/newsreader-license.txt)。

首页使用[霞鹜文楷](https://github.com/lxgw/LxgwWenKai)的 [OFL 授权](assets/wenkai-license.txt)子集。新增汉字会自动回退到系统字体。
