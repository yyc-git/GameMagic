Feature: Forum markdown newline and strikethrough fidelity
  As a forum author
  I want my single line breaks to survive saving and render as a line break
  So that writing two lines does not become three lines and ~~strike~~ across lines still works

  Scenario: Editing a post keeps the author's single line breaks
    Given a post authored by "admin" whose content is two lines separated by one line feed
    When "admin" opens the edit page and submits without changing the text
    Then the content handed to updatePost keeps exactly one line feed
    And the content handed to updatePost has no blank line

  Scenario: Two lines written in the editor stay in one paragraph after saving
    Given a post authored by "admin" whose content is two lines separated by one line feed
    When "admin" opens the edit page, submits, and the saved content is rendered on the detail page
    Then the rendered content block has exactly 1 paragraph
    And the paragraph contains a line break element so the two lines stay in one block

  Scenario: Strikethrough spanning two lines still renders after saving
    Given a post authored by "admin" whose content is a strikethrough marker spanning two lines
    When "admin" opens the edit page, submits, and the saved content is rendered on the detail page
    Then the rendered content block contains a strikethrough element

  Scenario: An author-typed blank line still starts a new paragraph
    Given a post authored by "admin" whose content is two paragraphs separated by a blank line
    When "admin" opens the edit page, submits, and the saved content is rendered on the detail page
    Then the rendered content block has exactly 2 paragraphs

  Scenario: Editor preview keeps single line breaks in one paragraph
    Given the editor preview receives two lines separated by one line feed
    When the preview modal renders it
    Then the preview content block has exactly 1 paragraph
