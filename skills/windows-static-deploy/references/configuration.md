# 项目配置约定

以下仅展示字段结构，不是可直接发布的配置。首次配置时用确认过的真实值填写，未确定的值保持 null；缺少必要值必须停止发布。

```json
{
  "schemaVersion": 1,
  "siteName": null,
  "sourceDirectory": null,
  "entryFile": "index.html",
  "transport": null,
  "host": null,
  "remoteSiteDirectory": null,
  "uploadShare": null,
  "siteUrl": null,
  "credentialReference": null,
  "backupDirectory": null,
  "publishScript": null
}
```

`transport` 选择已验证的 `smb`、`ssh` 或公司既有发布通道。`remoteSiteDirectory` 是服务器上的路径；`uploadShare` 仅在 SMB 时填写经核实的 UNC 路径，两者不可混用。源目录使用绝对路径或明确相对项目根目录的路径。`publishScript` 只引用项目内已检查的脚本文件。

先检查项目是否已有配置与命名约定，避免创建第二套配置。发布脚本必须支持预检查，失败返回非零状态，不在命令行参数或日志中打印凭据。首次验证应包含一次新增文件、修改文件与传输失败行为；可以用隔离的测试目录验证，实际上线验证仍需要真实服务器连接。
