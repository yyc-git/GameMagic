Feature: Forum Editor Toolbar
  As a forum user writing in Markdown mode
  I want toolbar operations to insert syntax at cursor position
  So that the editing experience is smooth and predictable

  Background:
    Given the editor is in Markdown mode
    And the cursor is positioned after "Hello " in "Hello world"

  Scenario: Insert link at cursor position
    When the user opens link dialog and confirms with title "example" and url "https://example.com"
    Then the content should be "Hello [example](https://example.com)world"
    And no success message should be shown
    And the cursor should be at the end of the inserted link

  Scenario: Insert heading text at cursor position
    When the user clicks the H1 button
    Then the content should be "Hello # world"
    And the cursor should be after "# "

  Scenario: Insert emoji at cursor position
    When the user selects emoji "😊"
    Then the content should be "Hello 😊world"
    And no success message should be shown

  Scenario: Insert image syntax at cursor position
    Given the image upload succeeds
    When the user selects an image file
    Then the image markdown should be inserted at cursor position
    And no success message should be shown

  Scenario: CloudBase init retry resilience
    Given initCloudBase fails on first attempt due to auth error
    When ensureDB is called again
    Then db should be properly initialized
    And no "DB is null after init" error should be thrown
