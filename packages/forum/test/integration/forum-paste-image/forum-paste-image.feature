Feature: Forum Editor Paste Image
  As a forum user
  I want to paste a clipboard image directly into the editor input
  So that I can insert images into my post/comment without using the toolbar

  Background:
    Given the forum editor is opened with username "player1"
    And the editor has empty content

  Scenario: Pasting an image in markdown mode inserts markdown image syntax
    Given the editor is in markdown mode
    And the clipboard contains an image file named "screenshot.png" with type "image/png"
    And ForumService.uploadImage resolves with tempURL "https://cloud.example/a.png"
    When the user presses Ctrl+V inside the textarea
    Then the paste event is prevented
    And uploading state becomes true then false
    And the editor content contains "\n![image](https://cloud.example/a.png)\n"

  Scenario: Pasting an image in html mode inserts an img tag
    Given the editor is in html mode (ReactQuill)
    And the clipboard contains an image file named "photo.jpg" with type "image/jpeg"
    And ForumService.uploadImage resolves with tempURL "https://cloud.example/b.jpg"
    When the user presses Ctrl+V inside the ReactQuill editor
    Then the paste event is prevented
    And uploading state becomes true then false
    And the editor html content contains "<img src=\"https://cloud.example/b.jpg\" alt=\"image\" />"

  Scenario: Pasting an image larger than 300KB auto-compresses it before upload
    Given the editor is in markdown mode
    And the clipboard contains an image file named "big.png" with size 1048576 bytes
    When the user presses Ctrl+V inside the textarea
    Then compressImage is applied to the pasted file
    And ForumService.uploadImage is called with a file whose size is less than or equal to 300KB
    And the editor content contains "\n![image](https://cloud.example/c.png)\n"

  Scenario: Pasting plain text is not intercepted and does not trigger upload
    Given the editor is in markdown mode
    And the clipboard contains only plain text "hello world"
    When the user presses Ctrl+V inside the textarea
    Then the paste event is not prevented
    And uploading state stays false
    And ForumService.uploadImage is not called

  Scenario: Pasting a non-image file is ignored without upload
    Given the editor is in markdown mode
    And the clipboard contains a file named "doc.pdf" with type "application/pdf"
    When the user presses Ctrl+V inside the textarea
    Then the paste event is not prevented
    And uploading state stays false
    And ForumService.uploadImage is not called

  Scenario: Upload failure shows an error and leaves content unchanged
    Given the editor is in markdown mode
    And the clipboard contains an image file named "fail.png" with type "image/png"
    And ForumService.uploadImage rejects with message "network error"
    When the user presses Ctrl+V inside the textarea
    Then an error message "network error" is shown
    And the editor content stays empty
    And uploading state returns to false

  Scenario: Pasting multiple images uploads each in sequence
    Given the editor is in markdown mode
    And the clipboard contains image files "one.png" and "two.png"
    And ForumService.uploadImage resolves with tempURL "https://cloud.example/one.png"
    And ForumService.uploadImage resolves with tempURL "https://cloud.example/two.png"
    When the user presses Ctrl+V inside the textarea
    Then ForumService.uploadImage is called twice
    And the editor content contains "\n![image](https://cloud.example/one.png)\n"
    And the editor content contains "\n![image](https://cloud.example/two.png)\n"
    And both uploaded images are present in the final content

  Scenario: Uploading an image via the toolbar image button inserts markdown image syntax
    Given the editor is in markdown mode
    And ForumService.uploadImage resolves with tempURL "https://cloud.example/toolbar.png"
    When the user selects an image file named "toolbar.png" with type "image/png" via the toolbar image button
    Then uploading state becomes true then false
    And the editor content contains "\n![image](https://cloud.example/toolbar.png)\n"
