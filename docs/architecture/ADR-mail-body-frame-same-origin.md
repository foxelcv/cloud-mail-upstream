# ADR: 邮件正文隔离框改为「同源但禁脚本」

## Status

Proposed(2026-12-29,用户批准决策卡 D1 甲方案)。验收并部署后转 Accepted。

> 部分取代 `docs/specs/mail-share/requirements.md` 的 AC-SEC-09:原文要求 sandbox **不含** `allow-scripts` 与 `allow-same-origin`。
> 取代范围**仅限 `allow-same-origin`**;「永不含 `allow-scripts`」与内层 CSP `script-src 'none'`(AC-SEC-15/16)继续有效。

## Context

邮件正文由陌生发件人控制,放在 sandbox `srcdoc` iframe 里,原先是不透明源,宿主页读不到也监听不到框内事件。
新需求要求:点击正文链接先在当前页弹窗确认;正文里高亮的验证码与邮箱可以直接点击复制。两者都需要宿主接到框内点击。

## Decision

`IFRAME_SANDBOX = 'allow-popups allow-popups-to-escape-sandbox allow-same-origin'`。

- 框内脚本由两道独立的闸挡住:sandbox 无 `allow-scripts`;内层 CSP `script-src 'none'`。
- **任何浏览器、任何理由都不得加 `allow-scripts`**:与 `allow-same-origin` 并存时,sandbox 形同虚设,只剩 CSP 一道。
- 同源后嵌套框内的链接变得可跳转(实测),所以 `iframe/frame/object/embed` 在写入 srcdoc 前移除。
- 链接确认不依赖事件监听成立:开启时外链在写入 srcdoc 前就被改写为站内确认页 `/link#…`,宿主监听只负责把它升级为页内弹窗。监听失效时落到确认页,而不是直接跳走。

## Evidence

Chrome 159 实测(2026-12-29):加 `allow-same-origin` 后宿主能拦截点击与按键;`<script>`、`onerror`、`javascript:` 均未执行;叠加分享页外层 CSP 结果相同。meta refresh 与表单提交仍被 sandbox 挡住。
WebKit 218086(未修复):Safari 与所有 iOS 浏览器在无 `allow-scripts` 时不向宿主派发框内事件,因此必须有上述确认页兜底。

## Alternatives

- **保持不透明源,一律用确认页**:隔离最强、各浏览器一致,但没有页内弹窗,正文高亮不可点。用户未选。
- **`allow-scripts` + 注入脚本 + postMessage(不同源)**:要在陌生 HTML 旁边运行脚本,且分享页外层 CSP `script-src 'self'` 会拦住内联脚本。
- **仅在 Safari 加 `allow-scripts`**(Open-Xchange、Odoo 的做法):同源 + 脚本只剩 CSP 一道闸,不接受。

## Consequences

- 登录端把 token 存在 localStorage;若将来 CSP 与 sandbox 两道同时失守,影响比不透明源更大。所以这两道必须各有测试钉住。
- Safari / iOS 上正文内高亮不可点,复制由正文上方的验证码条完成。
