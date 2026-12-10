# Copy

Rules for every visible string. IDs are stable so reviews can cite them.

- **CP-1 Sentence case.** "Clone repository", not "Clone Repository". No uppercase transforms.
- **CP-2 Verbs on buttons.** Buttons say what happens: "Clone repository", "Save identity", "Remove project". Never "OK", "Yes", or "Submit".
- **CP-3 Destructive actions name the object.** "Delete chat", "Remove project". The dialog title is a specific question: "Remove project arc-demo?"
- **CP-4 No "Are you sure?".** Say what will happen instead: "This deletes the worktree and its changes."
- **CP-5 Errors say what happened and what to do.** "Couldn't connect to GitHub. Check that gh is installed and signed in." Not "Error" or a raw stack trace. Put raw details behind a disclosure when needed.
- **CP-6 No exclamation marks, no emoji, no jokes.**
- **CP-7 Short labels.** Labels are one to three words. Descriptions are one sentence. Badges are one to three words.
- **CP-8 Consistent terms.** Use the glossary below. Do not mix synonyms in one surface.
- **CP-9 Numbers and units.** Use digits ("3 changes"), units with a space ("18.4k tokens", "5 s"), and keyboard shortcuts as `Ctrl+Shift+A` in `--font-code` keycaps.
- **CP-10 No secrets in copy.** Never show tokens, passwords, or environment values. Show "Answer hidden" for secret answers.

## Glossary

| Term | Means | Not |
| --- | --- | --- |
| workspace | The folder open in the file explorer | project (in the editor context) |
| project | A folder added to Agents | workspace, repo |
| chat | One conversation in Agents | thread (in UI copy), session |
| provider | An agent CLI Arc talks to (OpenCode, Codex, Claude, ...) | model, backend |
| model | The model a provider runs | provider |
| plugin | A JavaScript extension | extension, add-on |
| theme | Editor color theme; "app theme" is the interface style | skin |
| worktree | The Git worktree a later chat runs in | branch copy |
