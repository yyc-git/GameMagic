Feature: 论坛编辑器字体颜色与 Markdown 文本样式

  Scenario Outline: <editor> Markdown 模式框选文字后加粗
    Given <editor> Markdown 模式内容为 "Hello world" 且选区为 "world"
    When 用户点击加粗按钮
    Then 内容应为 "Hello **world**"
    And 选区应仍覆盖 "world"

    Examples:
      | editor       |
      | ForumEditor  |
      | SimpleEditor |

  Scenario Outline: <editor> Markdown 模式框选文字后加删除线
    Given <editor> Markdown 模式内容为 "Hello world" 且选区为 "world"
    When 用户点击删除线按钮
    Then 内容应为 "Hello ~~world~~"

    Examples:
      | editor       |
      | ForumEditor  |
      | SimpleEditor |

  Scenario Outline: <editor> Markdown 模式框选文字后设置红色
    Given <editor> Markdown 模式内容为 "Hello world" 且选区为 "world"
    When 用户在颜色下拉中选择 "#f5222d"
    Then 内容应为 "Hello <span style="color:#f5222d">world</span>"

    Examples:
      | editor       |
      | ForumEditor  |
      | SimpleEditor |

  Scenario Outline: <editor> Markdown 模式无选区时点击加粗
    Given <editor> Markdown 模式内容为 "Hello " 且光标位置为 6
    When 用户点击加粗按钮
    Then 内容应为 "Hello ****"
    And 光标应落在两个 ** 之间

    Examples:
      | editor       |
      | ForumEditor  |
      | SimpleEditor |

  Scenario Outline: <editor> Markdown 模式从未聚焦时点击加粗插入到末尾
    Given <editor> Markdown 模式内容为 "Hello " 且从未选择过文本
    When 用户点击加粗按钮
    Then 未聚焦插入结果应为 "Hello ****"

    Examples:
      | editor       |
      | ForumEditor  |
      | SimpleEditor |

  Scenario Outline: <editor> Markdown 模式颜色下拉固定 8 色
    Given <editor> Markdown 模式内容为 "Hello world" 且选区为 "world"
    Then Markdown 颜色下拉应只有 8 个预设色

    Examples:
      | editor       |
      | ForumEditor  |
      | SimpleEditor |

  Scenario Outline: <editor> 工具栏按钮按下时阻止默认行为并保持选区
    Given <editor> Markdown 模式内容为 "Hello world" 且选区为 "world"
    When 用户依次按下加粗、删除线、颜色按钮
    Then 三个按钮的默认行为均被阻止且选区保持不变

    Examples:
      | editor       |
      | ForumEditor  |
      | SimpleEditor |

  Scenario Outline: <editor> 富文本模式工具栏提供固定 8 色颜色按钮
    Given <editor> 编辑器处于富文本模式
    Then 工具栏应包含颜色按钮
    And Quill 颜色板应只有 8 个预设色（不含自定义取色）

    Examples:
      | editor       |
      | ForumEditor  |
      | SimpleEditor |

  Scenario Outline: <editor> 富文本模式加载既有 HTML 保留 blockquote
    Given <editor> 富文本模式内容为 "<blockquote>quote</blockquote>"
    Then 编辑器正文中应存在 blockquote 元素

    Examples:
      | editor       |
      | ForumEditor  |
      | SimpleEditor |

  Scenario Outline: <editor> 富文本模式加载既有 HTML 保留颜色
    Given <editor> 富文本模式内容为 "<p><span style="color:#f5222d">red</span></p>"
    Then 编辑器正文中应存在红色 span 元素

    Examples:
      | editor       |
      | ForumEditor  |
      | SimpleEditor |

  Scenario: 渲染侧保留颜色与删除线
    Given 内容为 "~~删~~ 与 <span style="color:#f5222d">红</span>"
    When 用真实的 XMarkdown 渲染该内容
    Then DOM 中应存在 del 元素
    And DOM 中应存在 style 含 "#f5222d" 的 span 元素

  Scenario: 编辑器加粗输出经真实 XMarkdown 渲染为 strong
    Given Markdown 模式内容为 "Hello world" 且选区为 "world"
    When 用户点击加粗按钮
    Then 将编辑器输出用真实的 XMarkdown 渲染
    And DOM 中 strong 元素应包含 "world"

  Scenario: 编辑器颜色输出经真实 XMarkdown 渲染为带色 span
    Given Markdown 模式内容为 "Hello world" 且选区为 "world"
    When 用户在颜色下拉中选择 "#f5222d"
    Then 将编辑器输出用真实的 XMarkdown 渲染
    And DOM 中 span 元素颜色应为 "#f5222d"

  Scenario Outline: <editor> Markdown 编辑器输出经真实双语修复与 XMarkdown 保留删除线与颜色
    Given <editor> Markdown 模式内容为 "Hello world 与 红"
    When 用户对 "world" 加删除线并对 "红" 设置红色
    Then Markdown 输出应同时包含 "~~world~~" 与 "<span style="color:#f5222d">红</span>"
    And 经真实 repairTranslatedMarkdown 与 XMarkdown 渲染后应保留 del 元素与 "#f5222d" 颜色

    Examples:
      | editor       |
      | ForumEditor  |
      | SimpleEditor |

  Scenario Outline: <editor> 富文本编辑器产物经真实 sanitizeHtml 保留颜色
    Given <editor> 富文本模式内容为 "<p><span style="color:#f5222d">red</span></p>"
    When 取编辑器产出的 HTML 并用真实 sanitizeHtml 清理后渲染
    Then 渲染结果中的 span 颜色应为 "#f5222d"

    Examples:
      | editor       |
      | ForumEditor  |
      | SimpleEditor |
