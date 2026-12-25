# UserData · 个人资料

Windows 版把个人文件保存在运行程序旁的 UserData。升级或换电脑前，先退出托盘程序，再备份整个文件夹。自有的离线发布库需一起备份对应的 abdata。

| 路径 | 内容 |
| --- | --- |
| `chara/female/` | 保存的 PNG 角色卡 |
| `library/sources/` | 用户导入的原始文件 |
| `library/records/` | 资产登记记录 |
| `library/assemblies/0000/` | 编辑历史和当前版本指针 |
| `library/characters/0000/` | 自选默认人物或起始文件 |

开发网页和单文件网页使用当前浏览器的 IndexedDB。这里只管理磁盘文件。跨入口迁移请在原入口导出「完整移交包」，再到目标入口导入。旧版本迁移参见 [Windows 使用指南](../../Packaging/Windows/QUICKSTART.md)。
