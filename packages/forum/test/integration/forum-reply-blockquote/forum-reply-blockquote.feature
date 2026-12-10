# bug 来源: 兄弟原话 2026-09-29「论坛回复 markdown 输入法引用无法正常显示」
Feature: Forum reply markdown blockquote rendering
  As a forum user
  I want quoted lines (>) in my reply to render as a styled blockquote
  So that quoted text is visually distinct from normal paragraphs

  # bug 来源: 兄弟原话 2026-09-29（引用行+空行+段落 → 引用样式丢失）
  Scenario: Reply with quote line blank line and paragraph renders blockquote without ">" residue
    Given a markdown comment with content "> GTS数量热点设置无法生效，每局固定两个\n\nss"
    When the comment is rendered in the comment list
    Then the comment content container has class list "comment-content markdown-content"
    And the comment content contains exactly 1 blockquote element with tag "BLOCKQUOTE"
    And the blockquote text equals "GTS数量热点设置无法生效，每局固定两个"
    And the paragraphs outside blockquote equal "ss"
    And the comment content text does not contain ">"
