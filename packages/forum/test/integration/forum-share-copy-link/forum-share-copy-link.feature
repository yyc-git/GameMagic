Feature: Forum Share Copy Link
  As a forum user
  I want to copy the post share link from the share modal
  So that the copy action works on both desktop and mobile WebView environments

  Scenario: Clipboard API is available and copies the link successfully
    Given navigator.clipboard.writeText is available and resolves
    When copyText is called with "https://forum.example.com/#/post/post-1"
    Then the copy returns true
    And navigator.clipboard.writeText was called with "https://forum.example.com/#/post/post-1"
    And document.execCommand was not called

  Scenario: navigator.clipboard is undefined falls back to execCommand
    Given navigator.clipboard is undefined
    And document.execCommand copies successfully
    When copyText is called with "https://forum.example.com/#/post/post-2"
    Then the copy returns true
    And document.execCommand was called with "copy"
    And the fallback textarea contained "https://forum.example.com/#/post/post-2"

  Scenario: Clipboard API rejects falls back to execCommand
    Given navigator.clipboard.writeText rejects with NotAllowedError
    And document.execCommand copies successfully
    When copyText is called with "https://forum.example.com/#/post/post-3"
    Then the copy returns true
    And document.execCommand was called with "copy"
    And the fallback textarea contained "https://forum.example.com/#/post/post-3"

  Scenario: both clipboard and execCommand fail returns failure
    Given navigator.clipboard.writeText rejects with NotAllowedError
    And document.execCommand returns false
    When copyText is called with "https://forum.example.com/#/post/post-4"
    Then the copy returns false
