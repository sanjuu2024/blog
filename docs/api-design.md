# 个人技术博客系统接口文档

## 1. 文档信息

- 项目名称：个人技术博客系统
- 文档版本：v1.0
- 文档日期：2026-04-22
- 接口版本：`/api/v1/**`
- 对应文档：[PRD.md](./PRD.md)、[database-design.md](./database-design.md)

## 2. 通用约定

### 2.1 基础路径

- 基础前缀：`/api/v1`
- 数据格式：`application/json`
- 字符集：`UTF-8`
- 时间格式：ISO 8601
  例：`2026-04-22T22:10:00+08:00`

### 2.2 接口版本管理

- 当前版本统一使用 `v1`
- 后续若出现兼容性变更，新增为 `v2`
- 原则上不同版本接口并行一段时间，避免前端一次性重构

### 2.3 鉴权方式

- Access Token：用于访问受保护接口
- Refresh Token：用于刷新登录态和退出登录
- Access Token 通过请求头传递：

```http
Authorization: Bearer <access_token>
```

说明：

- Access Token 有效期较短，P0 默认 15 分钟。
- Refresh Token 不返回给前端 JavaScript 读取，登录和刷新成功后由后端通过 `Set-Cookie` 写入 `HttpOnly` Cookie，前端刷新登录态和退出登录时由浏览器自动携带该 Cookie。
- Refresh Token Cookie 名称为 `refresh_token`，路径为 `/api/v1/auth`，只随 `/api/v1/auth/**` 请求发送；Cookie 使用 `HttpOnly`、`SameSite=Lax`，生产 HTTPS 环境应启用 `Secure`。
- Access Token 携带签发时的用户角色、状态快照和内部 `tokenVersion` claim；`tokenVersion` 不作为接口响应字段单独暴露。
- 每次解析 Access Token 后，后端优先读取 Redis 中的当前版本，缓存未命中或 Redis 不可用时回源数据库；JWT 版本与当前版本不一致时返回 `101001`。缓存有效期与 Access Token 有效期一致。
- 用户修改密码或被禁用时，后端撤销其全部活跃 Refresh Token 并递增 `tokenVersion`；修改用户角色时不撤销 Refresh Token，但仍递增 `tokenVersion`，使旧 Access Token 立即失效。
- Redis 中的 `tokenVersion` 是可重建缓存，数据库 `blog_user.token_version` 是持久化权威来源；Redis 重启或缓存丢失不会重置版本。

### 2.4 权限级别

| 权限级别 | 说明 |
| --- | --- |
| `PUBLIC` | 游客可访问，无需登录 |
| `LOGIN` | 登录用户可访问，管理员也可访问 |
| `ADMIN` | 仅管理员可访问 |

公开用户资料、文章作者资料卡等前台公开场景可以返回用户 ID，并可使用 `userId` 作为路径标识。`username` 主要作为展示字段和登录标识，注册后不可修改。

### 2.5 通用响应结构

所有接口统一返回如下结构：

```json
{
  "code": 0,
  "message": "成功",
  "data": {}
}
```

#### 响应外层字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `code` | `Integer` | 业务状态码，`0` 表示成功 | `0` |
| `message` | `String` | 业务描述信息 | `成功` |
| `data` | `Object/Array/null` | 实际返回数据 | `{}`、`[]`、`null` |

#### HTTP 状态码约定

接口响应同时使用 HTTP 状态码和响应体中的业务状态码：

- HTTP 状态码用于表达请求在协议层面的粗粒度结果，便于浏览器、Axios、网关和日志系统识别。
- 业务状态码用于表达项目内部的具体业务结果，前端应优先根据 `code` 判断精确错误原因。
- 业务错误不统一返回 HTTP `200`，而是返回与错误类型匹配的 HTTP 状态码。

| HTTP 状态码 | 含义 | 前端处理建议 |
| --- | --- | --- |
| `200` | 请求成功 | 正常读取 `data` |
| `400` | 请求参数不合法 | 展示字段校验、请求体格式或参数类型错误提示 |
| `401` | 未登录、Token 无效/过期或登录凭证错误 | 根据业务状态码决定刷新 Token、跳转登录页或提示账号密码错误 |
| `403` | 已登录但无权限，或账号被禁用 | 提示无权限或账号禁用 |
| `404` | 请求资源不存在 | 展示空状态、资源不存在或 404 提示 |
| `409` | 业务冲突 | 展示用户名/邮箱已存在、资源被占用等冲突提示 |
| `500` | 系统内部异常 | 统一提示系统异常，避免暴露服务端内部细节 |

### 2.6 常见业务状态码

以下为当前已定义的业务状态码：

| 业务状态码 | HTTP 状态码 | 消息 | 含义 |
| --- | --- | --- | --- |
| `0` | `200` | `成功` | 请求成功 |
| `199001` | `400` | `请求参数不合法` | 请求参数校验失败、请求体格式错误或字段类型不匹配 |
| `199404` | `404` | `请求资源不存在` | 请求的资源不存在 |
| `199429` | `429` | `请求过于频繁，请稍后再试` | 生产 Nginx 来源 IP 边缘限流 |
| `299001` | `500` | `系统内部异常` | 服务端出现未分类异常 |
| `101001` | `401` | `未登录或 Access Token 无效` | 访问受保护接口时未登录、Access Token 缺失、格式错误或签名无效 |
| `101002` | `401` | `Access Token 已过期` | Access Token 已过期，前端可尝试使用 Refresh Token 刷新登录态 |
| `101003` | `403` | `无权限访问` | 当前身份无权访问目标资源 |
| `101004` | `401` | `Refresh Token 无效或已过期` | Refresh Token 缺失、格式错误、签名无效、已过期、已撤销或找不到对应会话 |
| `101005` | `429` | `登录尝试过于频繁，请稍后再试` | 用户/IP 组合或来源 IP 的登录失败次数超过 Redis 限制 |
| `102001` | `404` | `用户不存在` | 指定用户不存在 |
| `102002` | `409` | `用户名已存在` | 注册或修改资料时用户名冲突 |
| `102003` | `401` | `账号或密码错误` | 登录凭证校验失败 |
| `102004` | `409` | `邮箱已存在` | 注册时邮箱冲突 |
| `102005` | `403` | `用户已被禁用` | 用户状态为禁用，不允许登录或刷新登录态 |
| `102006` | `400` | `原密码错误` | 修改密码时原密码校验失败 |
| `102007` | `403` | `当前用户不允许修改自己的角色` | 管理员修改当前登录用户自身角色时被拒绝 |
| `102008` | `403` | `当前用户不允许修改自己的状态` | 管理员修改当前登录用户自身状态时被拒绝 |
| `102009` | `409` | `隐私政策已更新，请重新打开隐私政策页面` | 注册请求提交的隐私政策版本不是当前后端版本 |
| `102010` | `400` | `邮箱验证码错误或已过期` | 注册请求未提供有效验证码 |
| `102011` | `429` | `验证码错误次数过多，请重新获取` | 同一验证码累计校验失败 5 次 |
| `102012` | `429` | `验证码请求过于频繁，请稍后再试` | 邮箱或客户端 IP 超过验证码发送频率限制 |
| `102013` | `502` | `验证码发送失败，请稍后重试` | SMTP 未接受验证码邮件 |
| `102014` | `403` | `账号已注销` | 已注销账号不能登录、刷新登录态或继续执行受保护操作 |
| `102015` | `409` | `不能注销最后一个可用管理员` | 注销操作会导致站点没有可用管理员 |
| `102016` | `403` | `管理员不能注销自己` | 管理员注销接口的目标用户不能是当前管理员 |
| `102017` | `409` | `账号已经注销` | 目标账号已经完成逻辑注销 |
| `103001` | `404` | `文章不存在` | 指定文章不存在 |
| `103002` | `404` | `文章分类不存在` | 创建、更新、筛选文章或前台展示文章时指定分类不存在 |
| `103003` | `400` | `文章只能绑定二级分类` | 创建或更新文章时绑定了一级分类 |
| `103004` | `409` | `文章分类已禁用` | 筛选文章或前台展示文章时关联分类已禁用；后台保存允许关联禁用分类 |
| `103005` | `404` | `文章标签不存在` | 创建或更新文章时指定标签不存在 |
| `103006` | `409` | `文章标签已禁用` | 前台筛选文章时指定标签已禁用；后台保存允许关联禁用标签 |
| `103007` | `409` | `文章状态流转不合法` | 创建、更新或修改文章状态时不符合状态流转规则 |
| `103008` | `404` | `文章当前不可见` | 前台访问未发布或已下线文章时，文章对前台不可见 |
| `103009` | `404` | `文章作者不存在` | 前台展示文章详情时，文章关联作者不存在 |
| `103010` | `429` | `点赞操作过于频繁，请稍后再试` | 当前文章点赞主体 60 秒内点赞/取消操作超过 30 次 |
| `104001` | `409` | `分类名称已存在` | 创建或更新分类时，同级分类下名称冲突 |
| `104002` | `409` | `该分类下存在子分类，请先删除或迁移子分类` | 删除一级分类时，该分类下仍存在二级分类 |
| `104003` | `409` | `该分类下存在文章，请先迁移文章或删除文章` | 删除二级分类时，该分类下仍有关联文章 |
| `104004` | `404` | `该分类不存在` | 指定分类不存在 |
| `104005` | `400` | `二级分类必须指定父分类` | 创建或更新二级分类时未传父分类 |
| `104006` | `400` | `一级分类不能指定父分类` | 创建或更新一级分类时传入了父分类 |
| `104007` | `400` | `父分类不存在或父分类不是一级分类` | 创建或更新二级分类时父分类不合法 |
| `104008` | `409` | `不允许更新分类的级别` | 更新分类时尝试修改一级/二级分类层级 |
| `106001` | `404` | `评论不存在` | 指定评论不存在、已删除或当前用户不可见 |
| `106002` | `409` | `文章已关闭评论` | 文章 `allow_comment = false`，不允许新增评论或回复 |
| `106003` | `409` | `回复目标不可用` | 父评论不属于当前文章、未审核通过或已不允许回复 |
| `106004` | `429` | `评论过于频繁，请稍后再试` | 同一用户对同一文章 10 秒内重复发表评论或回复 |
| `106005` | `403` | `无权操作该评论` | 普通用户删除不属于自己的评论 |
| `106006` | `409` | `评论状态流转不合法` | 后台审核动作与评论当前状态不匹配 |
| `106007` | `400` | `评论处理原因不能为空` | 后台拒绝、隐藏或删除评论时未填写处理原因 |
| `106008` | `400` | `邮箱未验证，无法订阅评论回复通知` | 评论订阅请求使用了未验证邮箱 |
| `106009` | `400` | `评论退订链接无效或已失效` | 评论退订令牌不存在或已失效 |
| `106010` | `429` | `点赞操作过于频繁，请稍后再试` | 当前评论点赞用户 60 秒内点赞/取消操作超过 30 次 |
| `107001` | `400` | `请选择需要上传的图片` | Multipart 图片为空或未携带文件 |
| `107002` | `415` | `仅支持 JPG、JPEG、PNG、WebP、GIF 和 AVIF 图片` | 图片真实文件类型不在允许范围内 |
| `107003` | `413` | `图片大小超过限制` | 头像超过 2 MB，或其他图片超过 10 MB |
| `107004` | `502` | `图片上传失败，请稍后重试` | 后端调用对象存储上传失败 |
| `107005` | `429` | `头像上传过于频繁，请稍后再试` | 同一用户每分钟超过 1 次，或每 24 小时超过 10 次头像上传 |
| `108001` | `404` | `留言不存在` | 指定留言不存在、已删除或当前用户不可见 |
| `108003` | `409` | `留言回复目标不可用` | 回复目标不是已通过的留言或回复 |
| `108004` | `429` | `留言过于频繁，请稍后再试` | 同一游客 IP 或登录用户超过留言频率限制 |
| `108005` | `403` | `无权操作该留言` | 登录用户删除不属于自己的顶层留言 |
| `108006` | `409` | `留言状态流转不合法` | 后台处理动作与留言当前状态不匹配 |
| `108007` | `400` | `留言处理原因不能为空` | 拒绝、隐藏或删除留言时未填写原因 |
| `108008` | `400` | `留言昵称不合法` | 游客昵称为空、过长或包含控制字符 |
| `108009` | `400` | `勾选回复通知时必须填写邮箱` | 游客勾选通知但未提供邮箱 |
| `108016` | `400` | `邮箱未验证，无法订阅留言回复通知` | 登录用户邮箱未验证时勾选留言回复通知 |
| `108010` | `400` | `留言退订链接无效或已失效` | 退订令牌不存在或不对应顶层留言 |
| `108011` | `409` | `批量通过的留言必须是待审核顶层留言` | 批量 ID 中包含不存在、非顶层或非待审核留言 |
| `108012` | `400` | `一次最多通过 100 条留言` | 批量通过列表超过 100 条 |
| `108013` | `500` | `留言通知邮件配置不完整` | 启用邮件通知时 SMTP 或发件配置不完整 |
| `108014` | `400` | `人机验证失败，请重试` | 游客未提交有效 Turnstile token，或验证上下文不匹配 |
| `108015` | `503` | `人机验证服务暂不可用，请稍后重试` | Cloudflare Siteverify 调用失败或服务不可用 |
| `109001` | `404` | `友链不存在` | 管理员更新或删除的友链记录不存在 |
| `109002` | `409` | `友链地址已存在` | 创建或更新友链时网站地址与其他记录冲突 |

### 2.7 分页结构

列表接口统一返回如下分页结构：

```json
{
  "records": [],
  "pageNum": 1,
  "pageSize": 10,
  "total": 35,
  "totalPages": 4,
  "hasNext": true
}
```

#### 分页字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `records` | `Array` | 当前页数据列表 | `[{...}, {...}]` |
| `pageNum` | `Integer` | 当前页码，从 1 开始 | `1` |
| `pageSize` | `Integer` | 每页条数 | `10` |
| `total` | `Long` | 总记录数 | `35` |
| `totalPages` | `Integer` | 总页数 | `4` |
| `hasNext` | `Boolean` | 是否存在下一页 | `true` |

### 2.8 枚举说明

| 枚举字段 | 可选值 | 说明 |
| --- | --- | --- |
| `role` | `ADMIN`、`USER` | 用户角色 |
| `userStatus` | `ACTIVE`、`DISABLED` | 用户状态 |
| `articleStatus` | `DRAFT`、`PUBLISHED`、`OFFLINE` | 文章状态 |
| `categoryStatus` | `ENABLED`、`DISABLED` | 分类状态 |
| `categoryLevel` | `1`、`2` | 分类层级，`1` 为一级分类，`2` 为二级分类 |
| `tagStatus` | `ENABLED`、`DISABLED` | 标签状态 |
| `commentStatus` | `PENDING`、`APPROVED`、`REJECTED`、`HIDDEN`、`DELETED` | 评论状态 |
| `commentModerationAction` | `APPROVE`、`REJECT`、`HIDE`、`DELETE` | 后台评论处理动作 |
| `messageStatus` | `PENDING`、`APPROVED`、`REJECTED`、`HIDDEN`、`DELETED` | 留言状态 |
| `messageType` | `TOP_LEVEL`、`REPLY` | 留言层级 |
| `messageModerationAction` | `APPROVE`、`REJECT`、`HIDE`、`DELETE` | 后台留言处理动作 |
| `imageUploadScene` | `ARTICLE_COVER`、`ARTICLE_CONTENT`、`ABOUT_CONTENT`、`PROJECT_COVER` | 后台图片使用场景 |

## 3. 接口总览

| 模块 | 路由 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- | --- |
| 认证 | `POST` | `/api/v1/auth/email-verification-codes` | `PUBLIC` | 发送注册邮箱验证码 |
| 认证 | `POST` | `/api/v1/auth/register` | `PUBLIC` | 用户注册 |
| 认证 | `POST` | `/api/v1/auth/login` | `PUBLIC` | 用户登录 |
| 认证 | `POST` | `/api/v1/auth/refresh` | `PUBLIC` | 刷新登录态 |
| 认证 | `POST` | `/api/v1/auth/logout` | `PUBLIC` | 用户退出登录 |
| 站点内容 | `GET` | `/api/v1/about` | `PUBLIC` | 获取关于页，未创建时返回“暂无内容” |
| 站点内容 | `GET` | `/api/v1/privacy-policy` | `PUBLIC` | 获取隐私政策和内容哈希版本 |
| 前台文章 | `GET` | `/api/v1/articles` | `PUBLIC` | 获取已发布文章分页列表 |
| 前台归档 | `GET` | `/api/v1/archives/years` | `PUBLIC` | 一次聚合获取年份及完整篇数 |
| 前台归档 | `GET` | `/api/v1/archives/articles` | `PUBLIC` | 获取紧凑文章分页 |
| 前台文章 | `GET` | `/api/v1/articles/{articleId}` | `PUBLIC` | 获取文章详情 |
| 前台评论 | `GET` | `/api/v1/articles/{articleId}/comments` | `PUBLIC` | 获取顶层评论分页列表，可选登录态用于返回本人评论 |
| 前台评论 | `POST` | `/api/v1/articles/{articleId}/comments` | `LOGIN` | 发表评论或回复 |
| 前台评论 | `GET` | `/api/v1/comments/{commentId}/replies` | `PUBLIC` | 按需获取顶层评论下的平铺回复 |
| 前台评论 | `DELETE` | `/api/v1/comments/{commentId}` | `LOGIN` | 删除自己的评论及其后代 |
| 前台分类 | `GET` | `/api/v1/categories` | `PUBLIC` | 获取启用分类列表 |
| 前台标签 | `GET` | `/api/v1/tags` | `PUBLIC` | 获取启用标签列表 |
| 前台用户 | `GET` | `/api/v1/users/{userId}/public-profile` | `PUBLIC` | 获取用户公开资料卡 |
| 前台友链 | `GET` | `/api/v1/friend-links` | `PUBLIC` | 获取固定分区及已启用友链 |
| 前台友链 | `GET` | `/api/v1/friend-links/site-profile` | `PUBLIC` | 获取友链申请页展示的本站资料 |
| 个人中心 | `GET` | `/api/v1/users/me` | `LOGIN` | 获取当前登录用户信息 |
| 个人中心 | `GET` | `/api/v1/users/me/liked-articles` | `LOGIN` | 分页获取当前用户点赞过且仍公开可见的文章 |
| 个人中心 | `PUT` | `/api/v1/users/me/profile` | `LOGIN` | 更新个人资料 |
| 个人中心 | `POST` | `/api/v1/users/me/email-verification-codes` | `LOGIN` | 发送修改邮箱验证码 |
| 个人中心 | `PUT` | `/api/v1/users/me/email` | `LOGIN` | 验证并修改当前用户邮箱 |
| 个人中心 | `PUT` | `/api/v1/users/me/password` | `LOGIN` | 修改密码 |
| 个人中心 | `DELETE` | `/api/v1/users/me` | `LOGIN` | 使用当前密码确认后注销本人账号，仅逻辑处理 |
| 后台用户 | `GET` | `/api/v1/admin/users` | `ADMIN` | 获取用户分页列表 |
| 后台用户 | `PATCH` | `/api/v1/admin/users/{userId}/status` | `ADMIN` | 修改用户状态 |
| 后台用户 | `DELETE` | `/api/v1/admin/users/{userId}` | `ADMIN` | 注销其他用户，仅逻辑处理 |
| 后台用户 | `PATCH` | `/api/v1/admin/users/{userId}/role` | `ADMIN` | 修改用户角色 |
| 后台文章 | `GET` | `/api/v1/admin/articles` | `ADMIN` | 获取后台文章分页列表 |
| 后台文章 | `GET` | `/api/v1/admin/articles/{articleId}` | `ADMIN` | 获取后台文章详情 |
| 后台文章 | `POST` | `/api/v1/admin/articles` | `ADMIN` | 创建文章 |
| 后台文章 | `POST` | `/api/v1/admin/articles/preview` | `ADMIN` | 转换未保存正文，返回实际效果预览 HTML |
| 后台文章 | `PUT` | `/api/v1/admin/articles/{articleId}` | `ADMIN` | 更新文章 |
| 后台文章 | `PATCH` | `/api/v1/admin/articles/{articleId}/status` | `ADMIN` | 修改文章状态 |
| 后台文章 | `DELETE` | `/api/v1/admin/articles/{articleId}` | `ADMIN` | 删除文章 |
| 后台站点内容 | `GET` | `/api/v1/admin/about` | `ADMIN` | 获取关于页编辑数据 |
| 后台站点内容 | `PUT` | `/api/v1/admin/about` | `ADMIN` | upsert 保存关于页 |
| 后台分类 | `GET` | `/api/v1/admin/categories` | `ADMIN` | 获取分类列表 |
| 后台分类 | `POST` | `/api/v1/admin/categories` | `ADMIN` | 创建分类 |
| 后台分类 | `PUT` | `/api/v1/admin/categories/{categoryId}` | `ADMIN` | 更新分类 |
| 后台分类 | `DELETE` | `/api/v1/admin/categories/{categoryId}` | `ADMIN` | 删除分类 |
| 后台标签 | `GET` | `/api/v1/admin/tags` | `ADMIN` | 获取标签列表 |
| 后台标签 | `POST` | `/api/v1/admin/tags` | `ADMIN` | 创建标签 |
| 后台标签 | `PUT` | `/api/v1/admin/tags/{tagId}` | `ADMIN` | 更新标签 |
| 后台标签 | `DELETE` | `/api/v1/admin/tags/{tagId}` | `ADMIN` | 删除标签 |
| 后台友链 | `GET` | `/api/v1/admin/friend-links` | `ADMIN` | 按名称、分区、状态分页查询友链 |
| 后台友链 | `POST` | `/api/v1/admin/friend-links` | `ADMIN` | 创建友链 |
| 后台友链 | `PUT` | `/api/v1/admin/friend-links/{friendLinkId}` | `ADMIN` | 更新友链、分区、状态或排序 |
| 后台友链 | `DELETE` | `/api/v1/admin/friend-links/{friendLinkId}` | `ADMIN` | 永久删除友链 |
| 后台审计日志 | `GET` | `/api/v1/admin/audit-logs` | `ADMIN` | 获取后台操作审计日志分页列表 |
| 后台安全事件 | `GET` | `/api/v1/admin/security-events` | `ADMIN` | 获取安全事件分页列表 |
| 后台评论 | `GET` | `/api/v1/admin/comments` | `ADMIN` | 获取评论审核分页列表 |
| 后台评论 | `PATCH` | `/api/v1/admin/comments/{commentId}/moderation` | `ADMIN` | 审核、隐藏或删除评论 |
| 前台留言 | `GET` | `/api/v1/messages` | `PUBLIC` | 获取留言及管理员回复分页列表，可选登录态 |
| 前台留言 | `POST` | `/api/v1/messages` | `PUBLIC` | 游客或登录用户发表顶层留言 |
| 前台留言 | `DELETE` | `/api/v1/messages/{messageId}` | `LOGIN` | 登录用户删除自己的顶层留言 |
| 前台留言 | `POST` | `/api/v1/messages/notifications/unsubscribe` | `PUBLIC` | 幂等关闭单条留言后续回复通知 |
| 后台留言 | `GET` | `/api/v1/admin/messages` | `ADMIN` | 获取留言审核分页列表 |
| 后台留言 | `PATCH` | `/api/v1/admin/messages/{messageId}/moderation` | `ADMIN` | 审核、隐藏或删除留言 |
| 后台留言 | `POST` | `/api/v1/admin/messages/{messageId}/replies` | `ADMIN` | 对已通过顶层留言进行回复 |
| 后台留言 | `PATCH` | `/api/v1/admin/messages/batch-approval` | `ADMIN` | 批量通过待审核顶层留言，最多 100 条 |
| 后台文件 | `POST` | `/api/v1/admin/files/images` | `ADMIN` | 上传文章封面、正文图片或项目封面 |

## 4. 认证模块

## 4.1 用户注册

### 4.1.1 发送注册邮箱验证码

- 路由：`POST`
- 路径：`/api/v1/auth/email-verification-codes`
- 权限：`PUBLIC`

请求体只包含合法的 `email`。验证码为 6 位数字，有效期 10 分钟；同一邮箱 60 秒内最多发送一次、
每小时最多 5 次，同一客户端 IP 每小时最多 20 次。Redis key 不保存明文邮箱或 IP，只保存身份摘要；
验证码只保存带服务端密钥的摘要和失败次数。SMTP 接受邮件后才返回成功；发送失败会清除本次验证码并
归还限流额度。邮箱已注册时直接返回 `102004`“邮箱已存在”，不生成或发送验证码；注册和邮箱修改用途均拒绝 `deleted.invalid` 保留域名及其子域名，返回 `199001`，不预占限流额度、不保存验证码或发送邮件。

### 4.1.2 提交注册

- 路由：`POST`
- 路径：`/api/v1/auth/register`
- 权限：`PUBLIC`

### 请求参数

#### Header 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `Content-Type` | `String` | 是 | 请求体类型 | `application/json` |

#### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `username` | `String` | 是 | 用户名，2-20 位，只允许英文字母、数字、下划线和短横线，不限制首字符类型，需唯一 | `alice_dev` |
| `email` | `String` | 是 | 邮箱，仅支持常见邮箱格式，不能包含空格或中文字符，需唯一 | `alice@example.com` |
| `password` | `String` | 是 | 登录密码，6-32 位；允许英文字母、数字、下划线、短横线和常用 ASCII 特殊字符，不允许中文或空白字符 | `Passw0rd!` |
| `verificationCode` | `String` | 是 | 发送到当前注册邮箱的 6 位数字验证码 | `123456` |
| `privacyPolicyVersion` | `String` | 是 | 当前隐私政策版本，必须是前端从 `/api/v1/privacy-policy` 获取的 `sha256:` 内容哈希 | `sha256:012345...` |

说明：注册时无需传入 `nickname`，服务端默认使用 `username` 初始化昵称，后续用户可在个人中心修改昵称。服务端会比较 `privacyPolicyVersion` 与当前隐私政策版本；版本不一致时返回 `102009`，前端应提示隐私政策已更新并重新打开隐私政策弹窗。
用户名注册后不可修改，前端不应提供用户名修改入口。
用户名和邮箱的唯一性均按大小写不敏感处理，但 `username` 会保留注册时输入的原始大小写用于展示。例如允许用户注册展示名 `Sanjuu`，但不允许另一个人再注册 `sanjuu`；邮箱同理，`A@example.com` 和 `a@example.com` 会识别为同一个邮箱账号，不能重复注册。

### 请求样例

```http
POST /api/v1/auth/register
Content-Type: application/json

{
  "username": "alice_dev",
  "email": "alice@example.com",
  "password": "Passw0rd!",
  "verificationCode": "123456",
  "privacyPolicyVersion": "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
}
```

### 响应参数

注册成功时，后端仅返回统一成功响应，`data` 为 `null`。前端收到成功结果后提示“注册成功，请登录”并跳转登录页。

若 `privacyPolicyVersion` 不是当前版本，返回 HTTP `409`、业务码 `102009`，提示“隐私政策已更新，请重新打开隐私政策页面”。

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": null
}
```

## 4.2 用户登录

- 路由：`POST`
- 路径：`/api/v1/auth/login`
- 权限：`PUBLIC`

### 请求参数

#### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `account` | `String` | 是 | 登录账号，必须是 2-20 位合法用户名或合法邮箱；包含 `@` 时按邮箱登录，否则按用户名登录 | `alice_dev`、`alice@example.com` |
| `password` | `String` | 是 | 登录密码，6-32 位；允许英文字母、数字、下划线、短横线和常用 ASCII 特殊字符，不允许中文或空白字符 | `Passw0rd!` |

说明：用户名和邮箱登录均按大小写不敏感处理。也就是允许用户注册展示名 `Sanjuu`，但不允许另一个人再注册 `sanjuu`；登录时输入 `sanjuu`、`SANJUU`、`Sanjuu` 都能找到同一个账号。邮箱同理，`A@example.com` 和 `a@example.com` 会识别为同一个邮箱账号。

登录失败限流由 Redis 执行：同一已知用户与来源 IP 组合 15 分钟内最多失败 5 次；同一来源 IP
15 分钟内最多失败 30 次。未知账号只计入 IP 失败次数，成功登录后清除当前用户/IP 组合的失败计数；
超限统一返回 `101005`。生产 Nginx 另按来源 IP 限制登录请求每秒 1 次、突发 5 次，边缘层超限
返回通用业务码 `199429`。

### 请求样例

```http
POST /api/v1/auth/login
Content-Type: application/json

{
  "account": "alice@example.com",
  "password": "Passw0rd!"
}
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `accessToken` | `String` | 用于访问受保护接口的令牌 | `eyJhbGciOiJIUzI1NiJ9...` |
| `accessTokenExpiresAt` | `String` | Access Token 过期时间 | `2026-04-22T22:35:00+08:00` |
| `refreshTokenExpiresAt` | `String` | Refresh Token Cookie 过期时间 | `2026-04-29T22:20:00+08:00` |
| `tokenType` | `String` | Token 类型 | `Bearer` |
| `user.id` | `Long` | 当前登录用户 ID | `10002` |
| `user.username` | `String` | 用户名 | `alice_dev` |
| `user.nickname` | `String` | 昵称 | `Alice` |
| `user.email` | `String` | 邮箱 | `alice@example.com` |
| `user.role` | `String` | 用户角色 | `USER` |
| `user.status` | `String` | 用户状态 | `ACTIVE` |
| `user.avatarUrl` | `String` | 用户头像地址 | `` |
| `user.bio` | `String` | 用户简介 | `热爱前后端开发` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiJ9.access.token",
    "accessTokenExpiresAt": "2026-04-22T22:35:00+08:00",
    "refreshTokenExpiresAt": "2026-04-29T22:20:00+08:00",
    "tokenType": "Bearer",
    "user": {
      "id": 10002,
      "username": "alice_dev",
      "nickname": "Alice",
      "email": "alice@example.com",
      "role": "USER",
      "status": "ACTIVE",
      "avatarUrl": "",
      "bio": "热爱前后端开发"
    }
  }
}
```

登录成功时，后端同时通过响应头写入 Refresh Token Cookie：

```http
Set-Cookie: refresh_token=<refresh_token>; Max-Age=604800; Path=/api/v1/auth; HttpOnly; SameSite=Lax
```

## 4.3 刷新登录态

- 路由：`POST`
- 路径：`/api/v1/auth/refresh`
- 权限：`PUBLIC`

刷新登录态采用 Refresh Token 轮转机制。Refresh Token 由浏览器通过 `refresh_token` HttpOnly Cookie 自动携带，不放在请求体中。每次刷新成功后，后端都会返回新的 Access Token，通过 `Set-Cookie` 写入新的 Refresh Token Cookie，并撤销本次请求携带的旧 Refresh Token。正常刷新只轮转当前会话，不影响同一用户在其他设备上的活跃 Refresh Token。

P0 阶段，Refresh Token 缺失、格式错误、签名无效、已过期、已撤销或找不到对应会话时，统一返回 `101004`。前端收到后清理本地登录态并引导重新登录；后端不因普通刷新失败自动撤销该用户全部活跃 Refresh Token。

登录、刷新登录态、修改密码、禁用用户和修改角色通过同一条用户记录的行锁串行执行。登录取得锁后使用最新密码和账号状态继续校验；刷新请求取得锁后会重新校验旧 Refresh Token，避免这些请求在等待锁期间账号或会话已经发生变化，却仍然签发新会话。

成功轮转的结果在 Redis 中加密缓存固定 5 秒，以旧 RT 摘要作为 key；同一旧 RT 在窗口内重试返回相同的 AT、RT 及到期时间，不生成新会话、不延长窗口。仅缓存所对应的新会话仍为 ACTIVE 且未过期、账号仍有效、签发时 tokenVersion 仍匹配时允许复用。普通撤销、退出、改密、改邮箱、禁用、注销及新会话再次轮转后不能通过旧 RT 恢复登录。所有校验在同一用户行锁内执行；缓存缺失、过期、不可解密或 Redis 不可用时仍返回 101004，不将所有 REVOKED 会话当作可重试会话。

### 请求参数

#### Cookie 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `refresh_token` | `String` | 是 | 浏览器自动携带的 Refresh Token Cookie，前端 JavaScript 不读取该值 | `eyJhbGciOiJIUzI1NiJ9.refresh.token` |

### 请求样例

```http
POST /api/v1/auth/refresh
Cookie: refresh_token=eyJhbGciOiJIUzI1NiJ9.refresh.token
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `accessToken` | `String` | 新的 Access Token | `eyJhbGciOiJIUzI1NiJ9.new.access` |
| `accessTokenExpiresAt` | `String` | 新 Access Token 过期时间 | `2026-04-22T23:05:00+08:00` |
| `refreshTokenExpiresAt` | `String` | 新 Refresh Token Cookie 过期时间 | `2026-04-29T22:50:00+08:00` |
| `tokenType` | `String` | Token 类型 | `Bearer` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiJ9.new.access",
    "accessTokenExpiresAt": "2026-04-22T23:05:00+08:00",
    "refreshTokenExpiresAt": "2026-04-29T22:50:00+08:00",
    "tokenType": "Bearer"
  }
}
```

刷新成功时，后端同时通过响应头轮转 Refresh Token Cookie：

```http
Set-Cookie: refresh_token=<new_refresh_token>; Max-Age=604800; Path=/api/v1/auth; HttpOnly; SameSite=Lax
```

## 4.4 用户退出登录

- 路由：`POST`
- 路径：`/api/v1/auth/logout`
- 权限：`PUBLIC`

说明：

- 该接口用于退出当前登录会话，不要求携带有效 Access Token
- 浏览器自动携带 `refresh_token` Cookie，后端据此定位并撤销当前会话对应的 Refresh Token
- 该接口按幂等语义处理：如果 Refresh Token 缺失、已过期、已撤销或找不到对应会话，后端也返回成功，前端只需清理本地登录态即可
- 退出成功后后端会通过 `Set-Cookie` 清除 `refresh_token` Cookie
- 若请求携带刚成功轮转且尚在 5 秒重试窗口内的旧 RT，后端在用户行锁内撤销其对应的有效新会话，之后旧 RT 和新 RT 都不能恢复登录

### 请求参数

#### Cookie 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `refresh_token` | `String` | 否 | 当前会话对应的 Refresh Token Cookie；缺失时仍按幂等退出处理 | `eyJhbGciOiJIUzI1NiJ9.refresh.token` |

### 请求样例

```http
POST /api/v1/auth/logout
Cookie: refresh_token=eyJhbGciOiJIUzI1NiJ9.refresh.token
```

### 响应参数

无业务数据返回，`data` 固定为 `null`。

退出成功时，后端同时通过响应头清除 Refresh Token Cookie：

```http
Set-Cookie: refresh_token=; Max-Age=0; Path=/api/v1/auth; HttpOnly; SameSite=Lax
```

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": null
}
```

## 5. 前台公共接口

### 5.0 归档

- 两个归档接口均要求 `timeZone` query 参数，长度最多 100，使用浏览器 `Intl.DateTimeFormat().resolvedOptions().timeZone` 返回的 IANA 命名时区（如 `Asia/Shanghai`、`America/Los_Angeles`），允许 `UTC`；缺失、空白或非 JDK 支持的命名时区返回 400/199001，不使用服务器默认时区或固定偏移兜底。
- `GET /api/v1/archives/years`：通用响应 data 为 `[{year:2026, articleCount:18}]`，年份倒序，无文章返回 `[]`；按 `timeZone` 对首次发布时间一次聚合。
- `GET /api/v1/archives/articles`：除必传的 timeZone 外，pageNum 默认 1、最小 1；pageSize 默认 10、范围 1–20。year（1–9998）、categoryId（正整数，一级或二级）、tagId（正整数）均可选且最多传一个，不传为全部；冲突或非法参数返回 400/199001。
- 分类/标签不存在或禁用时复用 103002/103004/103005/103006。合法但无文章年份返回空分页。复用 PageResult，每项只有 id、title、publishedAt、category:{id,name,level:2,parent:{id,name}}。
- 汇总和列表只含 PUBLISHED、有效启用二级分类与父分类、作者存在的文章。分页按 publishedAt DESC、id DESC，忽略置顶，不增加浏览数；年份使用 timeZone 下年初至下一年年初的半开范围，两端分别应用当时的时区规则；分类联表返回，标签 EXISTS 过滤，查询次数不随年份和页内文章数增加。
- `/archives` 为公开 HTML/SEO 页面，canonical 不含 query/hash，加入 sitemap；robots 允许 `/api/v1/archives/` 作为渲染例外，Nginx 对 JSON 保持 noindex。

## 5.1 获取已发布文章分页列表

- 路由：`GET`
- 路径：`/api/v1/articles`
- 权限：`PUBLIC`

### 请求参数

#### Query 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `pageNum` | `Integer` | 否 | 页码，默认 `1` | `1` |
| `pageSize` | `Integer` | 否 | 每页条数，默认 `10`，最大 `20` | `10` |
| `keyword` | `String` | 否 | 搜索关键词，最长 100 个字符；同时匹配标题、摘要和纯文本正文 | `Spring Boot` |
| `categoryId` | `Long` | 否 | 分类 ID，用于分类筛选。支持一级分类或二级分类；传一级分类时返回其下所有二级分类文章 | `20001`、`21001` |
| `tagIds` | `Array<Long>` | 否 | 标签 ID 列表，用于标签筛选；传多个时表示文章必须同时包含这些标签 | `[30001, 30002]` |
| `isTop` | `Boolean` | 否 | 是否置顶；`true` 只返回置顶文章，`false` 只返回非置顶文章，不传则不限制 | `true` |
| `sort` | `String` | 否 | 排序模式；`DEFAULT` 有关键词时标题命中优先、同组内按相关度排序，无关键词时置顶优先；`LATEST` 仅按首次发布时间和 ID 倒序，默认 `DEFAULT` | `LATEST` |

### 搜索规则

- `keyword` 去除首尾空白后为空时不添加搜索条件。
- 非空关键词通过 PostgreSQL `zhparser` 解析，并使用 `plainto_tsquery` 查询 `title`、`summary` 和 `content_text` 生成的全文检索向量；全文分支中多个解析后的检索词之间为 AND 关系。同时对三个字段执行不区分大小写的字面量包含匹配，两种分支命中其一即可，不以全文分支无结果为前提。字面量分支按去除首尾空白后的整段关键词匹配，`%`、`_` 和正则字符均按普通文本处理；支持 `At` 命中 `AtCoder`，`code`、`forces` 命中 `codeforces`，纯数字子串规则保持一致。
- 搜索条件可以和 `categoryId`、`tagIds`、`isTop`、`sort` 组合使用，分页结构保持不变，排序遵循下述规则。
- 仅返回 `PUBLISHED` 文章，草稿和已下线文章即使匹配关键词也不会出现在结果中。
- 全文匹配使用 `ts_headline`，仅字面量匹配也返回可选的安全标题高亮和摘要/正文片段；摘要命中优先于正文，同一字段全文命中优先使用已有全文片段。应用层保留全文词项高亮，并补全片段内不区分大小写的完整关键词高亮；分词过滤导致“二叉”只标记“叉”时，高亮仍覆盖完整“二叉”，重叠范围不生成嵌套 mark。字面量正文片段取首次命中前后各最多 50 个字符，省略部分显示省略号；不新增独立搜索接口，不改变检索条件、片段选择或排序。
- `highlightedTitle` 和 `searchSnippet` 中只有后端生成的 `<mark class="article-search-highlight">` 标签，原始文章文本在返回前会进行 HTML 转义。

### 排序规则

- `sort=DEFAULT` 或不传 `sort`：有关键词时优先展示标题命中的文章（标题全文命中或不区分大小写的整段字面量包含命中均可），同组内按全文检索相关度 DESC，再按 `isTop DESC, publishedAt DESC, id DESC` 排序；标题未命中但摘要或正文命中的文章排在其后。无关键词时按 `isTop DESC, publishedAt DESC, id DESC` 排序。
- `sort=LATEST`：不考虑标题命中、置顶和全文检索相关度，按 `publishedAt DESC, id DESC` 排序。
- `isTop` 只负责筛选，可以和任一排序模式组合使用。
- 首页置顶文章使用 `isTop=true`，首页最新文章使用 `sort=LATEST` 且不传 `isTop`，因此同一篇文章允许同时出现在两个区域。

### 请求样例

```http
GET /api/v1/articles?pageNum=1&pageSize=10&keyword=Spring%20Boot&categoryId=20001&tagIds=30001&tagIds=30002
```

首页置顶文章与最新文章请求样例：

```http
GET /api/v1/articles?pageNum=1&pageSize=4&isTop=true
GET /api/v1/articles?pageNum=1&pageSize=4&sort=LATEST
```

### 响应参数

#### data 字段说明

`data` 为分页结构，`records` 中单条记录字段如下：

说明：

- `tags` 仅返回当前启用且仍存在的关联标签。
- 若文章存在历史关联的禁用标签或已被删除的标签，前台列表响应中不返回该标签。
- 通过 Query 参数 `tagIds` 进行筛选时，传入的标签仍必须存在且启用；若标签不存在或已禁用，后端返回对应业务错误。
- 通过 Query 参数 `categoryId` 进行筛选时，传入分类必须存在且启用；若分类不存在或已禁用，后端返回对应业务错误。
- 前台文章列表仅展示所属二级分类及其父分类均存在且启用的文章。

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 文章 ID | `40001` |
| `title` | `String` | 文章标题 | `Spring Boot 双 Token 登录实践` |
| `summary` | `String` | 文章摘要 | `本文记录双 Token 的实现思路与接口设计` |
| `highlightedTitle` | `String` | 可选。搜索且标题命中时返回的安全高亮 HTML；其他场景不返回该字段 | `<mark class="article-search-highlight">Spring Boot</mark> 双 Token 登录实践` |
| `searchSnippet` | `String` | 可选。摘要命中时返回高亮摘要；仅正文命中时返回命中位置附近的高亮正文片段；仅标题命中或未搜索时不返回 | `本文记录 <mark class="article-search-highlight">双 Token</mark> 的实现思路` |
| `coverUrl` | `String` | 封面地址 | `https://cdn.example.com/cover/token.png` |
| `isTop` | `Boolean` | 是否置顶 | `true` |
| `publishedAt` | `String` | 发布时间 | `2026-04-22T23:00:00+08:00` |
| `viewCount` | `Integer` | 文章有效浏览总数 | `128` |
| `commentCount` | `Integer` | 公开评论及回复总数，复用文章 comment_count，零条返回 0 | `6` |
| `category.id` | `Long` | 文章绑定的二级分类 ID | `21001` |
| `category.name` | `String` | 二级分类名称 | `Java` |
| `category.level` | `Integer` | 分类层级，固定为 `2` | `2` |
| `category.parent.id` | `Long` | 所属一级分类 ID | `20001` |
| `category.parent.name` | `String` | 所属一级分类名称 | `技术` |
| `tags` | `Array<Object>` | 标签列表 | `[{"id":30001,"name":"JWT"}]` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "records": [
      {
        "id": 40001,
        "title": "Spring Boot 双 Token 登录实践",
        "summary": "本文记录双 Token 的实现思路与接口设计",
        "highlightedTitle": "<mark class=\"article-search-highlight\">Spring Boot</mark> 双 Token 登录实践",
        "searchSnippet": "本文记录 <mark class=\"article-search-highlight\">双 Token</mark> 的实现思路与接口设计",
        "coverUrl": "https://cdn.example.com/cover/token.png",
        "isTop": true,
        "publishedAt": "2026-04-22T23:00:00+08:00",
        "viewCount": 128,
        "commentCount": 6,
        "category": {
          "id": 21001,
          "name": "Java",
          "level": 2,
          "parent": {
            "id": 20001,
            "name": "技术"
          }
        },
        "tags": [
          {
            "id": 30001,
            "name": "JWT"
          }
        ]
      }
    ],
    "pageNum": 1,
    "pageSize": 10,
    "total": 1,
    "totalPages": 1,
    "hasNext": false
  }
}
```

## 5.2 获取文章详情

- 路由：`GET`
- 路径：`/api/v1/articles/{articleId}`
- 权限：`PUBLIC`

说明：文章详情接口和前台文章详情页均以 `articleId` 作为稳定定位标识；前台规范 URL 保持 `/articles/{articleId}`。
公开文章详情响应增加必填 `seo` 对象，结构见 16.9 节，使用本次已查询的文章生成。

文章详情返回的 `tags` 仅包含当前启用且仍存在的关联标签；历史关联的禁用标签或已被删除的标签不返回，不影响文章详情本身展示。

文章详情要求文章所属二级分类及其父分类均存在且启用；若分类不存在，返回 `ARTICLE_CATEGORY_NOT_FOUND`；若分类已禁用，返回 `ARTICLE_CATEGORY_DISABLED`，前台不展示该文章详情。

文章详情要求文章关联作者存在；若作者不存在，返回 `ARTICLE_AUTHOR_NOT_FOUND`，前台不展示该文章详情。

文章详情请求在文章公开读取成功后记录一次可能的有效浏览，并在响应中返回更新后的 `viewCount`。登录用户按
`userId` 去重，游客使用匿名 `visitor_id` HttpOnly Cookie；同一文章、同一主体一小时内只计一次。Redis
仅保存一小时去重 key；Redis 不可用时仍返回文章详情，但本次浏览不计数。有效浏览会在同一事务中原子递增
`blog_article.view_count` 和按 `Asia/Shanghai` 自然日统计的 `blog_article_daily_stat` 聚合记录。

### 请求参数

#### Path 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `articleId` | `Long` | 是 | 文章 ID | `40001` |

### 请求样例

```http
GET /api/v1/articles/40001
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 文章 ID | `40001` |
| `title` | `String` | 文章标题 | `Spring Boot 双 Token 登录实践` |
| `summary` | `String` | 文章摘要 | `本文记录双 Token 的实现思路与接口设计` |
| `contentHtml` | `String` | HTML 正文，由 Markdown 转译并经白名单清洗；保留图片 title 及无额外属性的 `<small>`、`<big>`、`<mark>` 标签，前台以纯文本图注展示图片 title。公式分隔符及 LaTeX 源保留在 HTML 文本中，由文章详情前端使用 KaTeX 排版，不改写接口或存储内容 | `<h1>公式</h1><p><mark>$2^3$</mark></p>` |
| `coverUrl` | `String` | 封面地址 | `https://cdn.example.com/cover/token.png` |
| `isTop` | `Boolean` | 是否置顶 | `true` |
| `allowComment` | `Boolean` | 是否允许新增评论和回复；关闭后已有 APPROVED 评论仍可展示 | `true` |
| `viewCount` | `Integer` | 本次详情读取完成后的文章有效浏览总数 | `128` |
| `commentCount` | `Integer` | 评论数 | `0` |
| `likeCount` | `Integer` | 点赞数 | `0` |
| `publishedAt` | `String` | 发布时间 | `2026-04-22T23:00:00+08:00` |
| `updatedAt` | `String` | 更新时间 | `2026-04-22T23:10:00+08:00` |
| `category.id` | `Long` | 文章绑定的二级分类 ID | `21001` |
| `category.name` | `String` | 二级分类名称 | `Java` |
| `category.level` | `Integer` | 分类层级，固定为 `2` | `2` |
| `category.parent.id` | `Long` | 所属一级分类 ID | `20001` |
| `category.parent.name` | `String` | 所属一级分类名称 | `技术` |
| `tags` | `Array<Object>` | 标签列表 | `[{"id":30001,"name":"JWT"}]` |
| `author.id` | `Long` | 作者用户 ID | `10001` |
| `author.username` | `String` | 作者用户名 | `ccsanjuu` |
| `author.nickname` | `String` | 作者昵称 | `sanjuu` |
| `author.avatarUrl` | `String` | 作者头像地址 | `https://cdn.example.com/avatar/1.png` |
| `author.bio` | `String` | 作者个人简介 | `专注后端和前端工程化` |
| `author.role` | `String` | 作者当前角色，用于头像徽章展示 | `ADMIN` |
| `seo` | `Object` | 与首屏 HTML 同源的 SEO 元信息，前端直接复用，结构见 16.9 节 | `{ "type": "article", "canonicalUrl": "https://blog.example.com/articles/40001", ... }` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 40001,
    "title": "Spring Boot 双 Token 登录实践",
    "summary": "本文记录双 Token 的实现思路与接口设计",
    "contentHtml": "<h1>一、背景</h1><p>这里是文章正文</p>",
    "seo": {
      "title": "Spring Boot 双 Token 登录实践 - 青禾边",
      "description": "本文记录双 Token 的实现思路与接口设计",
      "canonicalUrl": "https://blog.example.com/articles/40001",
      "imageUrl": "https://cdn.example.com/cover/token.png",
      "type": "article",
      "publishedAt": "2026-04-22T23:00:00+08:00",
      "updatedAt": "2026-04-22T23:10:00+08:00"
    },
    "coverUrl": "https://cdn.example.com/cover/token.png",
    "isTop": true,
    "allowComment": true,
    "viewCount": 128,
    "commentCount": 0,
    "likeCount": 0,
    "publishedAt": "2026-04-22T23:00:00+08:00",
    "updatedAt": "2026-04-22T23:10:00+08:00",
    "category": {
      "id": 21001,
      "name": "Java",
      "level": 2,
      "parent": {
        "id": 20001,
        "name": "技术"
      }
    },
    "tags": [
      {
        "id": 30001,
        "name": "JWT"
      }
    ],
    "author": {
      "id": 10001,
      "username": "ccsanjuu",
      "nickname": "sanjuu",
      "avatarUrl": "https://cdn.example.com/avatar/1.png",
      "bio": "专注后端和前端工程化"
    }
  }
}
```

## 5.3 获取启用分类列表

- 路由：`GET`
- 路径：`/api/v1/categories`
- 权限：`PUBLIC`

说明：

- 仅返回启用状态的分类。
- 一级分类按 `sortNo ASC, id ASC` 排序。
- 每个一级分类下的二级分类也按 `sortNo ASC, id ASC` 排序。

### 请求参数

无

### 请求样例

```http
GET /api/v1/categories
```

### 响应参数

#### data 字段说明

`data` 返回一级分类树，一级分类下包含二级分类列表；一级分类的 `parentId` 为空，二级分类的 `children` 为空数组。

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 分类 ID | `20001` |
| `parentId` | `Long` | 父分类 ID，一级分类为空，二级分类为所属一级分类 ID | `NULL`、`20001` |
| `name` | `String` | 分类名称 | `技术` |
| `level` | `Integer` | 分类层级，一级为 `1`，二级为 `2` | `1`、`2` |
| `description` | `String` | 分类描述 | `技术内容一级分类` |
| `sortNo` | `Integer` | 排序值，值越小越靠前 | `10` |
| `articleCount` | `Long` | 前台可见已发布文章数量。一级分类为其下二级分类汇总，二级分类为自身文章数 | `18` |
| `children` | `Array<Object>` | 子分类列表。一级分类下返回二级分类，二级分类返回空数组 | `[{"id":21001,"name":"Java","children":[]}]` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": [
    {
      "id": 20001,
      "parentId": null,
      "name": "技术",
      "level": 1,
      "description": "技术内容一级分类",
      "sortNo": 10,
      "articleCount": 18,
      "children": [
        {
          "id": 21001,
          "parentId": 20001,
          "name": "Java",
          "level": 2,
          "description": "Java 相关文章",
          "sortNo": 11,
          "articleCount": 6,
          "children": []
        },
        {
          "id": 21002,
          "parentId": 20001,
          "name": "算法",
          "level": 2,
          "description": "算法相关内容",
          "sortNo": 12,
          "articleCount": 4,
          "children": []
        }
      ]
    }
  ]
}
```

## 5.4 获取启用标签列表

- 路由：`GET`
- 路径：`/api/v1/tags`
- 权限：`PUBLIC`

说明：

- 该接口用于前台文章列表筛选面板、标签云等公开展示场景。
- 仅返回启用状态的标签。
- 按 `articleCount DESC, name ASC, id ASC` 排序，其中 `articleCount` 为该标签下前台可见已发布文章数量。
- 前台文章列表通过 `tagIds` 进行标签筛选；后端仍需校验传入标签是否存在且启用，避免用户手动构造 URL 访问禁用标签。

### 请求参数

无

### 请求样例

```http
GET /api/v1/tags
```

### 响应参数

#### data 字段说明

`data` 返回启用标签列表。

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 标签 ID | `30001` |
| `name` | `String` | 标签名称 | `JWT` |
| `articleCount` | `Long` | 该标签下前台可见已发布文章数量 | `8` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": [
    {
      "id": 30001,
      "name": "JWT",
      "articleCount": 8
    },
    {
      "id": 30002,
      "name": "Spring Boot",
      "articleCount": 6
    }
  ]
}
```

## 5.5 获取用户公开资料卡

- 路由：`GET`
- 路径：`/api/v1/users/{userId}/public-profile`
- 权限：`PUBLIC`

说明：公开用户资料卡用于文章作者悬浮卡、作者基础信息展示等前台场景。公开场景使用 `userId` 作为路径标识，`username` 作为展示字段。

响应包含 `role`（`ADMIN`、`USER`），表示用户当前角色。公开文章、评论和留言的作者对象同样返回 `role`，供前端统一展示管理员头像徽章；游客无作者对象，已注销用户不展示徽章。展示字段不作为接口鉴权依据。

### 请求参数

#### Path 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `userId` | `Long` | 是 | 用户 ID | `10001` |

### 请求样例

```http
GET /api/v1/users/10001/public-profile
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 用户 ID | `10001` |
| `username` | `String` | 用户名 | `ccsanjuu` |
| `nickname` | `String` | 昵称 | `sanjuu` |
| `avatarUrl` | `String` | 头像地址 | `https://cdn.example.com/avatar/1.png` |
| `bio` | `String` | 个人简介 | `专注后端和前端工程化` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 10001,
    "username": "ccsanjuu",
    "nickname": "sanjuu",
    "avatarUrl": "https://cdn.example.com/avatar/1.png",
    "bio": "专注后端和前端工程化"
  }
}
```

## 6. 个人中心接口

### 6.1 获取当前用户点赞过的文章

- 路由：`GET`
- 路径：`/api/v1/users/me/liked-articles`
- 权限：`LOGIN`

返回当前登录用户点赞过且仍为 `PUBLISHED`、所属二级分类及其一级父分类均启用的文章，按点赞时间倒序分页。
文章下线或所属分类不可见后不再出现在列表中；取消点赞后也不再出现在列表中。响应复用公开文章列表的分页结构。

## 6.1 获取当前登录用户信息

- 路由：`GET`
- 路径：`/api/v1/users/me`
- 权限：`LOGIN`

### 请求参数

#### Header 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `Authorization` | `String` | 是 | Access Token | `Bearer eyJhbGciOiJIUzI1NiJ9.access` |

### 请求样例

```http
GET /api/v1/users/me
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.access
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 用户 ID | `10002` |
| `username` | `String` | 用户名 | `alice_dev` |
| `nickname` | `String` | 昵称 | `Alice` |
| `email` | `String` | 邮箱 | `alice@example.com` |
| `role` | `String` | 用户角色 | `USER` |
| `status` | `String` | 用户状态 | `ACTIVE` |
| `avatarUrl` | `String` | 头像地址 | `` |
| `bio` | `String` | 个人简介 | `热爱前后端开发` |
| `lastLoginAt` | `String/null` | 最近登录时间；从未登录过时为空 | `2026-04-22T22:20:10+08:00` |
| `createdAt` | `String` | 注册时间 | `2026-04-22T22:20:00+08:00` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 10002,
    "username": "alice_dev",
    "nickname": "Alice",
    "email": "alice@example.com",
    "role": "USER",
    "status": "ACTIVE",
    "avatarUrl": "",
    "bio": "热爱前后端开发",
    "lastLoginAt": "2026-04-22T22:20:10+08:00",
    "createdAt": "2026-04-22T22:20:00+08:00"
  }
}
```

## 6.2 更新个人资料

- 路由：`PUT`
- 路径：`/api/v1/users/me/profile`
- 权限：`LOGIN`

### 请求参数

#### Header 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `Authorization` | `String` | 是 | Access Token | `Bearer eyJhbGciOiJIUzI1NiJ9.access` |

#### Body 参数

请求 Content-Type 为 `multipart/form-data`。头像字段可选；未上传头像时仅更新昵称或简介。

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `nickname` | `String` | 否 | 用户昵称，1-20 位，不能全为空白字符 | `Alice` |
| `bio` | `String` | 否 | 个人简介，最长 100 个字符，换行和空行均计入字符数 | `专注 Java 与前端工程化` |
| `avatar` | `binary` | 否 | 已确认的 512×512 WebP 裁剪头像，最大 2 MB | `avatar.webp` |

### 请求样例

```http
PUT /api/v1/users/me/profile
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.access
Content-Type: multipart/form-data

nickname=Alice
bio=专注 Java 与前端工程化
avatar=avatar.webp（可选）
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 用户 ID | `10002` |
| `username` | `String` | 用户名 | `alice_dev` |
| `nickname` | `String` | 更新后的昵称 | `Alice` |
| `email` | `String` | 用户邮箱 | `alice@example.com` |
| `avatarUrl` | `String` | 用户头像地址 | `` |
| `bio` | `String` | 更新后的简介 | `专注 Java 与前端工程化` |
| `updatedAt` | `String` | 更新时间 | `2026-04-22T23:20:00+08:00` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 10002,
    "username": "alice_dev",
    "nickname": "Alice",
    "email": "alice@example.com",
    "avatarUrl": "",
    "bio": "专注 Java 与前端工程化",
    "updatedAt": "2026-04-22T23:20:00+08:00"
  }
}
```

## 6.3 发送修改邮箱验证码

- 路由：`POST`
- 路径：`/api/v1/users/me/email-verification-codes`
- 权限：`LOGIN`

请求体只包含合法的新邮箱。新邮箱必须未被其他账号占用，验证码有效期 10 分钟；邮箱和客户端 IP 继续使用现有验证码发送限流规则。验证码用途与注册验证码隔离，不能交叉使用。
新邮箱属于 `deleted.invalid` 保留域名及其子域名时返回 `199001`，不预占限流额度、不保存验证码或发送邮件。

## 6.4 修改当前用户邮箱

- 路由：`PUT`
- 路径：`/api/v1/users/me/email`
- 权限：`LOGIN`

请求体包含当前密码、新邮箱和新邮箱验证码。后端在事务中锁定当前用户，重新校验当前密码、新邮箱唯一性和验证码，成功后更新 `email`、`emailVerified=true` 与 `emailVerifiedAt`。

修改邮箱成功后立即递增 `tokenVersion` 并撤销该用户全部 Refresh Token，前端清理当前登录态并要求重新登录。

## 6.5 修改密码

- 路由：`PUT`
- 路径：`/api/v1/users/me/password`
- 权限：`LOGIN`

### 请求参数

#### Header 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `Authorization` | `String` | 是 | Access Token | `Bearer eyJhbGciOiJIUzI1NiJ9.access` |

#### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `oldPassword` | `String` | 是 | 原密码，6-32 位；允许英文字母、数字、下划线、短横线和常用 ASCII 特殊字符，不允许中文或空白字符 | `Passw0rd!` |
| `newPassword` | `String` | 是 | 新密码，6-32 位；允许英文字母、数字、下划线、短横线和常用 ASCII 特殊字符，不允许中文或空白字符 | `NewPassw0rd!` |

### 请求样例

```http
PUT /api/v1/users/me/password
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.access
Content-Type: application/json

{
  "oldPassword": "Passw0rd!",
  "newPassword": "NewPassw0rd!"
}
```

### 响应参数

无业务数据返回，`data` 固定为 `null`。

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": null
}
```

## 6.6 注销当前账号

- 路由：`DELETE /api/v1/users/me`
- 权限：`LOGIN`
- Body：`{ "password": "当前密码" }`
- 必须校验当前密码；不需要再次输入邮箱验证码，不设置注销冷静期。
- 注销只更新 `deletedAt` 及账号匿名化字段，不物理删除用户或关联业务数据。
- 成功后立即递增 `tokenVersion`、撤销全部 Refresh Token、清空密码哈希、头像 URL 和个人简介。
- `username` 替换为 `deleted_<userId>`，`email` 替换为 `deleted_<userId>@deleted.invalid`，释放原用户名和邮箱。
- 注册接口不得接受 `deleted_` 用户名前缀或 `.deleted.invalid` 邮箱域名，避免占位值冲突。

## 6.7 注销作者的展示规则

- `deletedAt != null` 的作者统一显示为“账号已注销”，不返回原用户名、昵称或头像。
- 公开作者对象增加 `deleted` 标识；已注销作者返回空用户名、空头像和空简介，昵称固定为“账号已注销”。
- 评论、留言、点赞、通知、邮件投递和审计日志保留；注销不影响历史统计和关联关系。

管理员账号不能通过本人注销接口注销自己；管理员注销其他用户时不能注销自己或最后一个仍可用的管理员。

本人注销接口请求体为 `{ "password": "当前密码" }`。管理员注销接口请求体为
`{ "reason": "注销原因" }`；管理员不能注销自己，也不能注销最后一个仍可用的管理员。

## 7. 后台用户管理接口

## 7.1 注销其他用户

- 路由：`DELETE /api/v1/admin/users/{userId}`
- 权限：`ADMIN`
- Body：`{ "reason": "账号注销申请" }`
- 管理员不能注销自己，也不能注销最后一个仍可用的管理员。
- 操作必须锁定用户记录，执行 token 撤销和账号匿名化，并写入后台审计日志。

## 7.2 获取用户分页列表

- 路由：`GET`
- 路径：`/api/v1/admin/users`
- 权限：`ADMIN`

### 请求参数

#### Header 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `Authorization` | `String` | 是 | 管理员 Access Token | `Bearer eyJhbGciOiJIUzI1NiJ9.admin` |

#### Query 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `pageNum` | `Integer` | 否 | 页码，默认 `1` | `1` |
| `pageSize` | `Integer` | 否 | 每页条数，默认 `10` | `10` |
| `username` | `String` | 否 | 用户名模糊搜索，最长 20 个字符，不区分大小写，`%`、`_` 等字符按字面量匹配 | `alice` |
| `email` | `String` | 否 | 邮箱模糊搜索，最长 255 个字符，不区分大小写，`%`、`_` 等字符按字面量匹配 | `example.com` |
| `role` | `String` | 否 | 角色筛选 | `USER` |
| `status` | `String` | 否 | 状态筛选 | `ACTIVE` |

`username`、`email`、`role` 和 `status` 可以组合使用，同时传入多个条件时按 AND 关系筛选。用户名和邮箱均按不区分大小写的字面量包含关系进行模糊搜索。

排序规则：默认按 `createdAt` 倒序、`id` 倒序返回，不提供自定义排序参数。

### 请求样例

```http
GET /api/v1/admin/users?pageNum=1&pageSize=10&username=alice&email=example.com&status=ACTIVE
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
```

### 响应参数

#### data 字段说明

`data` 为分页结构，`records` 中单条记录字段如下：

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 用户 ID | `10002` |
| `username` | `String` | 用户名 | `alice_dev` |
| `nickname` | `String` | 昵称 | `Alice` |
| `email` | `String` | 邮箱 | `alice@example.com` |
| `role` | `String` | 角色 | `USER` |
| `status` | `String` | 状态 | `ACTIVE` |
| `lastLoginAt` | `String/null` | 最近登录时间；从未登录过时为空 | `2026-04-22T22:20:10+08:00` |
| `createdAt` | `String` | 注册时间 | `2026-04-22T22:20:00+08:00` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "records": [
      {
        "id": 10002,
        "username": "alice_dev",
        "nickname": "Alice",
        "email": "alice@example.com",
        "role": "USER",
        "status": "ACTIVE",
        "lastLoginAt": "2026-04-22T22:20:10+08:00",
        "createdAt": "2026-04-22T22:20:00+08:00"
      }
    ],
    "pageNum": 1,
    "pageSize": 10,
    "total": 1,
    "totalPages": 1,
    "hasNext": false
  }
}
```

## 7.3 修改用户状态

- 路由：`PATCH`
- 路径：`/api/v1/admin/users/{userId}/status`
- 权限：`ADMIN`

### 请求参数

#### Path 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `userId` | `Long` | 是 | 用户 ID | `10002` |

#### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `status` | `String` | 是 | 目标状态，仅支持 `ACTIVE`、`DISABLED` | `DISABLED` |

### 请求样例

```http
PATCH /api/v1/admin/users/10002/status
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
Content-Type: application/json

{
  "status": "DISABLED"
}
```

说明：管理员不能修改当前登录用户自身状态。状态修改为 `DISABLED` 时，后端会撤销该用户全部活跃 Refresh Token，并递增 tokenVersion 使旧 Access Token 立即失效；修改为 `ACTIVE` 时不撤销 Refresh Token，也不再次递增 tokenVersion，因为禁用时签发的旧 Token 已经失效。

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 用户 ID | `10002` |
| `status` | `String` | 更新后的状态 | `DISABLED` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 10002,
    "status": "DISABLED"
  }
}
```

## 7.4 修改用户角色

- 路由：`PATCH`
- 路径：`/api/v1/admin/users/{userId}/role`
- 权限：`ADMIN`

### 请求参数

#### Path 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `userId` | `Long` | 是 | 用户 ID | `10002` |

#### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `role` | `String` | 是 | 目标角色，仅支持 `ADMIN`、`USER` | `ADMIN` |

### 请求样例

```http
PATCH /api/v1/admin/users/10002/role
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
Content-Type: application/json

{
  "role": "ADMIN"
}
```

说明：管理员不能修改当前登录用户自身角色。角色发生变化后不直接撤销 Refresh Token，但会递增 tokenVersion 使旧 Access Token 立即失效；新的角色在使用现有 Refresh Token 刷新登录态或重新登录后生效。

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 用户 ID | `10002` |
| `role` | `String` | 更新后的角色 | `ADMIN` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 10002,
    "role": "ADMIN"
  }
}
```

## 8. 后台文章管理接口

### 未保存正文的实际效果预览

`POST /api/v1/admin/articles/preview` 仅管理员可用。请求为 `{ "contentMd": "# 标题" }`，`contentMd` 必填且不能为 null，允许空字符串以便未完成正文也可预览；不接收文章 ID，不要求标题、分类、标签或状态。响应为 `{ "code": 0, "message": "成功", "data": { "contentHtml": "<h1>标题</h1>" } }`。

复用文章保存的 Markdown 转换与白名单清洗，支持 `==文字==` 行内高亮并转换为 `<mark>`，保留公式源、图片 title 以及 `<small>`、`<big>`、`<mark>` 安全语义标签；这些标签的额外属性不放开，代码区域中的等号不作为高亮标记解析。前端以共享正文组件处理 KaTeX、图注和代码高亮。响应设置 `Cache-Control: no-store`。接口不查询或写入业务数据、不记录编辑审计、不改变发布状态、浏览量或通知；新文章、草稿、下线文章均可预览。未登录返回 401，非管理员返回 403，请求缺失或 contentMd 为 null 返回参数错误 199001。

## 8.1 获取后台文章分页列表

- 路由：`GET`
- 路径：`/api/v1/admin/articles`
- 权限：`ADMIN`

### 请求参数

#### Query 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `pageNum` | `Integer` | 否 | 页码，默认 `1` | `1` |
| `pageSize` | `Integer` | 否 | 每页条数，默认 `10` | `10` |
| `title` | `String` | 否 | 按标题模糊搜索 | `Token` |
| `categoryId` | `Long` | 否 | 分类 ID。支持一级分类或二级分类筛选；文章实际绑定的仍是二级分类 | `20001`、`21001` |
| `status` | `String` | 否 | 文章状态筛选 | `DRAFT` |
| `isTop` | `Boolean` | 否 | 是否置顶筛选 | `true` |

### 请求样例

```http
GET /api/v1/admin/articles?pageNum=1&pageSize=10&status=DRAFT
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
```

### 响应参数

#### data 字段说明

`data` 为分页结构，`records` 中单条记录字段如下：

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 文章 ID | `40001` |
| `title` | `String` | 文章标题 | `Spring Boot 双 Token 登录实践` |
| `summary` | `String` | 摘要 | `本文记录双 Token 的实现思路与接口设计` |
| `status` | `String` | 文章状态 | `DRAFT` |
| `isTop` | `Boolean` | 是否置顶 | `true` |
| `coverUrl` | `String` | 封面地址 | `https://cdn.example.com/cover/token.png` |
| `publishedAt` | `String` | 发布时间 | `2026-04-22T23:00:00+08:00` |
| `updatedAt` | `String` | 更新时间 | `2026-04-22T23:10:00+08:00` |
| `category.id` | `Long` | 文章绑定的二级分类 ID | `21001` |
| `category.name` | `String` | 二级分类名称 | `Java` |
| `category.level` | `Integer` | 分类层级，固定为 `2` | `2` |
| `category.parent.id` | `Long` | 所属一级分类 ID | `20001` |
| `category.parent.name` | `String` | 所属一级分类名称 | `技术` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "records": [
      {
        "id": 40001,
        "title": "Spring Boot 双 Token 登录实践",
        "summary": "本文记录双 Token 的实现思路与接口设计",
        "status": "DRAFT",
        "isTop": true,
        "coverUrl": "https://cdn.example.com/cover/token.png",
        "publishedAt": null,
        "updatedAt": "2026-04-22T23:10:00+08:00",
        "category": {
          "id": 21001,
          "name": "Java",
          "level": 2,
          "parent": {
            "id": 20001,
            "name": "技术"
          }
        }
      }
    ],
    "pageNum": 1,
    "pageSize": 10,
    "total": 1,
    "totalPages": 1,
    "hasNext": false
  }
}
```

## 8.2 获取后台文章详情

- 路由：`GET`
- 路径：`/api/v1/admin/articles/{articleId}`
- 权限：`ADMIN`

用于编辑回显，正文仅返回 `contentMd`；响应不包含 `contentHtml`、`contentText`。实际效果预览仍通过 `POST /api/v1/admin/articles/preview` 获取 HTML。

### 请求参数

#### Path 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `articleId` | `Long` | 是 | 文章 ID | `40001` |

### 请求样例

```http
GET /api/v1/admin/articles/40001
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 文章 ID | `40001` |
| `title` | `String` | 文章标题 | `Spring Boot 双 Token 登录实践` |
| `summary` | `String` | 摘要 | `本文记录双 Token 的实现思路与接口设计` |
| `contentMd` | `String` | Markdown 正文，供后台编辑器回显 | `# 一、背景\n...` |
| `coverUrl` | `String` | 封面地址 | `https://cdn.example.com/cover/token.png` |
| `status` | `String` | 文章状态 | `DRAFT` |
| `isTop` | `Boolean` | 是否置顶 | `true` |
| `categoryId` | `Long` | 二级分类 ID，文章只能绑定二级分类 | `21001` |
| `tagIds` | `Array<Long>` | 标签 ID 列表，便于回显编辑器 | `[30001, 30002]` |
| `allowComment` | `Boolean` | 是否允许评论 | `true` |
| `publishedAt` | `String` | 发布时间 | `null` |
| `createdAt` | `String` | 创建时间 | `2026-04-22T22:50:00+08:00` |
| `updatedAt` | `String` | 更新时间 | `2026-04-22T23:10:00+08:00` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 40001,
    "title": "Spring Boot 双 Token 登录实践",
    "summary": "本文记录双 Token 的实现思路与接口设计",
    "contentMd": "# 一、背景\n\n这里是正文",
    "coverUrl": "https://cdn.example.com/cover/token.png",
    "status": "DRAFT",
    "isTop": true,
    "categoryId": 21001,
    "tagIds": [30001, 30002],
    "allowComment": true,
    "publishedAt": null,
    "createdAt": "2026-04-22T22:50:00+08:00",
    "updatedAt": "2026-04-22T23:10:00+08:00"
  }
}
```

## 8.3 创建文章

- 路由：`POST`
- 路径：`/api/v1/admin/articles`
- 权限：`ADMIN`

### 请求参数

#### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `title` | `String` | 是 | 文章标题 | `Spring Boot 双 Token 登录实践` |
| `summary` | `String` | 否 | 文章摘要 | `本文记录双 Token 的实现思路与接口设计` |
| `contentMd` | `String` | 是 | Markdown 正文。`contentHtml` 与 `contentText` 由后端自动生成，无需前端传入 | `# 一、背景\n...` |
| `categoryId` | `Long` | 是 | 二级分类 ID，文章只能绑定二级分类 | `21001` |
| `tagIds` | `Array<Long>` | 否 | 标签 ID 列表 | `[30001, 30002]` |
| `coverUrl` | `String` | 否 | 封面地址 | `https://cdn.example.com/cover/token.png` |
| `isTop` | `Boolean` | 否 | 是否置顶，默认 `false` | `true` |
| `status` | `String` | 是 | 创建时状态，仅允许 `DRAFT` 或 `PUBLISHED`，不允许直接创建为 `OFFLINE` | `DRAFT` |
| `allowComment` | `Boolean` | 否 | 是否允许新增评论和回复；关闭后已有 APPROVED 评论仍可展示 | `true` |

### 请求样例

```http
POST /api/v1/admin/articles
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
Content-Type: application/json

{
  "title": "Spring Boot 双 Token 登录实践",
  "summary": "本文记录双 Token 的实现思路与接口设计",
  "contentMd": "# 一、背景\n\n这里是正文",
  "categoryId": 21001,
  "tagIds": [30001, 30002],
  "coverUrl": "https://cdn.example.com/cover/token.png",
  "isTop": true,
  "status": "DRAFT",
  "allowComment": true
}
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 新建文章 ID | `40001` |
| `status` | `String` | 当前文章状态 | `DRAFT` |
| `publishedAt` | `String` | 首次发布时间，草稿可为空 | `null` |
| `createdAt` | `String` | 创建时间 | `2026-04-22T23:45:00+08:00` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 40001,
    "status": "DRAFT",
    "publishedAt": null,
    "createdAt": "2026-04-22T23:45:00+08:00"
  }
}
```

## 8.4 更新文章

- 路由：`PUT`
- 路径：`/api/v1/admin/articles/{articleId}`
- 权限：`ADMIN`

### 请求参数

#### Path 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `articleId` | `Long` | 是 | 文章 ID | `40001` |

#### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `title` | `String` | 是 | 文章标题 | `Spring Boot 双 Token 登录实践` |
| `summary` | `String` | 否 | 文章摘要 | `本文记录双 Token 的实现思路与接口设计` |
| `contentMd` | `String` | 是 | Markdown 正文。`contentHtml` 与 `contentText` 由后端自动生成，无需前端传入 | `# 一、背景\n...` |
| `categoryId` | `Long` | 是 | 二级分类 ID，文章只能绑定二级分类 | `21001` |
| `tagIds` | `Array<Long>` | 否 | 标签 ID 列表 | `[30001, 30002]` |
| `coverUrl` | `String` | 否 | 封面地址 | `https://cdn.example.com/cover/token.png` |
| `isTop` | `Boolean` | 否 | 是否置顶 | `true` |
| `status` | `String` | 是 | 编辑后的状态；从未发布过的文章允许 `DRAFT` 或 `PUBLISHED`，已发布过的文章仅允许 `PUBLISHED` 或 `OFFLINE` | `PUBLISHED` |
| `allowComment` | `Boolean` | 否 | 是否允许评论 | `true` |

### 请求样例

```http
PUT /api/v1/admin/articles/40001
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
Content-Type: application/json

{
  "title": "Spring Boot 双 Token 登录实践",
  "summary": "本文记录双 Token 的实现思路与接口设计",
  "contentMd": "# 一、背景\n\n这里是更新后的正文",
  "categoryId": 21001,
  "tagIds": [30001, 30002],
  "coverUrl": "https://cdn.example.com/cover/token.png",
  "isTop": true,
  "status": "PUBLISHED",
  "allowComment": true
}
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 文章 ID | `40001` |
| `status` | `String` | 更新后的状态 | `PUBLISHED` |
| `publishedAt` | `String` | 首次发布时间，仅在文章第一次变为 `PUBLISHED` 时写入 | `2026-04-22T23:50:00+08:00` |
| `updatedAt` | `String` | 更新时间 | `2026-04-22T23:50:00+08:00` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 40001,
    "status": "PUBLISHED",
    "publishedAt": "2026-04-22T23:50:00+08:00",
    "updatedAt": "2026-04-22T23:50:00+08:00"
  }
}
```

## 8.5 修改文章状态

- 路由：`PATCH`
- 路径：`/api/v1/admin/articles/{articleId}/status`
- 权限：`ADMIN`

### 请求参数

#### Path 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `articleId` | `Long` | 是 | 文章 ID | `40001` |

#### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `status` | `String` | 是 | 目标状态；从未发布过的文章仅允许发布为 `PUBLISHED`，已发布过的文章仅允许在 `PUBLISHED` 与 `OFFLINE` 间流转 | `OFFLINE` |

### 请求样例

```http
PATCH /api/v1/admin/articles/40001/status
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
Content-Type: application/json

{
  "status": "OFFLINE"
}
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 文章 ID | `40001` |
| `status` | `String` | 更新后的状态 | `OFFLINE` |
| `updatedAt` | `String` | 更新时间 | `2026-04-22T23:55:00+08:00` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 40001,
    "status": "OFFLINE",
    "updatedAt": "2026-04-22T23:55:00+08:00"
  }
}
```

## 8.6 删除文章

- 路由：`DELETE`
- 路径：`/api/v1/admin/articles/{articleId}`
- 权限：`ADMIN`

### 请求参数

#### Path 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `articleId` | `Long` | 是 | 文章 ID | `40001` |

### 请求样例

```http
DELETE /api/v1/admin/articles/40001
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
```

### 响应参数

无业务数据返回，`data` 固定为 `null`。

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": null
}
```

## 9. 后台分类管理接口

## 9.1 获取分类列表

- 路由：`GET`
- 路径：`/api/v1/admin/categories`
- 权限：`ADMIN`

### 请求参数

#### Query 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `keyword` | `String` | 否 | 分类名称模糊搜索 | `Java` |
| `status` | `String` | 否 | 分类状态筛选 | `ENABLED` |
| `level` | `Integer` | 否 | 分类层级筛选，`1` 为一级分类，`2` 为二级分类 | `2` |
| `parentId` | `Long` | 否 | 父分类 ID，查询某个一级分类下的二级分类时使用 | `20001` |

### 返回规则

- 不传 `keyword`、`status`、`level` 和 `parentId` 时，返回完整分类树，一级分类下包含二级分类。
- 传入 `keyword`、`status`、`level` 或 `parentId` 中任一条件时，返回符合条件的平铺列表，每个节点的 `children` 为空数组；这样状态筛选可以返回父级状态不同的二级分类。
- `parentId` 与 `level=1` 不能同时使用；若同时传入，后端返回参数错误。
- `parentId` 与 `level=2` 可以同时使用，但 `level=2` 只是冗余限定。

### 请求样例

```http
GET /api/v1/admin/categories?status=ENABLED
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
```

### 响应参数

#### data 字段说明

默认返回分类树，一级分类下包含二级分类列表，二级分类的 `children` 为空数组。

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 分类 ID | `20001` |
| `parentId` | `Long` | 父分类 ID，一级分类为空 | `NULL`、`20001` |
| `level` | `Integer` | 分类层级 | `1`、`2` |
| `name` | `String` | 分类名称 | `技术`、`Java` |
| `description` | `String` | 分类描述 | `技术内容一级分类` |
| `sortNo` | `Integer` | 排序值，值越小越靠前 | `10` |
| `status` | `String` | 分类状态 | `ENABLED` |
| `articleCount` | `Long` | 关联文章数。一级分类为其下全部二级分类汇总，二级分类为自身文章数 | `18` |
| `createdAt` | `String` | 创建时间 | `2026-04-22T21:10:00+08:00` |
| `children` | `Array<Object>` | 子分类列表。一级分类下返回二级分类，二级分类返回空数组 | `[{"id":21001,"name":"Java","children":[]}]` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": [
    {
      "id": 20001,
      "parentId": null,
      "level": 1,
      "name": "技术",
      "description": "技术内容一级分类",
      "sortNo": 10,
      "status": "ENABLED",
      "articleCount": 18,
      "createdAt": "2026-04-22T21:10:00+08:00",
      "children": [
        {
          "id": 21001,
          "parentId": 20001,
          "level": 2,
          "name": "Java",
          "description": "Java 相关文章",
          "sortNo": 11,
          "status": "ENABLED",
          "articleCount": 6,
          "createdAt": "2026-04-22T21:20:00+08:00",
          "children": []
        },
        {
          "id": 21002,
          "parentId": 20001,
          "level": 2,
          "name": "算法",
          "description": "算法相关内容",
          "sortNo": 12,
          "status": "ENABLED",
          "articleCount": 4,
          "createdAt": "2026-04-22T21:21:00+08:00",
          "children": []
        }
      ]
    }
  ]
}
```

## 9.2 创建分类

- 路由：`POST`
- 路径：`/api/v1/admin/categories`
- 权限：`ADMIN`

### 请求参数

#### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `parentId` | `Long` | 否 | 父分类 ID。创建一级分类时为空，创建二级分类时必填一级分类 ID | `NULL`、`20001` |
| `level` | `Integer` | 是 | 分类层级，`1` 为一级分类，`2` 为二级分类 | `2` |
| `name` | `String` | 是 | 分类名称。一级分类全局唯一；二级分类在同一父分类下唯一 | `Java` |
| `description` | `String` | 否 | 分类描述 | `Java 相关文章` |
| `sortNo` | `Integer` | 否 | 排序值，值越小越靠前，默认 `0` | `10` |
| `status` | `String` | 否 | 分类状态，默认 `ENABLED` | `ENABLED` |

### 请求样例

```http
POST /api/v1/admin/categories
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
Content-Type: application/json

{
  "parentId": 20001,
  "level": 2,
  "name": "Java",
  "description": "Java 相关文章",
  "sortNo": 11,
  "status": "ENABLED"
}
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 分类 ID | `21001` |
| `parentId` | `Long` | 父分类 ID | `20001` |
| `level` | `Integer` | 分类层级 | `2` |
| `name` | `String` | 分类名称 | `Java` |
| `status` | `String` | 分类状态 | `ENABLED` |
| `createdAt` | `String` | 创建时间 | `2026-04-23T00:05:00+08:00` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 21001,
    "parentId": 20001,
    "level": 2,
    "name": "Java",
    "status": "ENABLED",
    "createdAt": "2026-04-23T00:05:00+08:00"
  }
}
```

## 9.3 更新分类

- 路由：`PUT`
- 路径：`/api/v1/admin/categories/{categoryId}`
- 权限：`ADMIN`

说明：

- 更新分类时不允许修改分类层级，`level` 必须与当前分类原层级保持一致。
- 若需调整分类层级，应先新建目标层级分类，再迁移相关内容后删除原分类。

### 请求参数

#### Path 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `categoryId` | `Long` | 是 | 分类 ID | `21001` |

#### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `parentId` | `Long` | 否 | 父分类 ID。一级分类为空，二级分类必须指向一级分类 | `NULL`、`20001` |
| `level` | `Integer` | 是 | 分类层级，更新时必须与当前分类原层级保持一致 | `2` |
| `name` | `String` | 是 | 分类名称 | `Java` |
| `description` | `String` | 否 | 分类描述 | `Java 相关文章` |
| `sortNo` | `Integer` | 否 | 排序值，值越小越靠前 | `5` |
| `status` | `String` | 否 | 分类状态 | `ENABLED` |

### 请求样例

```http
PUT /api/v1/admin/categories/21001
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
Content-Type: application/json

{
  "parentId": 20001,
  "level": 2,
  "name": "Java",
  "description": "Java 核心相关文章",
  "sortNo": 11,
  "status": "ENABLED"
}
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 分类 ID | `21001` |
| `parentId` | `Long` | 父分类 ID | `20001` |
| `level` | `Integer` | 分类层级 | `2` |
| `name` | `String` | 分类名称 | `Java` |
| `status` | `String` | 分类状态 | `ENABLED` |
| `updatedAt` | `String` | 更新时间 | `2026-04-23T00:06:00+08:00` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 21001,
    "parentId": 20001,
    "level": 2,
    "name": "Java",
    "status": "ENABLED",
    "updatedAt": "2026-04-23T00:06:00+08:00"
  }
}
```

## 9.4 删除分类

- 路由：`DELETE`
- 路径：`/api/v1/admin/categories/{categoryId}`
- 权限：`ADMIN`

说明：

- 删除一级分类前，必须先删除其下所有二级分类。
- 删除二级分类前，必须确认该分类下没有关联文章。

### 请求参数

#### Path 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `categoryId` | `Long` | 是 | 分类 ID | `21001` |

### 请求样例

```http
DELETE /api/v1/admin/categories/21001
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
```

### 响应参数

无业务数据返回，`data` 固定为 `null`。

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": null
}
```

## 10. 后台标签管理接口

## 10.1 获取标签列表

- 路由：`GET`
- 路径：`/api/v1/admin/tags`
- 权限：`ADMIN`

### 请求参数

#### Query 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `keyword` | `String` | 否 | 标签名称模糊搜索 | `JWT` |
| `status` | `String` | 否 | 标签状态筛选 | `ENABLED` |

### 请求样例

```http
GET /api/v1/admin/tags?status=ENABLED
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 标签 ID | `30001` |
| `name` | `String` | 标签名称 | `JWT` |
| `description` | `String` | 标签描述 | `和认证授权相关的文章标签` |
| `status` | `String` | 标签状态 | `ENABLED` |
| `articleCount` | `Long` | 关联文章数 | `5` |
| `createdAt` | `String` | 创建时间 | `2026-04-22T21:15:00+08:00` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": [
    {
      "id": 30001,
      "name": "JWT",
      "description": "和认证授权相关的文章标签",
      "status": "ENABLED",
      "articleCount": 5,
      "createdAt": "2026-04-22T21:15:00+08:00"
    }
  ]
}
```

## 10.2 创建标签

- 路由：`POST`
- 路径：`/api/v1/admin/tags`
- 权限：`ADMIN`

### 请求参数

#### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `name` | `String` | 是 | 标签名称，需唯一 | `JWT` |
| `description` | `String` | 否 | 标签描述 | `和认证授权相关的文章标签` |
| `status` | `String` | 否 | 标签状态，默认 `ENABLED` | `ENABLED` |

### 请求样例

```http
POST /api/v1/admin/tags
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
Content-Type: application/json

{
  "name": "JWT",
  "description": "和认证授权相关的文章标签",
  "status": "ENABLED"
}
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 标签 ID | `30001` |
| `name` | `String` | 标签名称 | `JWT` |
| `status` | `String` | 标签状态 | `ENABLED` |
| `createdAt` | `String` | 创建时间 | `2026-04-23T00:12:00+08:00` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 30001,
    "name": "JWT",
    "status": "ENABLED",
    "createdAt": "2026-04-23T00:12:00+08:00"
  }
}
```

## 10.3 更新标签

- 路由：`PUT`
- 路径：`/api/v1/admin/tags/{tagId}`
- 权限：`ADMIN`

### 请求参数

#### Path 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `tagId` | `Long` | 是 | 标签 ID | `30001` |

#### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `name` | `String` | 是 | 标签名称 | `JWT` |
| `description` | `String` | 否 | 标签描述 | `认证授权相关文章` |
| `status` | `String` | 否 | 标签状态 | `ENABLED` |

### 请求样例

```http
PUT /api/v1/admin/tags/30001
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
Content-Type: application/json

{
  "name": "JWT",
  "description": "认证授权相关文章",
  "status": "ENABLED"
}
```

### 响应参数

#### data 字段说明

| 字段名称 | 字段类型 | 字段解释 | 业务例子 |
| --- | --- | --- | --- |
| `id` | `Long` | 标签 ID | `30001` |
| `name` | `String` | 标签名称 | `JWT` |
| `status` | `String` | 标签状态 | `ENABLED` |
| `updatedAt` | `String` | 更新时间 | `2026-04-23T00:13:00+08:00` |

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "id": 30001,
    "name": "JWT",
    "status": "ENABLED",
    "updatedAt": "2026-04-23T00:13:00+08:00"
  }
}
```

## 10.4 删除标签

- 路由：`DELETE`
- 路径：`/api/v1/admin/tags/{tagId}`
- 权限：`ADMIN`

### 请求参数

#### Path 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 | 业务例子 |
| --- | --- | --- | --- | --- |
| `tagId` | `Long` | 是 | 标签 ID | `30001` |

### 请求样例

```http
DELETE /api/v1/admin/tags/30001
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.admin
```

### 响应参数

无业务数据返回，`data` 固定为 `null`。

### 响应样例

```json
{
  "code": 0,
  "message": "成功",
  "data": null
}
```

## 11. 评论接口

### 11.0 预置表情目录

该目录由文章评论和留言板共用，保留历史路径 `/api/v1/comments/stickers`，不新增留言专用接口。当前按库 ID 顺序提供哔哩哔哩 2233娘（2233）、Alus（alus）、暹罗猫小豆泥（azuki）、Bangumi 娘（bangumi）、哔哩哔哩小电视（bilibili）、哔哩哔哩表情（bmoji）、叶え（かなえ）（kanae）、夏目友人帐（natsume）、QQ（qq）、蛆音娘（qyn）、关于我转生变成史莱姆这档事（rimuru）、齐木楠雄的灾难（saikikusuo）、鲨猫（sharkitty）、撕梓咩（suzume）、微信（wechat）共 15 个库、791 个表情。展示名称可调整，既有库 ID 和标记保持稳定；v1.3.0 将 bilibili 资源前缀从 bb_ 改为 btv_，bangumi 从 Bangumi_ 改为 bangumi_，URL 以生成目录为准，前后端需同步部署。

`GET /api/v1/comments/stickers`，权限 PUBLIC。返回通用响应，data 为表情库数组；每库包含 `id`、`name`、`iconUrl`、`items`，每项包含 `token`（例如 `[sticker:bilibili:doge]`）、`name`（沿用清单 item 名）、`url`（同源 `/stickers/...` 路径）。图片与库图标 URL 均附带 `?v=图片文件 SHA-256 前 16 位`，文件内容不变则版本不变；查询参数不参与 token，不随部署时间随机变化。目录由前端 public/stickers 下的各库 info.json 按原顺序生成至后端资源，不提供写接口。前端可按 VITE_STICKER_BASE_URL 将 `/stickers/` 替换为独立 HTTPS CDN 基址，保留编码后的库 ID、文件名和版本参数；接口本身不返回环境相关域名。前端缓存当前应用会话的成功目录，加载失败可重试；失败时普通文本评论仍可提交，无法确认的标记按普通文本计数和展示。

前台评论读取与创建响应的 content 保留标记；后台审核列表 content 转为 `[表情名]`，评论回复通知的 content / originalContent 与邮件只提供文字替代，不解析 HTML。通知快照超过 2000 字符时截断并加省略号，完整评论不受影响。

每库还可返回可选的 `minHeightRem` 正数，单位 rem，来自对应 info.json；未配置时不返回，前端默认 1.5rem。alus 配置为 2rem，natsume 为 4rem，2233 为 2.5rem，azuki、bangumi、kanae、qyn、rimuru、saikikusuo、sharkitty 和 suzume 为 3rem。该字段统一控制正文与选择器中表情图片的最小显示高度，选择器列宽随高度调整；正方形图片按相同宽高显示，其他图片保持原比例，底部库切换图标保持 1.5rem。该字段不改变表情标记或存储结构；生成脚本拒绝非数值、非有限数或非正数。

## 11.1 获取顶层评论分页列表

- 路由：`GET`
- 路径：`/api/v1/articles/{articleId}/comments`
- 权限：`PUBLIC`，可选携带 Access Token

该接口只返回顶层评论、`APPROVED` 回复数量和当前请求者是否存在可见回复，不直接携带回复记录。游客只看到 `APPROVED` 评论；登录用户还可以看到自己发表的 `PENDING`、`REJECTED` 评论及处理原因。顶层评论按 `created_at DESC, id DESC` 排序。

不携带 Access Token 时按游客身份处理；请求一旦携带 Token，Token 无效或过期必须返回 HTTP `401`，不能静默降级为游客，否则会隐藏当前用户自己的非公开评论。

### 请求参数

| 参数位置 | 字段名称 | 字段类型 | 必填 | 字段解释 |
| --- | --- | --- | --- | --- |
| Path | `articleId` | `Long` | 是 | 已发布文章 ID |
| Query | `pageNum` | `Integer` | 否 | 页码，默认 `1` |
| Query | `pageSize` | `Integer` | 否 | 每页条数，默认 `10`，最大 `20` |

### 响应参数

`data` 使用通用分页结构。顶层评论返回 `id`、`articleId`、`content`、`status`、`moderationReason`、`author`、`replyCount`、`hasVisibleReplies`、`isMine` 和 `createdAt`。`replyCount` 只统计该顶层评论下状态为 `APPROVED` 的全部层级回复；登录用户仍可以看到自己处于 `PENDING`、`REJECTED` 状态的回复，但这些回复不计入数量。`hasVisibleReplies` 表示当前请求者是否至少可以看到一条回复，用于在仅有本人未通过回复时保留展开入口。

## 11.2 获取顶层评论下的回复

- 路由：`GET`
- 路径：`/api/v1/comments/{commentId}/replies`
- 权限：`PUBLIC`，可选携带 Access Token

`commentId` 必须指向顶层评论。接口返回该顶层评论下所有层级的可见回复，并平铺为一个列表；`parentId` 保留直接父评论关系，`replyToUser` 用于显示直接被回复的用户。当前作者角色为管理员且直接回复该顶层评论的回复优先，其余回复统一按 `created_at ASC, id ASC` 排序。

不携带 Access Token 时按游客身份处理；请求一旦携带 Token，Token 无效或过期必须返回 HTTP `401`，不能静默降级为游客，否则会隐藏当前用户自己的非公开回复。

首次展开默认请求 `limit=5`；之后把响应中的非空 `nextCursor` 原样传回并使用 `limit=10` 继续加载。`cursor` 是服务端生成的不透明字符串，前端不得解析或自行构造。

### 请求参数

| 参数位置 | 字段名称 | 字段类型 | 必填 | 字段解释 |
| --- | --- | --- | --- | --- |
| Path | `commentId` | `Long` | 是 | 顶层评论 ID |
| Query | `limit` | `Integer` | 否 | 本次获取条数，首次默认 `5`，最大 `20` |
| Query | `cursor` | `String` | 否 | 上一次响应返回的游标；首次请求不传 |

### 响应参数

响应包含 `records`、`nextCursor` 和 `hasNext`。单条回复包含顶层评论的公共字段，并额外返回 `parentId`、`rootId` 和 `replyToUser`。

## 11.3 发表评论或回复

- 路由：`POST`
- 路径：`/api/v1/articles/{articleId}/comments`
- 权限：`LOGIN`

`parentId` 为空时创建顶层评论；传入时创建回复。回复目标必须属于当前文章且状态为 `APPROVED`。普通用户新评论和回复创建为 `PENDING`，审核前只对作者本人和管理员可见；管理员新评论和回复直接创建为 `APPROVED`，不产生审核人和审核时间。

### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 |
| --- | --- | --- | --- |
| `content` | `String` | 是 | 文本与预置表情标记；去除首尾空白后展示长度 `1-1000`，有效目录标记计 1，其他文本按 UTF-16 单元计数；每条最多 20 个有效表情（重复逐个计数），未知标记仅按文本计数；原始字符串最多 2260 单元 |
| `parentId` | `Long` | 否 | 直接父评论 ID；不传表示顶层评论 |
| `notifyOnReply` | `Boolean` | 否 | 是否订阅当前评论的直接回复邮件；仅当前账号邮箱已验证时允许为 `true` |

### 响应规则

- 顶层评论的 `parentId`、`rootId` 均为空；回复的 `rootId` 指向所属顶层评论。
- 普通用户返回创建后的 `PENDING` 评论，供作者立即看到审核状态；管理员返回直接通过的 `APPROVED` 评论。
- 同一用户对同一文章 10 秒内只能成功创建一条评论或回复，超限返回 HTTP `429` 和业务码 `106004`。
- `allowComment=false` 时返回 HTTP `409` 和业务码 `106002`，已有评论仍可读取和删除。

## 11.4 退订评论直接回复通知

- 路由：`POST /api/v1/comments/notifications/unsubscribe`
- 权限：`PUBLIC`
- Body：`{ "token": "..." }`。令牌只对应一条评论，重复提交已退订令牌仍返回成功；令牌无效返回业务码 `106009`。
- 退订只关闭该评论未来的直接回复邮件，不影响站内通知和其他评论订阅。

## 11.5 删除自己的评论

- 路由：`DELETE`
- 路径：`/api/v1/comments/{commentId}`
- 权限：`LOGIN`

用户只能删除自己的评论。删除采用逻辑删除，并在同一事务中把目标评论及其全部后代标记为 `DELETED`；所有被删除且原为 `APPROVED` 的记录均从文章 `comment_count` 中扣除。成功时返回 `deletedApprovedCount`，表示本次实际扣减的已通过评论数量。

## 11.6 获取后台评论分页列表

- 路由：`GET`
- 路径：`/api/v1/admin/comments`
- 权限：`ADMIN`

支持 `pageNum`、`pageSize`、`articleId`、`userId`、`status`、`type`、`createdAtFrom` 和 `createdAtTo` 查询参数；`type` 可取 `TOP_LEVEL`、`REPLY`。列表按 `created_at DESC, id DESC` 排序，记录返回文章、作者、层级、审核与删除信息。

### 请求参数

| 参数位置 | 字段名称 | 字段类型 | 必填 | 字段解释 |
| --- | --- | --- | --- | --- |
| Query | `pageNum` | `Integer` | 否 | 页码，默认 `1` |
| Query | `pageSize` | `Integer` | 否 | 每页条数，默认 `10` |
| Query | `articleId` | `Long` | 否 | 文章 ID |
| Query | `userId` | `Long` | 否 | 评论用户 ID |
| Query | `status` | `String` | 否 | 评论状态 |
| Query | `type` | `String` | 否 | 评论层级类型：`TOP_LEVEL`、`REPLY` |
| Query | `createdAtFrom` | `String` | 否 | 创建时间范围开始，ISO 8601 时间 |
| Query | `createdAtTo` | `String` | 否 | 创建时间范围结束，ISO 8601 时间 |

## 11.7 审核、隐藏或删除评论

- 路由：`PATCH`
- 路径：`/api/v1/admin/comments/{commentId}/moderation`
- 权限：`ADMIN`

### Body 参数

| 字段名称 | 字段类型 | 必填 | 字段解释 |
| --- | --- | --- | --- |
| `action` | `String` | 是 | `APPROVE`、`REJECT`、`HIDE` 或 `DELETE` |
| `reason` | `String` | 条件必填 | 最长 255 个字符；拒绝、隐藏、删除时必填，通过时不传 |

### 状态流转

| 当前状态 | 允许动作 | 目标状态 |
| --- | --- | --- |
| `PENDING` | `APPROVE`、`REJECT`、`DELETE` | `APPROVED`、`REJECTED`、`DELETED` |
| `REJECTED` | `APPROVE`、`DELETE` | `APPROVED`、`DELETED` |
| `APPROVED` | `HIDE`、`DELETE` | `HIDDEN`、`DELETED` |
| `HIDDEN` | `APPROVE`、`DELETE` | `APPROVED`、`DELETED` |
| `DELETED` | 无 | 不允许继续处理 |

通过、拒绝、隐藏成功后写入 `reviewedBy`、`reviewedAt`；拒绝、隐藏、删除保存 `moderationReason`，通过时清空该字段。管理员删除写入 `deletedBy`、`deletedAt`，不清空历史 `reviewedBy`、`reviewedAt`。状态变化、子树逻辑删除、`comment_count` 更新和后台操作审计日志必须保持事务一致性。管理员不能修改评论正文。

## 11.8 P2 评论直接回复邮件通知（已实现）

- 创建评论请求增加可选的 `notifyOnReply` 字段，并补充评论退订接口：`POST /api/v1/comments/notifications/unsubscribe`
- `notifyOnReply=true` 表示当前登录用户订阅这条新评论未来的直接回复，收件地址使用账号邮箱
- 只有其他用户创建的直接回复变为 `APPROVED` 后才触发通知；自己回复自己不发送
- 退订操作以单条评论为范围且保持幂等，不影响其他评论订阅
- 评论通知和留言通知均发送 `multipart/alternative`：`text/plain` 与 `text/html` 内容语义一致，客户端自行选择可渲染版本
- HTML 正文中的昵称、文章标题、评论及回复必须转义；链接使用绝对 HTTPS 地址，不依赖 JavaScript、外部 CSS 或表单

## 12. 留言接口

### 12.1 获取留言分页列表

- 路由：`GET /api/v1/messages`
- 权限：`PUBLIC`，可选携带 Access Token
- 只分页返回顶层留言；每条顶层留言携带已通过的管理员回复。游客只能看到 `APPROVED`，登录用户还可看到自己 `PENDING`、`REJECTED` 的顶层留言。
- 顶层留言仅当前 `is_pinned=true` 的公告优先，其余公告和普通留言统一按 `created_at DESC, id DESC` 排序；同一父留言下的回复按 `created_at ASC, id ASC` 排序，不返回邮箱。
- 公告是管理员发表的留言板顶层内容，不单独提供公告页，不进入站内通知中心，也不生成用户收件记录。
- 不携带 Access Token 时按游客身份处理；请求一旦携带 Token，Token 无效或过期必须返回 HTTP `401`，不能静默降级为游客，否则会隐藏当前用户自己的非公开留言。

### 12.2 发表留言

- 路由：`POST /api/v1/messages`
- 权限：`PUBLIC`，可选携带 Access Token
- 游客必须填写 1-20 个字符昵称；邮箱可选，勾选 `notifyOnReply` 时必填且格式合法。登录用户忽略昵称和邮箱输入，使用当前账号资料快照；勾选 `notifyOnReply` 时必须完成邮箱验证，否则返回 `108016`。
- 内容支持纯文本及预置表情，去除首尾空白后展示长度 1-1000；有效目录标记计 1，其余按 UTF-16 单元计数，每条最多 20 个有效表情，原始字符串最多 2260 单元。未知标记按文本计数与展示，不解析 HTML 或 Markdown；普通用户和游客为 `PENDING`，管理员为 `APPROVED`。
- 公开列表、发表及其他写入响应的 content 保留原标记，前台复用评论表情目录渲染；历史有效标记同样显示为图片，无需数据迁移。
- 游客按 IP 每 30 秒 1 条、每小时最多 10 条，登录用户按用户 ID执行相同 Redis 原子限流。
- 游客还必须提交 `turnstileToken`，服务端向 Cloudflare Siteverify 校验 token、请求 IP、配置的 hostname 和 action；登录用户和管理员不要求该字段。验证失败返回统一业务错误，不保存 token，也不返回 Cloudflare 原始错误。
- 不携带 Access Token 时按游客请求校验；请求一旦携带 Token，Token 无效或过期必须返回 HTTP `401`，由前端刷新登录态后重试，不能降级为游客后再校验游客昵称。

### 12.3 删除自己的留言

- 路由：`DELETE /api/v1/messages/{messageId}`
- 权限：`LOGIN`
- 只能删除自己的顶层留言，采用逻辑删除；管理员回复一并标记为 `DELETED`。操作幂等性不对外承诺，目标不存在或已删除返回资源不存在。

### 12.4 退订留言回复通知

- 路由：`POST /api/v1/messages/notifications/unsubscribe`
- 权限：`PUBLIC`
- Body：`{ "token": "..." }`。令牌为随机不透明值，仅对应一条顶层留言。令牌无效返回 `MESSAGE_UNSUBSCRIBE_TOKEN_INVALID`；重复提交已退订令牌仍返回成功。
- 前端退订页面的 GET 只展示确认信息，POST 后才修改通知状态；只影响未来回复。

### 12.5 获取后台留言分页列表

- 路由：`GET /api/v1/admin/messages`
- 权限：`ADMIN`
- 支持 `pageNum`、`pageSize`、`messageId`、`userId`、`guestNickname`、`guestEmail`、`content`、`status`、`type`、`createdAtFrom`、`createdAtTo`。后台响应可返回私有邮箱、通知开关、审核与删除信息。
- 列表 content 将有效表情标记转为 `[表情名]`，只提供审核用纯文本；内容筛选仍匹配数据库原文，不增加图片 HTML。

### 12.6 审核、隐藏或删除留言

- 路由：`PATCH /api/v1/admin/messages/{messageId}/moderation`
- 权限：`ADMIN`
- Body 与评论审核相同，动作是 `APPROVE`、`REJECT`、`HIDE`、`DELETE`；拒绝、隐藏、删除必须提供原因。删除顶层留言时其管理员回复一起逻辑删除，删除单条回复不影响顶层留言。
- 状态流转与评论一致：`PENDING` 可通过、拒绝或删除，`APPROVED` 可隐藏或删除，`REJECTED`、`HIDDEN` 可重新通过或删除，`DELETED` 为终态。

### 12.7 管理员回复留言

- 路由：`POST /api/v1/admin/messages/{messageId}/replies`
- 权限：`ADMIN`
- `messageId` 必须是已通过的顶层留言。管理员回复直接为 `APPROVED`，管理员可对同一留言发表多条回复。事务提交后按该留言的通知开关异步发送 `multipart/alternative` 邮件，同时携带 `text/plain` 与 `text/html`。
- 回复及公告沿用顶层留言相同的展示字数、表情数量及原始长度限制。站内通知的 content / originalContent 和回复邮件均将有效标记转为 `[表情名]`，HTML 邮件继续转义；通知快照最多 2000 字符，超出截断并加省略号，管理员消息不解析表情。

### 12.8 批量通过留言

- 路由：`PATCH /api/v1/admin/messages/batch-approval`
- 权限：`ADMIN`
- Body：`{ "messageIds": [90001, 90002] }`，不能为空且最多 100 个。所有 ID 必须是 `PENDING` 顶层留言，否则整批失败；成功后统一写入审核管理员和审核时间。

## 12.9 后台操作审计日志

用户资源的 `DELETE` 表示账号注销，表格展示“注销”；其他资源展示“删除”。通用操作筛选使用
“删除 / 注销”，查询参数和返回的 `action` 仍为 `DELETE`，不修改历史审计记录。

### 12.9.1 获取审计日志分页列表

- 路由：`GET`
- 路径：`/api/v1/admin/audit-logs`
- 权限：`ADMIN`

支持 `pageNum`、`pageSize`、`operatorId`、`resourceType`、`resourceId`、`action`、`result`、`createdAtFrom` 和 `createdAtTo` 查询参数。列表按 `created_at DESC, id DESC` 排序。

响应记录包含操作者用户名快照、目标资源、操作明细、执行结果、失败业务码、失败说明、请求方法、请求路径和操作时间。审计日志只允许追加和查询，不提供修改或删除接口。

审计记录不包含请求体、query 参数、密码、Token、邮箱、评论或留言正文、文件原名等敏感数据。后台写操作成功时，业务数据和 SUCCESS 日志在同一事务中提交；业务失败在原事务回滚后以独立事务记录 FAILURE。

#### Query 参数

| 参数位置 | 字段名称 | 字段类型 | 必填 | 字段解释 |
| --- | --- | --- | --- | --- |
| Query | `pageNum` | `Integer` | 否 | 页码，默认 `1` |
| Query | `pageSize` | `Integer` | 否 | 每页条数，默认 `10` |
| Query | `operatorId` | `Long` | 否 | 操作者用户 ID |
| Query | `resourceType` | `String` | 否 | `USER`、`ARTICLE`、`CATEGORY`、`TAG`、`COMMENT`、`MESSAGE`、`NOTIFICATION`、`FILE` 或 `ABOUT_PAGE` |
| Query | `resourceId` | `String` | 否 | 目标资源 ID、批量 ID 列表或对象 URL，支持模糊匹配 |
| Query | `action` | `String` | 否 | 操作类型 |
| Query | `result` | `String` | 否 | `SUCCESS` 或 `FAILURE` |
| Query | `createdAtFrom` | `String` | 否 | 创建时间范围开始，ISO 8601 时间 |
| Query | `createdAtTo` | `String` | 否 | 创建时间范围结束，ISO 8601 时间 |

## 12.10 后台安全事件日志

- 路由：`GET /api/v1/admin/security-events`
- 权限：`ADMIN`
- 支持按 `eventType`、`outcome`、`userId`、`createdAtFrom`、`createdAtTo` 和通用分页参数筛选。
- 列表按 `createdAt DESC, id DESC` 排序，返回 `userId`、`actorId`、原始账号 `account`、来源 `ip`、原始 `userAgent`、`requestMethod`、不含 query 的 `requestPath`、原因描述和事件时间。
- 同时返回目标用户的 `userUsername`、`userNickname`、`userDeleted` 和操作者的 `actorUsername`、`actorNickname`、`actorDeleted`。资料来自当前用户记录；未关联或用户记录不存在时为 null；已注销时注销标记为 true，返回当前占位用户名 `deleted_用户ID`，昵称为 null，后台使用注销样式展示“账号已注销（deleted\_用户ID）”。
- 后台有目标用户时优先展示昵称、用户名和 ID，不重复展示原始账号；操作者仅在 `actorId` 有值时展示。无目标用户但有 `account` 时展示账号，验证码事件展示邮箱；两者均无时显示“未关联用户”。登录失败原因沿用事件描述，不根据账号值猜测其是否存在。
- `browser`、`operatingSystem`、`device` 为 User-Agent 的可读解析结果；历史记录没有原始字段时返回 null，后台显示“未记录”。原始 User-Agent 可完整查看。
- `userId` 为可信关联的目标用户；`actorId` 仅为管理员操作其他用户时的操作者，自身操作为空。刷新失败区分缺失、格式/签名错误、过期、类型或声明错误、会话不存在、已撤销、会话过期和摘要不匹配；仅签名可信且为 Refresh Token 时关联用户 ID，公开错误码不变。
- 安全事件只允许追加和查询，不提供修改、删除或导出接口；不得保存密码、验证码、Token、Authorization、Cookie、SMTP/OSS 密钥、完整请求/响应正文或异常堆栈。
- 正常刷新成功仅计运行时指标，RT 缺失不记录安全事件；其他刷新失败仍逐条记录。系统自动清理超过 90 天的事件，以及已过期超过 7 天的认证会话；接口错误码及 RT 轮转语义不变。

## 13. 图片上传接口

图片上传使用 `multipart/form-data`，由后端校验并中转上传到阿里云 OSS 公共读 Bucket。前端不得接触对象存储 AccessKey。支持 JPEG（`.jpg`、`.jpeg`）、PNG、WebP、GIF 和 AVIF（`.avif`，`image/avif`），不支持 SVG；后端以文件真实内容识别结果为准，不信任客户端文件扩展名或 Content-Type。AVIF 要求完整且结构有效的 ftyp 头声明 avif 或 avis 品牌，兼容品牌同样可识别，不泛化接受 MP4/HEIC。

上传对象使用不可变 UUID key，并通过配置的自定义公开域名返回完整 URL。P1 不压缩、不转换格式、不生成缩略图，也不自动删除被替换或失去引用的 OSS 对象。

### 13.1 个人资料头像上传

头像通过 `PUT /api/v1/users/me/profile` 的可选 `avatar` multipart 字段提交，不再单独提供头像上传接口。上传仅发生在用户点击“保存公开资料”时；服务端校验并上传 OSS 后，与资料字段一起更新用户记录。裁剪确认本身不调用后端。

裁剪结果为 512×512 WebP，最大 2 MB；动画 GIF 按当前显示帧生成静态图片。头像上传仍使用同一用户每分钟最多 1 次、每 24 小时最多 10 次的 Redis 限流规则。OSS 上传成功但数据库更新失败时，头像地址不生效；未引用 OSS 对象按现有资源保留规则处理。

### 13.2 上传后台图片

- 路由：`POST`
- 路径：`/api/v1/admin/files/images`
- 权限：`ADMIN`
- Content-Type：`multipart/form-data`

请求字段：

| 位置 | 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- | --- |
| Form Data | `file` | `binary` | 是 | 图片文件，最大 10 MB |
| Form Data | `scene` | `String` | 是 | `ARTICLE_COVER`、`ARTICLE_CONTENT` 或 `ABOUT_CONTENT`；`PROJECT_COVER` 为未来项目模块预留 |

缺少图片时返回 `107001`；`scene` 缺失或枚举值不合法时返回 `199001`。

响应：

```json
{
  "code": 0,
  "message": "成功",
  "data": {
    "url": "https://img.example.com/articles/content/2026/08/uuid.png",
    "originalName": "architecture.png",
    "contentType": "image/png",
    "size": 245760
  }
}
```

文章封面上传后由前端把 URL 回填至原有封面输入框；文章和关于页正文图片上传后在编辑器中插入 `<p><img src="图片地址" alt="原文件名" /></p>`，每张图片独占一个段落，图片组后保留空行；属性值进行 HTML 转义，不自动添加 title，作者可手动补充图注。只插入成功结果，保留文件选择顺序，历史 Markdown 图片语法继续支持。`ABOUT_CONTENT` 使用 `about/content/YYYY/MM/UUID.扩展名` 对象 key，其余校验及返回结构不变。该接口仅创建 OSS 对象，不直接修改文章、关于页或项目数据。

## 14. 业务规则补充

### 14.1 用户相关

- 被禁用用户不可登录
- 被禁用用户已有 Access Token 通过 tokenVersion 校验立即失效
- 被禁用用户在刷新 Token 时必须失败，返回 `102005`
- 管理员不能修改当前登录用户自身的状态和角色
- 用户修改密码或被禁用后，后端撤销该用户全部活跃 Refresh Token
- 用户角色变更后不直接撤销 Refresh Token，但会递增 tokenVersion；新的角色在刷新登录态或重新登录后生效
- 修改密码、禁用用户、修改角色后，旧 Access Token 通过 Redis + tokenVersion 校验立即失效
- 用户名注册后不支持在个人中心修改
- 用户名不允许包含 `@`，登录接口可用 `account` 是否包含 `@` 区分邮箱登录和用户名登录
- Refresh Token 每次刷新成功后都必须轮转，本次请求携带的旧 Refresh Token 标记为 `REVOKED`
- Refresh Token 缺失、格式错误、签名无效、已过期、已撤销或找不到对应会话时，统一返回 `101004`
- P0 阶段不因普通刷新失败自动撤销该用户全部活跃 Refresh Token；明确安全事件，如修改密码、用户禁用、管理员强制下线，可按对应业务规则撤销全部会话
- P1 阶段可结合 Redis 短 TTL 宽限期、`token_jti` 状态和 `tokenVersion` 增强幂等重试与重放检测

### 14.2 文章相关

- 前台文章列表和详情仅返回 `PUBLISHED` 状态文章
- 草稿和下线文章仅后台可见
- `DRAFT` 表示从未发布过的草稿；`OFFLINE` 表示曾经发布过但当前下线
- 创建文章时仅允许 `DRAFT` 或 `PUBLISHED`，不允许直接创建为 `OFFLINE`
- 从未发布过的文章可保持 `DRAFT` 或发布为 `PUBLISHED`，不允许转为 `OFFLINE`
- 已发布过的文章仅允许在 `PUBLISHED` 与 `OFFLINE` 之间流转，不允许回退为 `DRAFT`
- `publishedAt` 表示首次发布时间，仅在文章第一次变为 `PUBLISHED` 时写入；下线、重新发布或更新已发布文章时不刷新
- 文章必须绑定二级分类，不能直接绑定一级分类
- 文章保存或更新时，后端应以 `contentMd` 为源自动生成并持久化经过白名单清洗的 `contentHtml`；行内 Markdown `==文字==` 转换为 `<mark>文字</mark>`，代码区域中的等号不作为高亮标记解析。白名单保留 `<small>`、`<big>`、`<mark>` 安全语义标签但不放开其额外属性。链接允许同源相对 URL 与 HTTP、HTTPS、mailto 绝对 URL，不允许协议相对 URL、危险协议或事件处理属性
- 文章、实际效果预览、关于页和隐私政策的 HTML 白名单同时保留 `<font>` 标签及 `color` 属性，支持与粗体、下划线嵌套；font 的其他属性（包括 style、class、size、face 和事件处理属性）仍被清洗
- 文章、实际效果预览、关于页和隐私政策的 HTML 白名单保留原生 `ruby`、`rt`、`rp`，不保留这些标签的额外属性；代码和转义内容中的标签仍作为字面量。含 Ruby 的纯文本正文去除读音 `rt` 和备用括号 `rp`、保留原文连续文本。管理端仍提交 `contentMd`，前端工具栏生成经过文本转义的 Ruby HTML；不新增接口或字段，不自动重写历史正文。
- v1.5.0 文章“小说正文”工具将多行纯文本转义为 `div` 与 `br`，继续通过 `contentMd` 保存和预览。统一白名单仅为 `div` 保留受限 `style`：width、max-width、font-size 接受非负 px/rem/em/% 尺寸或 0；margin、padding、border-radius 接受 1-4 个相同形式的尺寸，margin 另允许 auto；line-height 允许非负数字或尺寸；background、background-color、color 只允许 3/4/6/8 位十六进制颜色；box-sizing 仅允许 border-box/content-box；overflow-wrap 仅允许 normal/break-word/anywhere。属性名、单位和关键字不区分大小写，输出规范化为小写；逐项移除未知属性和非法值，包括函数、URL、CSS 转义、注释和 !important。其他标签仍不保留 style，事件属性仍被清洗。含阅读块的 `contentText` 仅保留文字与换行；不新增接口、字段或历史数据迁移。
- `contentHtml` 保留 `$...$`、`\(...\)`、`$$...$$`、`\[...\]` 公式源；公开文章详情前端使用 KaTeX 排版，后端不存储排版器生成的 HTML
- 视频仍通过 `contentMd` 提交原生 iframe，统一清洗器仅接受 HTTPS、无用户信息或端口的官方播放器地址：`www.youtube.com/embed/{videoId}`、`www.youtube-nocookie.com/embed/{videoId}`（ID 为 11 位英文字母、数字、下划线或短横线），以及 `player.bilibili.com/player.html?bvid={BV号}`（BV 后跟 10 位英文字母或数字）。输出统一为 www.youtube.com 或 player.bilibili.com，强制 autoplay=0；YouTube start 和 B 站 t 允许 0-2147483647 的整数秒，B 站 p 允许 1-2147483647 的整数，默认 1；非法的可选参数丢弃，B 站缺失或非法 BV 号时移除整个 iframe。重复的受支持参数不采用。其他查询参数全部丢弃。旧 youtube-nocookie.com 正文在重新保存时规范化，不批量更新历史数据。
- 视频 iframe 仅保留后端重建的 src、平台 title、loading=lazy、referrerpolicy=strict-origin-when-cross-origin、allowfullscreen，以及固定 allow（accelerometer、autoplay、clipboard-write、encrypted-media、gyroscope、picture-in-picture、web-share、fullscreen）；不保留作者传入的 srcdoc、事件、style、class、尺寸、任意 allow 或 iframe 子内容。不可信来源直接移除。`contentText` 排除实际 iframe，转义和代码示例保持字面量。保存和实际效果预览共用规则，不新增接口字段。
- YouTube IFrame Player API 属于浏览器侧增强：仅在播放器接近可视区域时向现有合法 iframe 添加 enablejsapi=1 和当前站点 origin，再注册官方错误及状态事件。加载脚本失败或 15 秒未就绪、播放器初始化 15 秒未 ready、onError、连续缓冲 20 秒时显示“视频加载失败”和还原的 YouTube watch 原视频链接（保留有效 t 秒数）；不添加重试按钮。用户未播放、暂停或尚未接近视频时不按播放超时处理。该行为不改变后端白名单、不存储运行时参数和失败提示，不需要 Data API Key，不新增接口或字段，B站不接入此检测。
- 文章保存或更新时，后端应以 `contentMd` 为源自动提取并持久化 `contentText`
- 前台文章详情接口优先返回 `contentHtml` 用于页面渲染
- 前台文章列表和详情响应中的 `tags` 仅展示当前启用且仍存在的关联标签；历史关联的禁用标签或已删除标签不返回
- 前台文章搜索复用文章列表接口，对标题、摘要和纯文本正文合并 PostgreSQL `zhparser` 全文检索与不区分大小写的字面量包含匹配，并返回可选的安全高亮片段
- 前台文章列表通过 `tagIds` 筛选时，传入标签必须存在且启用；不存在返回 `ARTICLE_TAG_NOT_FOUND`，禁用返回 `ARTICLE_TAG_DISABLED`
- 前台文章列表通过 `categoryId` 筛选时，传入分类必须存在且启用；不存在返回 `ARTICLE_CATEGORY_NOT_FOUND`，禁用返回 `ARTICLE_CATEGORY_DISABLED`
- 前台文章列表和详情要求文章所属二级分类及其父分类均存在且启用；分类不存在或禁用时，文章对前台不可见
- 文章详情以 `articleId` 定位，前台规范 URL 保持 `/articles/{articleId}`
- 文章从 `PUBLISHED` 修改为 `OFFLINE` 后，前台立即不可见

### 14.3 分类和标签相关

- 删除一级分类前需要校验其自身及其下所有二级分类是否存在关联文章
- 删除二级分类前需要校验该二级分类是否存在关联文章
- 删除标签时可由后端同步清理 `article_tag` 关联关系
- 前台分类接口默认返回一级分类树，二级分类挂载在 `children` 字段
- 前台主导航不展示标签，标签主要用于筛选和后续搜索

### 14.4 评论相关

- `comment_count` 统计文章下全部 `APPROVED` 评论，包括顶层评论和回复
- 关闭 `allowComment` 只阻止新评论和回复，不影响已有评论展示和作者删除
- 前台只显示两层，数据层仍保留无限层级的 `parentId` 和 `rootId`
- 顶层评论分页不预载回复；回复由用户点击“共 x 条回复，点击查看”后按需请求
- 评论正文仅解析目录中已知的 `[sticker:库ID:表情ID]` 标记为静态资源图片，未知标记按普通文本展示；不解析 HTML 或 Markdown。每个有效表情计 1，单条评论或回复最多 20 个有效表情（重复逐个计数）。前后端使用同一份目录执行长度及数量校验，长度或数量超限沿用 400/199001，原始字符串最多 2260 个 UTF-16 单元。

### 14.5 图片上传相关

- 图片二进制只保存在 OSS，数据库和 Markdown 只保存完整公开 URL
- P1 不新增文件资源表，不维护图片引用关系，不提供删除 OSS 对象的业务接口
- 用户头像通过个人中心接口上传；文章封面和正文图片仅管理员可上传，项目封面场景暂为未来模块预留
- 后台文章封面仍允许手工输入外部 URL，上传 OSS 后自动回填同一字段
- OSS Bucket 为公共读，但写入权限仅授予后端使用的 RAM 子账号；AccessKey、Secret 和 Bucket 配置不得返回前端或写入日志

### 14.6 日志与审计

- P0 阶段保留认证成功、认证失败、改密、禁用用户等关键安全事件的应用日志，避免记录密码、Token 等敏感值
- 登录失败时，未匹配到用户的账号输入必须脱敏；匹配到用户后的密码错误或账号禁用事件记录用户 ID 和规范用户名，不记录输入邮箱
- 留言回复通知在邮件功能已启用但邮件发送器不可用时，记录不包含邮箱和正文的结构化失败日志；通知失败不回滚已提交的管理员回复
- P1 阶段补充后台管理操作审计日志，记录操作者用户 ID、用户名快照、目标资源类型与标识、操作类型、操作结果、失败业务码、请求方法、请求路径和操作时间
- 审计日志只允许追加和查询；成功日志与业务操作同事务提交，失败日志在业务事务回滚后以独立事务提交
- 审计日志不记录请求体、查询参数、密码、Token、邮箱、评论或留言正文、文件原名等敏感值
- P2 站点页面保存、管理员消息创建与状态变更、公告留言发布、邮件投递手动重试必须写入后台审计日志
- 邮箱验证码发送和校验结果写入安全日志，不记录验证码或密钥；后台安全事件的账号字段允许记录完整邮箱

## 15. 后续版本预留接口

以下接口不在 P0 范围内，仅做路由预留说明：

| 模块 | 路由 | 路径 | 版本规划 |
| --- | --- | --- | --- |
| 留言 | `GET` | `/api/v1/messages` | P1 |
| 留言 | `POST` | `/api/v1/messages` | P1 |
| 评论批量通过 | `PATCH` | `/api/v1/admin/comments/batch-approval` | 待实际审核量评估 |
| 项目 | `GET` | `/api/v1/projects` | 待有实际项目作品后评估 |
| 项目详情 | `GET` | `/api/v1/projects/{projectId}` | 待有实际项目作品后评估 |

## 16. P2 接口规划

本节冻结 P2 契约方向；已实现状态以各小节标注和 `openapi.yaml` 中的实际 paths 为准。后续实现必须继续使用 `/api/v1/**`、统一响应结构、现有认证错误码和后台审计规则，并同步补入 `openapi.yaml`。

### 16.0 友链管理

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/admin/friend-links` | `ADMIN` | 分页查询友链，支持名称、分区和状态筛选 |
| `POST` | `/api/v1/admin/friend-links` | `ADMIN` | 创建友链 |
| `PUT` | `/api/v1/admin/friend-links/{friendLinkId}` | `ADMIN` | 更新友链资料、分区、状态和排序 |
| `DELETE` | `/api/v1/admin/friend-links/{friendLinkId}` | `ADMIN` | 永久删除友链 |
| `GET` | `/api/v1/friend-links` | `PUBLIC` | 获取固定顺序的两个分区及其启用友链 |
| `GET` | `/api/v1/friend-links/site-profile` | `PUBLIC` | 获取本站友链申请资料 |

后台列表返回启用和停用记录，并按创建时间和 ID 倒序分页；
每页沿用通用分页上限。所有后台写操作通过既有 `@AdminAudit` 机制记录成功和失败审计。

公开接口始终按 `FRIENDS`、`EXPERTS` 顺序返回“友人帐”“大佬们”两个分区；
每个分区的 `records` 可为空，记录按 `sortNo ASC, id ASC` 排序，仅包含 `ENABLED` 友链。
公开记录返回 `id`、`name`、`url`、`logoUrl`、`description`、`section`、`sortNo`，不返回状态和后台时间字段；
未设置头像图片或网站代表图时 `logoUrl` 返回空字符串。接口无需登录、不分页，响应使用 `Cache-Control: no-store`。

友链请求字段为 `name`（必填，1–100 字符）、`url`（必填，HTTPS 绝对 URL，最长 500 字符）、
`description`（可空，最长 255 字符）、`logoUrl`（可空，头像图片或网站代表图地址，HTTP(S) 绝对 URL，最长 500 字符；建议使用清晰的正方形图片）、
`section`（必填，`FRIENDS`/`EXPERTS`）、`sortNo`（32 位整数）和 `status`（`ENABLED`/`DISABLED`）。
v1.3.0 移除旧分区 `PEERS`，历史记录迁入 `FRIENDS`；后台筛选、创建和更新传入 `PEERS` 均返回 HTTP 400、业务码 `199001`。
创建时状态默认 `ENABLED`、排序默认 100；排序值越小越靠前，可预留间隔便于后续插入。后台列表仍按创建时间和 ID 倒序；未填写的可空文本字段规范化为空字符串。
名称和描述按纯文本展示，不解析 HTML 或 Markdown；头像图片或网站代表图由浏览器直接请求填写的 URL，后端不代理图片、不自动下载或转存到 OSS。可填写申请者提供的外站图片地址，也可填写管理员人工上传后的 OSS 地址，不要求必须使用本站 OSS。
重复网站地址返回 HTTP 409、业务码 `109002`；目标不存在返回 HTTP 404、业务码 `109001`。
其他字段校验失败使用 `199001`。

友链申请只通过公开页面的说明引导到留言板；留言正文由申请者自行提供名称、HTTPS 地址、描述和可选头像图片或网站代表图地址；建议图片清晰且为正方形。
留言和友链记录互相独立，审核不会自动创建友链，只有管理员在友链管理页面执行新增后才会公开展示。

`GET /api/v1/friend-links/site-profile` 无需登录，返回 `{name, url, description, logoUrl}`，响应使用 `Cache-Control: no-store`。
四个字段分别来自 `BLOG_APP_NAME`、`BLOG_SITE_URL`、`BLOG_DESC`、`BLOG_LOGO_URL`，均为必填非空配置；其中 `logoUrl` 表示本站头像图片或网站代表图地址。生产环境缺少配置或 URL 格式无效时后端启动失败。
生产 `BLOG_SITE_URL` 必须为 HTTPS origin，`BLOG_LOGO_URL`（图片地址）必须为 HTTPS 绝对 URL。dev/test 使用 profile 内明确的本地资料，允许 `BLOG_SITE_URL` 为 localhost HTTP，图片地址允许 HTTP(S)。
本站资料仅通过公开响应提供，不提供后台编辑接口，也不写入数据库。

### 16.1 注册邮箱验证码（已实现）

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/email-verification-codes` | `PUBLIC` | 向注册邮箱发送 6 位验证码 |
| `POST` | `/api/v1/auth/register` | `PUBLIC` | P2 增加 `verificationCode`、`privacyPolicyVersion` |

验证码有效期 10 分钟，同一邮箱 60 秒内最多发送一次、每小时最多 5 次，同一 IP 每小时最多 20 次。
Redis 只保存验证码哈希、失败次数和 TTL，最多允许 5 次校验失败。发送失败返回“验证码发送失败，
请稍后重试”；邮箱已注册时返回 `102004`。注册成功后删除验证码并写入邮箱验证时间和隐私政策版本。

### 16.2 关于页与隐私政策（已实现）

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/about` | `PUBLIC` | 获取关于页；未创建时返回“暂无内容” |
| `GET` | `/api/v1/admin/about` | `ADMIN` | 获取 Markdown 编辑源、预览和最后编辑者 |
| `PUT` | `/api/v1/admin/about` | `ADMIN` | upsert 保存关于页，立即生效 |
| `GET` | `/api/v1/privacy-policy` | `PUBLIC` | 获取当前隐私政策正文和内容哈希版本 |

关于页保存请求只包含 `contentMd`，去除首尾空白后不能为空且最长 100000 个字符。后端生成
`contentHtml`、`contentText`；规范化后的 Markdown 未变化时不重复更新。公开响应保留现有
`/about` 前端路由所需内容，前端 Markdown 容器继续使用 `2rem` 行距，行内 `==文字==` 高亮转换为 `<mark>`。HTML 白名单保留 `<small>`、`<big>`、`<mark>` 安全语义标签但不放开其额外属性；`a[href]` 可使用同源相对 URL（例如 `/messages`）及 HTTP、HTTPS、mailto 绝对 URL；协议相对 URL、危险协议和事件处理属性会被清除。

隐私政策读取后端 classpath 中的 `privacy-policy.md`，返回规范化 Markdown 的 `sha256:` 内容哈希、HTML 和纯文本；HTML 复用相同 Markdown 高亮及白名单规则，`==文字==` 转换为 `<mark>`，保留 `<small>`、`<big>`、`<mark>` 安全语义标签但不放开其额外属性，并允许同源相对 URL 与 HTTP、HTTPS、mailto 绝对 URL。
响应使用 `ETag` 和 `Cache-Control: no-cache`；`If-None-Match` 命中时返回 304。资源缺失或为空
时后端拒绝启动。注册请求提交当前哈希，哈希不一致时要求用户重新读取和确认。

### 16.3 有效浏览与 Dashboard

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/admin/dashboard` | `ADMIN` | 获取总览、趋势和三类 Top 10 |

文章详情接口允许不携带 Access Token；一旦携带 Token 必须校验成功。登录用户按 `userId`、游客按匿名
Cookie token 哈希去重，同一文章一小时只计一次。Redis 不可用时文章详情仍成功，但本次访问不计数。

Dashboard 不接收全局 `range` 或趋势模式参数。接口一次返回六个指标的四种趋势粒度；每个点同时提供
该周期增量 `increment` 和截至周期结束的累计值 `value`，前端各图表可独立切换模式，默认显示“增量”：

- 总量顺序固定为：用户、文章、浏览、点赞、评论、留言
- 趋势指标为用户、已发布文章、有效浏览、文章点赞、可见评论和可见留言
- 日趋势为最近 30 天，周趋势为最近 12 周，月趋势为最近 12 个月，年趋势为最近 5 年
- 周期使用 `Asia/Shanghai` 自然日历；点位的 `period` 是周期起点，当前未结束周期统计至当前时刻
- 用户增量按 `blog_user.created_at` 统计所有已创建账号，包括后来注销的账号；总量卡片只统计当前
  未注销账号
- 已发布文章趋势按现存文章的首次发布时间 `published_at` 归期，包含当前 `OFFLINE` 文章；总量卡片
  只统计当前 `PUBLISHED` 文章
- 有效浏览增量按 `blog_article_daily_stat.stat_date` 汇总；总浏览量仍按 `blog_article.view_count` 汇总
- 文章点赞增量按当前仍存在的 `blog_article_like` 明细及其 `created_at` 归期，不追踪取消点赞后的历史变化
- 评论和留言只统计当前状态为 `APPROVED` 的记录，并按 `created_at` 所属自然日或周期归期，不按审核时间归期；
  评论包含顶层评论和回复，留言包含顶层留言、回复和公告。审核状态变化会修正对应历史周期的增量和累计值
- `topByViews`、`topByLikes`、`topByComments` 各最多 10 篇已发布文章
- 分布数据包括已发布文章一级分类、文章状态、当前仍保留的文章点赞主体、评论审核状态和留言审核状态
- “当前仍保留的文章点赞主体”只按 `blog_article_like` 当前明细统计，不代表历史全部点赞

### 16.4 文章与评论点赞

文章和评论点赞接口已实现。

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| `POST` | `/api/v1/articles/{articleId}/like` | `PUBLIC` | 登录用户或游客点赞，幂等 |
| `DELETE` | `/api/v1/articles/{articleId}/like` | `PUBLIC` | 登录用户或游客取消点赞，幂等 |
| `POST` | `/api/v1/comments/{commentId}/like` | `LOGIN` | 点赞可见的已通过评论，幂等 |
| `DELETE` | `/api/v1/comments/{commentId}/like` | `LOGIN` | 取消评论点赞，幂等 |

响应返回 `liked` 和最新 `likeCount`。文章点赞接口为游客设置安全的匿名 HttpOnly Cookie；评论
不允许游客点赞。文章下线及评论隐藏/删除后保留历史明细，但禁止新增点赞。

匿名 Cookie 名为 `visitor_id`，生产环境使用 `Secure`、`HttpOnly`、`SameSite=Lax` 和根路径 `/`；
数据库与 Redis 只使用 token 哈希。该 Cookie 同时用于文章有效浏览去重和游客文章点赞。

文章和评论点赞/取消共用 Redis 主体限流：登录用户按 `userId`、游客按匿名 token 哈希，合计每 60 秒
最多 30 次操作；重复的幂等请求也计入额度。生产 Nginx 对文章和评论点赞路径另按来源 IP 限制每秒
2 次、突发 10 次。应用层超限分别返回 `103010` 和 `106010`，Nginx 边缘超限返回 `199429`。

文章列表、文章详情和评论响应增加 `likeCount`；文章响应增加当前访问主体的 `liked`，评论响应
为登录用户返回 `liked`。未携带登录态时评论 `liked=false`。

### 16.5 站内通知与管理员消息

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/notifications` | `LOGIN` | 分页查询当前用户通知，支持分类筛选 |
| `GET` | `/api/v1/notifications/unread-count` | `LOGIN` | 获取未读总数和分类数量 |
| `PATCH` | `/api/v1/notifications/{notificationId}/read` | `LOGIN` | 幂等标记单条已读 |
| `PATCH` | `/api/v1/notifications/read-all` | `LOGIN` | 幂等标记全部或指定分类已读 |
| `GET` | `/api/v1/admin/notifications` | `ADMIN` | 查询管理员消息 |
| `POST` | `/api/v1/admin/notifications` | `ADMIN` | 创建管理员消息 |
| `PUT` | `/api/v1/admin/notifications/{notificationId}` | `ADMIN` | 更新草稿内容或目标范围 |
| `PATCH` | `/api/v1/admin/notifications/{notificationId}/status` | `ADMIN` | 发布或下线管理员消息 |
| `POST` | `/api/v1/admin/messages/announcements` | `ADMIN` | 发布并置顶留言板公告 |

用户端分类固定为 `ALL`、`REPLY`、`ADMIN_MESSAGE`；`REPLY` 合并数据库中的
`COMMENT_REPLY` 与 `MESSAGE_REPLY`。管理员创建的类型只允许 `ADMIN_MESSAGE`。
前端通知由头像菜单中的弹窗展示，没有独立路由；每条通知可展开或收起，展开时标记已读。
目标范围只允许单个指定用户和全部未逻辑删除用户。公告不使用通知收件模型，而是通过留言板公开展示。
创建管理员消息可指定 `DRAFT` 或 `PUBLISHED`，默认直接发布；草稿可修改标题、正文与收件范围。草稿只保存单个指定用户 ID，不生成正式收件记录；首次发布草稿时才生成收件记录。指定用户必须存在且未逻辑删除。已发布消息只能下线，下线后可重新发布，不能退回草稿。用户禁用期间不能读取通知，恢复后可以看到禁用期间收到的通知。
创建、修改和首次发布指定用户消息时均校验收件人；用户不存在时返回 HTTP `400`、`199001`，消息为“指定用户不存在”；用户已注销时返回相同状态和业务码，消息为“指定用户已注销，无法接收管理员消息”。校验失败不创建消息或收件记录，修改和发布失败时保留原草稿。

评论直接回复审核通过后创建 `COMMENT_REPLY`；登录用户或管理员回复登录用户留言后创建 `MESSAGE_REPLY`。
回复通知列表同时返回回复来源 ID、回复作者昵称、被回复的原文、评论所属文章 ID、直接父评论或留言 ID。新增可空的 `articleTitle`，仅评论回复返回关联文章的当前标题，文章信息缺失、留言回复或管理员消息时为 `null`；复用通知分页的文章联表查询，不逐条请求文章。前端据此显示“xxx 回复了我在《文章标题》中的评论”，标题缺失时显示“xxx 回复了我在文章中的评论”；留言回复显示“xxx 回复了我在留言板的评论”。`COMMENT_REPLY` 额外返回 `liked`、`likeCount` 和 `canInteract`；`canInteract` 表示当前评论回复是否仍允许点赞或快捷回复。`MESSAGE_REPLY` 和管理员消息不返回这些评论互动字段。
站内通知不依赖邮件订阅，邮件失败也不回滚通知。公告通过留言板展示，不生成通知收件记录和未读红点。

### 16.6 邮件投递管理

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/admin/mail-deliveries` | `ADMIN` | 按类型、状态和时间分页查询投递记录 |
| `GET` | `/api/v1/admin/mail-deliveries/{deliveryId}` | `ADMIN` | 查看尝试次数和安全失败摘要 |
| `POST` | `/api/v1/admin/mail-deliveries/{deliveryId}/retry` | `ADMIN` | 手动重试 `FAILED` 回复通知 |

管理员列表和详情返回 `recipientEmail`（完整收件地址，可空）、`recipientMasked`（历史脱敏地址，可空）、`currentRecipientEmail`（排错参考的当前邮箱，可空）及 `userId`、`userUsername`、`userNickname`、`userDeleted`。完整地址为创建时或最近发送尝试的目标，实际尝试前更新；旧记录无法确认时为 null，保留历史脱敏值，不以当前邮箱伪造历史地址。当前邮箱来自关联账号，游客留言来自原留言保存的邮箱；已注销账号不返回当前邮箱。用户资料联表读取当前值，注销时返回占位用户名及注销状态，不返回旧昵称；游客 userId 为空，存在 ID 但资料缺失时显示资料不存在，不根据邮箱关联用户。
手动重试必须锁定投递记录，只允许一个任务执行，并根据业务关联重新生成正文；不保存或返回完整正文、SMTP 密码、验证码及异常堆栈。应用日志不输出完整收件地址。
投递记录创建使用独立事务，业务提交后先提交投递记录再调度；重试先提交 `PENDING` 状态再调度，回滚不启动任务。首次及每次重试发送均重新查询：留言原文 / 回复须为 `APPROVED` 且关联正确，订阅仍有效；评论还要求文章及两级分类公开可见。登录收件人必须存在、未注销且邮箱已验证；留言仍使用原留言保存的收件邮箱，游客不关联账号。校验失败不调用 SMTP，投递标记 `FAILED`，保留既有收件地址供排错。

### 16.7 评论回复通知和排序

- 创建评论请求 P2 增加可选 `notifyOnReply`；订阅使用账号验证邮箱
- 评论退订接口：`POST /api/v1/comments/notifications/unsubscribe`，使用随机不透明 token 且幂等
- 同一顶层评论下，当前作者角色为管理员且直接回复顶层评论的回复优先；其余回复统一按创建时间、评论 ID 正序排列
- 管理员身份按查询时当前角色判断，不在评论记录中保存角色快照
- 留言和评论通知均发送 `multipart/alternative`，用户内容必须在 HTML 中转义

### 16.8 Turnstile（已实现）

游客发表留言时请求增加 `turnstileToken`；后端先原子预占现有 Redis/IP 限流额度，再向 Cloudflare 验证。验证失败时事务回滚并归还本次预占额度。
登录用户留言和评论暂不要求 Turnstile。验证失败使用统一业务错误，不返回 Cloudflare 原始响应；Cloudflare 服务不可用时返回 503。token 只用于本次请求，不落库、不写日志。

### 16.9 SEO

- 前台文章规范 URL 为 `/articles/{articleId}`；canonical 不包含评论定位等 query 或 hash
- 每篇公开文章输出 canonical、Open Graph 标题/摘要/封面和绝对 URL
- `sitemap.xml` 只包含公开页面与已发布文章；`robots.txt` 禁止抓取后台、登录、注册和个人中心
- `rss.xml` 为无需登录的 RSS 2.0 feed，只包含最近 20 篇仍公开的已发布文章，按发布时间倒序；每项包含标题、纯文本摘要、发布时间及文章规范地址，不包含全文或用户状态
- 首次 HTML 直接包含 SEO 标签，分享抓取器无需执行 JavaScript 即可读取标题、摘要和封面；正文仍由 Vue 渲染，其抓取依赖爬虫执行 JavaScript，不提供 SSR 或水合

采用后端动态注入 HTML head，保留空的 Vue 挂载容器与原有资源标签，不生成正文、文章列表或导航布局。
公开 HTML 与 SEO 元信息读取无需登录，不返回用户专属状态，也不记录有效浏览。

| 方法 | 路径 | 响应 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/`、`/articles`、`/archives`、`/about`、`/messages`、`/links` | `text/html` | 前端入口 HTML 与公开页面元信息，正文由 Vue 渲染 |
| `GET` | `/home` | HTTP `308` | 首页兼容入口，Location 指向 `/` 并保留查询参数，响应使用 no-store；首页只以 `/` 输出 canonical |
| `GET` | `/articles/{articleId}` | `text/html` | head 包含文章标题、摘要、canonical 和 OG，正文由 Vue 渲染；不存在、不可见或分类不可用时 HTTP 404 |
| `GET` | `/sitemap.xml` | `application/xml` | 公开页面与公开可见文章的规范地址及文章更新时间 |
| `GET` | `/rss.xml` | `application/rss+xml` | 最近 20 篇仍公开的已发布文章 RSS 2.0 feed；包含标题、摘要、发布时间和规范地址 |
| `GET` | `/robots.txt` | `text/plain` | 排除后台、认证及个人中心；API 默认禁止，公开渲染数据 API 提供 Allow 例外，并声明 sitemap |
| `GET` | `/api/v1/seo?path=...` | 通用 JSON 响应 | 非文章公开页面内部导航时按需获取元信息；保留文章路径读取能力，但文章页复用详情响应的 seo；非规范文章 ID 或未知页面返回 404 |

SEO JSON 的 data 为 `{title, description, canonicalUrl, imageUrl, type, publishedAt, updatedAt}`。

前端 Home 路由固定为 `/`，不再从 `/` 跳到 `/home`；站内 `/home` 跳转保留 query/hash 后规范化为 `/`。HTTP 重定向不接收片段，浏览器沿用原片段；Vite 和生产 Nginx 将 `/home` 交给后端返回重定向，开发代理不自动跟随上游 308，以便浏览器地址同步更新。
`type` 为 `website` 或 `article`，图片和事件时间可为 null；无封面时不伪造 OG 图片。
标题、描述和地址由后端统一生成，canonical 不含 query/hash，封面只接受 HTTP(S) 绝对地址或站内相对地址。
友链页标题为“友链 - {BLOG_APP_NAME}”，description 使用“{BLOG_APP_NAME}的友链”，canonical 为 `BLOG_SITE_URL + /links`；
进入 sitemap 时与其他静态公开页面一样不输出 `lastmod`。友链 API 只被 robots 作为渲染数据读取例外，不允许搜索引擎单独索引 JSON。
HTML、元信息和 sitemap 使用 `Cache-Control: no-store`，避免下线内容继续从缓存公开。
无需单独请求 SEO JSON 即可从首屏 HTML 抓取标签。首次导航匹配后端 canonical 路径时保留已有标签；
文章详情中的 `seo` 与首屏使用同一套生成逻辑，详情成功后同步标签，失败时清理并设置 noindex。
普通公开页面首次已有标签时不重复请求，后续内部导航按需请求；文章切换只发详情请求，过滤过期结果。
query/hash 不触发标签清理或重复 SEO 请求；离开公开页面后清理并设置 noindex。
无效文章的 HTML 请求返回 HTTP 404、`Cache-Control: no-store` 和带 `data-seo` 的 `robots=noindex, follow`；正文使用与有效页面相同的前端入口模板，保留原 JS/CSS 等资源及空 Vue 挂载容器，移除 canonical、description、OG 和文章专属标签。Vue 启动后在原文章路由中复用详情 API 的错误状态，保留 MainLayout、AppHeader 和页脚，不跳转 `/404`。站内导航沿用同一页面错误状态；该情况下原文档状态码不变，详情 API 按自身契约返回错误。
开发 Vite 对有效页面及上述 404 HTML 均执行入口转换，保留上游状态码；重定向、5xx 和非 HTML 文档不参与该转换。生产 Nginx 透传 404 应用入口，不替换为独立错误页。
HTML 模板不可读取时返回 HTTP 503，不降级为缺少前端资源的伪成功页面。

`BLOG_SITE_URL` 是唯一的站点地址来源，不含路径、查询、账号密码或片段；生产必须为 HTTPS origin，dev/test 可使用 localhost HTTP。
站点名称、描述和头像图片或网站代表图地址分别复用站点级 `BLOG_APP_NAME`、`BLOG_DESC` 和 `BLOG_LOGO_URL`；生产环境四项配置均必须显式提供。

robots 保留 `Disallow: /api/`，允许 `/api/v1/articles`、`/api/v1/archives/`、`/api/v1/comments/`、`/api/v1/categories`、
`/api/v1/tags`、`/api/v1/about`、`/api/v1/messages`、`/api/v1/friend-links`（包含本站申请资料子路径）、`/api/v1/seo` 和 `/api/v1/users/*/public-profile`，
确保执行 JavaScript 的爬虫能读取公开页面数据。robots 不区分 HTTP 方法，不改变现有权限或写入限制。
生产 Nginx 的通用 `/api/` location 添加 `X-Robots-Tag: noindex`，
防止公开 JSON 本身进入搜索结果；不向公开 HTML、sitemap 或 robots 添加该响应头。
