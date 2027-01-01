<h1 align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="media/logo-dark.svg"><img src="media/logo-light.svg" width="72" alt=""></picture><br>Meno</h1>
<p align="center">AI tutor app for Mac</p>

<p align="center"><a href="https://github.com/Vishruth-Sham/meno/releases/tag/launch-film"><picture><source type="image/avif" srcset="media/launch.avif"><img src="media/launch.webp" alt="Meno drawing the phases of the Moon on a whiteboard, writing a lesson, filing a note, remembering a chat and giving a quiz"></picture></a></p>

## Features

### Chat

Meno's chat creates and edits notes, lessons, whiteboards and quizzes.

<picture><source media="(prefers-color-scheme: dark)" srcset="guide/img/chat-board-dark.webp"><img src="guide/img/chat-board-light.webp" alt="A chat with the whiteboard it drew beside it"></picture>

### Learning plans

Meno turns a goal into an ordered list of subjects to learn.

<picture><source media="(prefers-color-scheme: dark)" srcset="guide/img/plan-dark.webp"><img src="guide/img/plan-light.webp" alt="A learning plan with six subjects"></picture>

### Lessons

Meno writes lessons from an outline you approve, cites its web sources and reviews each draft.

<picture><source media="(prefers-color-scheme: dark)" srcset="guide/img/outline-dark.webp"><img src="guide/img/outline-light.webp" alt="The outline of a course beside the chat"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="media/lesson-dark.webp"><img src="media/lesson-light.webp" alt="A lesson page with a chart"></picture>

Each lesson has a side chat that gets the current page as context.

<picture><source media="(prefers-color-scheme: dark)" srcset="guide/img/lesson-chat-dark.webp"><img src="guide/img/lesson-chat-light.webp" alt="A lesson with a chat beside it"></picture>

### Whiteboard

Meno has an AI native whiteboard with a persona, making it an active collaborator.

<picture><source media="(prefers-color-scheme: dark)" srcset="media/whiteboard-dark.webp"><img src="media/whiteboard-light.webp" alt="A whiteboard with the Sun, Earth and Moon, and an answer from the Astronomer persona"></picture>

### Practice

Meno generates a short quiz on any topic and explains each result.

<picture><source media="(prefers-color-scheme: dark)" srcset="guide/img/practice-sheet-dark.webp"><img src="guide/img/practice-sheet-light.webp" alt="A quiz question with three graphs to choose from"></picture>

### Map

The Map shows the topics of a goal, how they depend on each other and which one is next.

<picture><source media="(prefers-color-scheme: dark)" srcset="media/map-dark.webp"><img src="media/map-light.webp" alt="The Map of a plan for learning the night sky"></picture>

### Notes

Notes are Markdown with math, code, tables, charts and drawings.

<picture><source media="(prefers-color-scheme: dark)" srcset="guide/img/note-dark.webp"><img src="guide/img/note-light.webp" alt="A note with a formula, a table and checkboxes"></picture>

Meno names new notes and files them in the folder they fit.

<picture><source media="(prefers-color-scheme: dark)" srcset="media/filing-dark.webp"><img src="media/filing-light.webp" alt="A note that Meno named and put in the Astronomy folder"></picture>

### Memory

Meno builds a memory from your chats, grouped by subject, and uses it in replies and lessons when you turn it on.

<picture><source media="(prefers-color-scheme: dark)" srcset="media/memory-dark.webp"><img src="media/memory-light.webp" alt="What Meno remembers, by subject, with two lines about bread making"></picture>

### PDFs

Highlight text in Preview and Meno explains it in a window beside the page.

<picture><source media="(prefers-color-scheme: dark)" srcset="guide/img/preview-dark.webp"><img src="guide/img/preview-light.webp" alt="A highlighted sentence in a PDF with an answer beside it"></picture>

### More

- New note from any app with <kbd>⌘J</kbd>
- Search across notes, lessons, drawings and chats with <kbd>⌘K</kbd>
- Review questions on topics you answered before
- Read-only access to an Obsidian vault or another folder of notes
- Optional memory of your questions about PDFs
- Files about you that chat and whiteboards can read
- Choice of Claude model for chat, lessons, whiteboards and practice
- Voice input when Meno is open in Chrome
- Undo for Claude's changes, and daily backups

See the [docs](guide/GUIDE.md) for details.

## Install

You need macOS, [Node.js](https://nodejs.org) 24.15 or newer, [Python](https://www.python.org/downloads/) 3.12 or newer, Apple's command line tools (`xcode-select --install`) and [Claude Code](https://code.claude.com/docs/en/setup), signed in. Meno uses your Claude plan.

```sh
git clone https://github.com/Vishruth-Sham/meno.git
cd meno
npm install
npm run python
npx vite build
(cd mac && npm install)
mac/install.sh first
```

Then open Meno from Applications.

To update, pull, run `npm install` and `npx vite build` again, and then `mac/install.sh update-1`, with a new name each time. The name is used for the backup it makes.

Your notes and chats are stored in `~/Library/Application Support/Meno`. What you ask, and what Meno reads to answer it, is sent to Claude.

## License

[MIT](LICENSE). Parts of the whiteboard come from [Excalidraw](NOTICE.md).
