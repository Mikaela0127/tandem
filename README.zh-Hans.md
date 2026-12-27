[English](README.md) | 简体中文

# Tandem

> ⭐ **如果觉得 Tandem 有用，请点个 Star。** 这能让更多读者看到它。

Tandem 是一款免费、开源的 [Archive of Our Own](https://archiveofourown.org)（AO3）阅读器，
支持 Android、iOS 和 Mac，内置双语翻译，可译成简体或繁体中文。你可以用自己的密钥连接自选的翻译服务，
也可以完全在本机上翻译，无需任何账号。

> **非官方应用。** Tandem 与 AO3 及 Organization for Transformative Works（OTW）没有任何关联，
> 也未获得其认可。

Tandem 是 tbvns 所开发的 [CO3](https://github.com/tbvns/CO3)（“Client of our own”）的硬分叉，
以 GPL-3.0 授权。它是免费的：没有付费版本，也没有广告。

## 功能

**阅读 AO3**（沿用 CO3）：

- 浏览和搜索 AO3，支持高级搜索和保存的搜索预设。
- 文库与自定义分类、可按日期筛选的阅读记录，以及你常读的标签和作者的统计。
- 检查已保存作品的更新，并发送通知。
- 下载章节离线阅读，备份文库。
- 登录 AO3 后可点 Kudos、收藏书签、稍后阅读（Marked for Later）。
- 多种主题（可跟随系统的浅色或深色模式，包括适合 AMOLED 屏幕的纯黑主题）、自定义字体和文字替换。
- 阅读时可直接调整背景、亮度（Mac 除外）、字体、字号、间距和页边距；点按两侧翻一屏；在触摸屏上可左右滑动换章节、双指缩放字号。
- 为按钮等控件加上了供屏幕朗读使用的名称。
- 平板和 Mac 专用布局：侧边栏、多列作品卡片、在正文旁边打开章节和评论、键盘快捷键，窗口大小可自由调整。

**双语翻译：**

- 译文显示在每段原文下方，或只看译文，或只看原文；切换时保持阅读位置。
- 翻译服务，免费的优先：
  - **在本机翻译**，免费，无需账号：iOS 18 及以上和 Mac 使用 Apple 的翻译，Android 使用
    Google ML Kit。
  - **免费，需注册账号**：Cloudflare Workers AI、Groq、Microsoft Translator 免费层；
    其次是会过滤露骨内容的智谱 GLM 和小牛翻译。
  - **付费**：OpenAI、Claude、Gemini、DeepL、DeepSeek、通义千问（Qwen），或你填写地址的任意
    OpenAI 兼容服务。
  - 设置时会标出会过滤露骨内容的服务，并附上本项目查到的各服务数据使用说明。
- **术语表**：可用于单部作品、某个同人圈或全部作品，让人名和术语每次译法一致。可导入
  [ao3-chinese](https://github.com/V-Lipset/ao3-chinese) 格式的社区术语表，也可以从正在读的段落里添加人名。
- **整部作品翻译**：在应用打开时进行，可暂停和继续。
- **AO3 标签翻译**：在作品详情中显示，默认关闭，需要时再打开。
- **搜索结果翻译**：翻译搜索结果和其他作品列表里的标题，也可选择翻译简介；服务商可自选（免费或付费）。默认关闭。
  作品页面（包括章节标题）跟随此设置，也可以从菜单单独翻译；每条评论都可以点按翻译。
- **费用估算**：翻译较长章节或整部作品前先估算费用；按月查看用量和估算费用、任务需要占用的免费额度，
  还可以设置每月预算。
- 译文保存在本机，同一段落只需付费一次；术语表修改后，之前译好的段落可以更新。

界面提供英文、法文、简体中文、繁体中文、日文和韩文。无论界面是哪种语言，作品都翻译成简体或繁体中文。

## 在 Mac 上使用

Mac 版就是放进独立窗口的 iPad 版，有自己的菜单栏，可以用鼠标右键打开 Tandem 的菜单，打开和保存文件时使用
Mac 自己的面板。需要 Apple 芯片的 Mac 和 macOS 26 或更高版本。

Tandem 没有加入 Apple 的付费开发者计划，所以 macOS 无法核实是谁制作了这个 App，要由你自己允许后才会打开：

1. 从 [Releases 页面](https://github.com/Mikaela0127/tandem/releases)下载
   `Tandem-<版本>-mac.zip`，打开它，把 Tandem 移到“应用程序”文件夹。
2. 打开 Tandem。macOS 会说 Apple 无法验证它。点击**完成**。
3. 在**系统设置 > 隐私与安全性**里往下滚动，找到提到 Tandem 的那一行，点击**仍要打开**。
   这个按钮在第 2 步之后大约一小时内有效。确认后输入 Mac 的登录密码。

只允许你从本项目 Releases 页面下载的文件。Apple 在[这个页面](https://support.apple.com/zh-cn/102445)上说明了这些步骤。

- **更新**：退出 Tandem，把“应用程序”文件夹里的旧版换成新版，再按同样的步骤允许一次。文库和设置都会保留。
  如果你保存过翻译服务的密钥或 AO3 登录信息，macOS 会询问一次，是否让新版使用钥匙串里“Tandem”中储存的内容：
  输入 Mac 的登录密码并点击**允许**。如果点击**拒绝**，Tandem 仍会打开，但在你允许之前用不了其中储存的内容。
  下次启动时，或者在你保存、删除密钥或登录信息时，它会再次询问。
- **备份**：“时间机器”会备份文库，但不会备份译文和大部分设置。也可以在 Tandem 里创建备份：更多 > 数据和存储。
- **新章节**：在“更新”页点击刷新按钮时才会检查。Mac 上目前还不会自动检查。

## 隐私

Tandem 没有服务器，不收集任何数据：没有统计分析，没有崩溃报告，没有追踪。翻译服务的密钥保存在
iOS 钥匙串、Mac 的登录钥匙串或 Android Keystore 中，只会发给它所属的服务。你翻译的文字从你的设备直接发给你选择的服务，
适用该服务自己的条款；服务把请求重定向到别的地址时，应用不会跟随。在本机翻译不会发送文字，但 Android 上的 Google ML Kit
会向 Google 报告使用情况（不含文字）。存储了什么、发送了什么、如何删除，请见 [PRIVACY.md](PRIVACY.md)（英文）。

## 翻译与 AI

很多 AO3 作者不希望自己的作品经过 AI，有的作者也不希望作品被翻译。Tandem 是供个人阅读的辅助工具：

- 译文只留在你的设备上。Tandem 从不发布、上传、同步或分享译文，也不提供译文章节的导出。
- 设置时优先推荐不会用文字训练模型的免费选项；哪些服务或方案会这样做，说明里都会写明。
- 请尊重作者的意愿。如果作者要求读者不要翻译其作品，或不要对其作品使用 AI，请不要翻译。
  请勿转载译文。

## 从源代码构建

需要 Node.js 22（22.13 或更高）或 24（24.3 或更高），这是 React Native 0.85 和单元测试的要求
（测试使用 Node 内置的 SQLite），以及 React Native 开发环境：Android 需要 Android SDK 和 JDK，
iOS 版和 Mac 版需要装有 Xcode 和 CocoaPods 的 Mac。应用支持 Android 7.0 及以上、iOS 15.1 及以上，以及
Apple 芯片的 Mac（macOS 26 及以上）。

```sh
npm install

# Android：先启动模拟器或连接设备，然后
npx react-native run-android

# iOS：先安装 pods，再在 Xcode 中构建 CO3 workspace（scheme 为 CO3），或者
cd ios && bundle install && bundle exec pod install && cd ..
xcodebuild -workspace ios/CO3.xcworkspace -scheme CO3 -configuration Debug \
  -sdk iphonesimulator build

# Mac：像 iOS 一样装好 pods，然后构建 App 和它的 zip 文件
scripts/build-mac-app.sh

# 单元测试
npx jest
```

所有平台的 app id 均为 `io.github.mikaela0127.tandem`。部分内部名称仍沿用 CO3：Xcode workspace
和 scheme 为 `CO3`。iOS 上的本机翻译
需要运行 iOS 18 或更高版本的真机，模拟器无法使用。

## 许可证

Tandem 是自由软件，依据 GNU 通用公共许可证（GPL）第 3 版或（由你选择）任何更新的版本授权。
详见 [LICENSE](LICENSE)。

Copyright (C) 2026 Tbvns (CO3)<br>
Copyright (C) 2026 the Tandem contributors（自 2026 年 12 月从 CO3 V0.1.0-RC1 分叉以来的修改）

本程序的发布是希望它能有用，但不提供任何担保；甚至不包括适销性或特定用途适用性的默示担保。
详情请参阅 GNU 通用公共许可证。

“CO3”（“Client Of Our Own”）这一名称和 CO3 的标志版权归 Tbvns 所有，不在 GPL 授权范围内。
Tandem 不使用该名称或标志；少数内部标识符仍沿用 CO3（见“从源代码构建”）。

## 致谢

- tbvns 及其他贡献者开发的 [CO3](https://github.com/tbvns/CO3)：Tandem 所基于的 AO3 阅读器。
- [ao3-chinese](https://github.com/V-Lipset/ao3-chinese)（GPL-3.0）：术语表的文本格式、Tandem
  可导入的社区术语表索引，以及多个术语表的生效顺序。Tandem 的解析器是根据其公开的格式说明编写的。
  导入的每个术语表都保留其维护者的署名。
- [kiss-translator](https://github.com/fishjar/kiss-translator) 和
  [Read Frog](https://github.com/mengxi-ream/read-frog)（均为 GPL-3.0）：双语页面的排版参考了这些浏览器翻译扩展，
  提示词中的术语规则借鉴了 Read Frog。沉浸式翻译（Immersive Translate）的 AO3 提示词只提供了思路，
  没有复制任何内容。
- [OpenCC](https://github.com/BYVoid/OpenCC)，通过 [opencc-js](https://github.com/nk2028/opencc-js)
  使用（MIT 和 Apache-2.0）：繁体中文转换。
- Google ML Kit（Android）和 Apple 的 Translation 框架（iOS 和 macOS）：本机翻译。
- Twitter, Inc. 及其他贡献者的 [Twemoji](https://github.com/twitter/twemoji)（CC-BY 4.0）：旗帜图片。
- `package.json` 中列出的 npm 软件包，各自遵循其许可证。
