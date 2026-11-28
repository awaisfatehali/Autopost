# Feedback coverage

Inventory of user actions before this system, and how each one is handled now. Loads that only display data keep their skeleton or empty state. Their failures use the centered popup. A success popup is reserved for an action that changes something.

| Action | While it runs | Before | Now |
| --- | --- | --- | --- |
| profile.save | Button stays pressable | Inline "Profile saved." or an error sentence | Popup. Failure popup from the API. |
| profile.logo | No loading state | Inline "Logo saved." or an error sentence | Success or warning popup. |
| profile.robots | Dialog for turning the override on | No success text | Confirm dialog, then a success popup. |
| profile.target | Existing dialog | Inline error | Failure popup. Success still depends on the dialog result. |
| settings.save | No loading state | Inline "Settings saved." | Success popup. |
| settings.test-ai | No loading state | Inline text, including the word JSON | Progress popup, then success or the API failure popup. |
| settings.test-github | No loading state | Inline server sentence | Progress popup, then a success popup with the check result. |
| settings.crawl-limits | No loading state | Inline "Crawl limits saved." | Success popup. |
| crawl.start | Button disabled | Inline status | Progress popup, then "Crawl started". |
| crawl.cancel | Button disabled | Inline error only | Confirm popup, then a progress popup and a success popup. |
| crawl.export | Browser download | No message | The file downloads. No popup, because the browser owns the download. |
| scan.run | Button label changes | Inline counts | Progress popup, then a success popup with the counts. |
| scan.confirm | Button label changes | Inline sentence | Success popup. |
| fixes.draft-open | Button label changes | Inline sentence or console 400 | Progress popup. Success names the pull request and links to it. |
| fixes.approve | Part of the same click | Inline error | Covered by the draft-open flow. A failed approval shows a warning popup. |
| fixes.merge | Button stays pressable | Inline sentence | Progress popup, then a success popup. |
| fixes.close | Button stays pressable | Inline sentence | Confirm, then a success popup. |
| fixes.undo | Button stays pressable | Inline sentence or a raw diff | Confirm. A conflict keeps the original lines on the page and explains them in a warning popup. |
| fixes.refresh | No loading state | Console 503 | The API client shows a timeout or failure popup. The stored fix still opens. |
| blog.topics | Button disabled | Inline error | Progress popup, then "Topic suggestions are ready". |
| blog.draft | Button disabled | Inline error | Progress popup, then "Draft started". |
| blog.save | No loading state | Inline error | Success popup. |
| pages.draft | Same component as blog.draft | Inline error | Same progress and success popups. |
| pages.save | Same component as blog.save | Inline error | Success popup. |
| content.publish | Button disabled | Inline error | Progress popup, then the review drawer. |
| auth.login | Button shows "Signing in" | Inline notice | Field error plus a summary popup for a short password. Server failures use the popup. |
| auth.logout | No loading state | Redirect only | Confirm, then a success popup and the sign-in page. |

Places that used to show technical text:

- The API error handler returned "The request failed." or a database driver name. It now returns a code, a plain message, a next step, and a reference id.
- The browser console showed only the HTTP status for draft and refresh. Those failures now use the popup.
- Settings said the AI connection "returned JSON". That sentence is gone.
- Show details contains the code and reference only.

Intentionally inline:

- Field errors stay next to the field, and a popup summarizes them.
- An undo that cannot be applied cleanly keeps the original lines on the page, because the popup cannot hold the line-by-line change.
- Crawl and fix lists still render the data itself. A popup on every successful page load would hide the page.
- CSV and JSON export links stay as downloads.
- The review drawer still shows the diff. The result of approve and open is a popup.
