# 数据结构

UTF-8 JSON，根字段为title、groups；可选schemaVersion: 2、subtitle、rootTitle、date、showEvidence（默认false）。正文是纯文本，支持Markdown的HTTPS/HTTP链接，不接受任意HTML。

## 递归节点

groups是非空一级方向数组，也是节点。children递归组织，没有固定层数。

- id：可选唯一标识。关联目标须显式指定；自动生成的ID会保存在输出中，后续移动时保留。
- title：必填。核心问题写完整问题。
- type：group、branch、backgrounds、background、question、solution、module、conclusion或note。普通节点默认branch（有子级）或note（无子级），一级默认group。
- kind：仅一级使用scenario或common；未设置则仅计方向。
- subtitle：简短辅助说明。
- items：正文字符串数组，可省略。问题与纯分组不强制重复正文。
- children：递归子节点。backgrounds使用entries，不使用children。
- entries：背景汇总条目，字段同节点，但只作为背景条目，不能带children或entries。在右侧和全文展示，不成为地图子节点。
- structure：comparison、modules或conditional，表明方案关系，不自动制造推荐或排序。
- modules：数组，每项为title及items，只展示在详情和全文。
- images：数组，每项为src、title；src是相对输入JSON的本地PNG/JPG/WebP/SVG。同节点多图组成比较，输出去重复制到assets，输出路径可再次输入。
- recommended：布尔值；priority：可选1/2/3。二者标签分开，不在标题重复写。
- provenance：对象，kind为source、analysis或pending，可带note。analysis标识新增建议，pending标识待补充；原材料不等于已核验事实。
- evidence：依据与来源的字符串数组。showEvidence控制HTML及Markdown显示，JSON始终保留。
- related：数组，每项targetId和可选label。引用存在的节点或背景条目，显示说明并可定位，不复制内容。

问题直接显示完整title，点击展开children，不显示问题详情；背景汇总只展开右侧。含正文的方案分组可同时显示说明与子级，纯分组不需要详情。产品侧／内容侧使用普通branch，不写死在模板中。

```json
{
  "schemaVersion": 2,
  "title": "服务培训讨论导图",
  "groups": [{
    "id": "training", "kind": "scenario", "title": "年度培训",
    "children": [
      {"id": "backgrounds", "type": "backgrounds", "title": "现状背景", "entries": [
        {"id": "bg-update", "title": "更新感知", "items": ["课程每年更新，用户仍觉得重复。"], "evidence": ["访谈转述，尚未量化。"]}
      ]},
      {"title": "核心问题", "children": [
        {"id": "q-update", "type": "question", "title": "如何让用户理解年度更新对自己的价值？", "related": [{"targetId": "bg-update", "label": "关联：更新感知"}], "children": [
          {"title": "产品侧", "structure": "comparison", "children": [
            {"type": "solution", "title": "更新摘要", "items": ["产品形态：集中展示真实变化及适用原因。", "优点：方便理解变化。", "劣势：需要维护准确摘要。", "选择理由：适合作为年度入口配套。"], "provenance": {"kind": "analysis", "note": "根据当前问题提出。"}}
          ]},
          {"title": "内容侧", "provenance": {"kind": "pending", "note": "用户稍后提供材料。"}}
        ]}
      ]}
    ]
  }]
}
```

共性方向使用kind: common，在该处维护背景与问题；其他场景用related关联。位置按用户确认顺序，不自动排序。比较型推荐结论放末，协同与条件型不强制推荐。

## 旧格式兼容

接受未设置schemaVersion或设置1的groups→sections→topics：sections和topics转为children；保留items、modules、images、recommended和priority。旧topic不擅自改成question，避免仅有“核心问题”短标题却隐藏正文。新旧结构不可在同一节点混写。输出统一为schemaVersion 2。

## 生成

`node <技能目录>/scripts/build.cjs <方案.json> <输出目录> [--force]`

默认不覆盖。三种输出来自同一规范化数据。无正文叶节点需有待补充标记、图片、模块或关联，完整question例外。重复ID、悬空关联、无效类型及缺失图片报错，不静默丢弃。HTML自身不依赖Node或网络。
