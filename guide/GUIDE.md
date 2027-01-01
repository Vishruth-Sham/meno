<!-- Written by guide/github.ts out of pages.md. Change that one. -->

# Meno

Meno is an AI tutor app for Mac. It has a chat, lessons, a whiteboard, practice questions and your own notes.

**Start here:** [Getting started](#getting-started) · [Finding your way around](#finding-your-way-around)<br>
**Learn:** [Chat](#chat) · [Lessons](#lessons) · [Practice and Review](#practice-and-review) · [Goals and plans](#goals-and-plans) · [Map](#map)<br>
**Write and draw:** [Notes](#notes) · [Folders](#folders) · [Whiteboard](#whiteboard) · [Talking instead of typing](#talking-instead-of-typing) · [Search](#search)<br>
**Everyday:** [Reading a PDF in Preview](#reading-a-pdf-in-preview)<br>
**What Meno knows:** [About you](#about-you) · [Your folder](#your-folder) · [Memory from your chats](#memory-from-your-chats)<br>
**Reference:** [Keyboard shortcuts](#keyboard-shortcuts) · [Your data](#your-data) · [What Meno doesn’t do](#what-meno-doesnt-do)

## Getting started

Meno is an app on your Mac. It uses Claude to think, through the Claude sign-in on your Mac.

### Open it

1. Install Node.js 24.15 or newer, and sign in to Claude Code on this Mac.
2. Install Meno with the steps under “Install” on its GitHub page.
3. Open **Meno** from Applications.

To have it always at hand, right-click its icon in the Dock and choose **Options**, then **Keep in Dock**.

### Tell it about yourself

The first time, Meno asks who you are and what you want to learn. Type it, in your own words.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/first-start-dark.webp"><img src="img/first-start-light.webp" alt="The first screen. It asks you to tell Meno about yourself and what you want to learn."></picture>

Meno asks a few questions, one at a time. Press **That’s enough** whenever you like. You then see what it understood, and you can change any line before you press **Save**.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/first-list-dark.webp"><img src="img/first-list-light.webp" alt="What Meno understood, as a short list. Each line can be changed or removed."></picture>

You can also skip all of this. Nothing is kept unless you save it, and you can run it again from Settings.

> If another AI already knows you, choose **Bring in what another AI knows about you**. Meno gives you a message to paste there, and you paste the answer back.

### Try three things

1. Ask a question in the chat, such as “Do decision trees need scaling?”
2. Press <kbd>⌘J</kbd> and write a note. Meno names it and finds a folder for it.
3. Choose **New**, then **Whiteboard**, draw something, and ask about it.

## Finding your way around

Everything starts from the bar on the left.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/folders-dark.webp"><img src="img/folders-light.webp" alt="The Notes list open beside the bar, with folders and a note."></picture>

- **The logo** opens a new chat.
- **New** makes a chat, a note, a whiteboard or a folder.
- **Search** looks through everything.
- **Chats** and **Notes** open a list beside the bar.
- **Map** and **Practice** are for what you’re learning.
- **The gear** at the bottom has Settings, Docs and Trash. Docs is what you’re reading now.

### See where you are

The path at the top shows the folder and the page. Click any part of it to open that place.

### Go back

The arrow at the top left takes you to where you just were, at the same spot on the page.

### Close it, or quit

The red button only puts the window away. Meno stays ready, <kbd>⌘J</kbd> still works, and a lesson it is writing gets finished. Click its icon in the Dock to bring the window back.

<kbd>⌘Q</kbd> stops Meno. A lesson that was being written goes on when you open it again.

### In a browser

While Meno is open, it is also at `http://127.0.0.1:5180` in a browser on this Mac. It is the same Meno, with the same notes.

### Undo

Press <kbd>⌘Z</kbd> to take back the last thing you did, such as a move, a rename or a delete. Press <kbd>⇧⌘Z</kbd> to bring it back.

## Chat

Chat is where you ask, and where you tell Meno to do things. Click the logo, or choose **New**, then **Chat**.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/chat-dark.webp"><img src="img/chat-light.webp" alt="A question about decision trees, answered with a short table."></picture>

### Ask a question

Type it and press <kbd>Enter</kbd>. Meno looks things up on the web when it needs to, and links what it used. You see each step while it works, and **Stop** ends it. A reply keeps going if you leave the page or reload. You can ask in another chat meanwhile, and both are answered at the same time.

If there is no connection, or Claude is at its limit, the chat says so and keeps what you wrote. Ask again later.

### Be taught

Say “teach me” and a topic. Meno explains it right there, starting from what you already know. The first line says where it starts and what it skips. If that’s wrong, just say so, such as “I know that already”.

Say “go on” for the next part, or “smaller” if it’s too much. If you’d rather be asked questions, say so. Say “just explain it” when you’ve had enough of them.

### Pick the model

The name in the box is the Claude model that answers. Click it to pick another one: Fable, Opus, Sonnet or Haiku. It counts from your next question, in every chat, and under your notes and lessons too.

Whiteboards have a model of their own, and Settings has the rest, under **Models**.

### Have something made

Ask for a note, a whiteboard or a quiz, and it opens beside the chat. You can keep talking about it while you look at it.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/chat-board-dark.webp"><img src="img/chat-board-light.webp" alt="A whiteboard that Meno drew, open beside the chat that asked for it."></picture>

A card in the chat brings it back later. The arrows at its top right give it the full width.

Ask for a lesson, exercises or a whole course, and you get an outline first. Say what to change, or press **Write**. Nothing is written before that.

### Have your notebook tidied

Ask Meno to rename, move, merge or throw away pages. For a big clean-up you get one list and give one yes. **Undo** under the reply takes it all back.

### Change a reply

- **Wait, what?** puts it more simply.
- **Undo** takes back what the reply did.
- **Remove** takes the reply away.

> Working with another AI too? Ask Meno what to paste there. You get a card with a **Copy** button.

## Lessons

A lesson is a chapter that Meno writes for you. Ask in Chat for one lesson, a set of exercises or a whole course.

### See the outline first

Before anything is written, an outline opens beside the chat. It shows everything that will be covered.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/outline-dark.webp"><img src="img/outline-light.webp" alt="An outline of five lessons on how the internet works, open beside the chat that asked for it."></picture>

- **Several lessons:** the parts that every one covers are at the top, and the lessons are below. Click one to see its goal and what goes into each part.
- **One lesson:** its goal is at the top, and its parts are the list. Click a part to see its points.
- **More detail** shows the rest of the plan for a lesson: how deep it goes, the main example, what it builds on and what is not in it. In a set of lessons it also shows each point in order. Ask in the chat to change any of it.
- **You have this** marks a lesson you already have. It isn’t written again.

### Change it

Say what you want in the chat, such as “add a worked example to all of them” or “I know this one, do encryption instead”. What changed turns blue. “Take that back” undoes it.

The cross on a row takes it out, and it moves to **Left out** at the bottom. Click a name there to put it in.

### Have it written

Press **Write**, or say “go ahead” in the chat. Everything in the outline is written, in that order. You see how many are done, and can read each one as soon as it says **Ready**. Click it to open it.

**Stop** ends the writing and keeps what is there. **Write** goes on from there. A lesson that hasn’t begun stands only in the outline, and shows up in your notes once it has.

Lessons are written with your Claude plan. If API credits are set up for lessons, those are used first, and your plan does the rest.

### How a lesson is written

Lessons are written one after another, each in three steps.

1. **Writing.** Claude reads several good pages on the web, not just one, and writes the whole lesson. Open it from **Notes** to read each page as it comes. Until the lesson is finished, its pages say “Not checked yet”.
2. **Reviewing.** Code in the lesson is run to see that it works, and a second Claude looks for mistakes and for what is missing.
3. **The final version.** What the review found is put right, and the rest stays as it was. Claude has to answer for every single point. A mistake that couldn’t be put right gets “this may be wrong” beside it. Anything else that is left stands under **Still open** in its sources.

In a set, every main idea is taught in one lesson only, and the others point to it. The outline shows this under **More detail**, as “Taught only here”. The lessons also use the same letters for the same things.

### When a lesson is paused

If the connection drops, or Claude is busy or at its limit, the outline says **Paused** and why. The lessons behind it wait too. They go on by themselves once Claude can be reached again, and nothing that was written is lost.

If Claude isn’t signed in on this Mac, sign in again and they go on. If a lesson stops for another reason, the chat tells you. Say “carry on” there, or press **Write**.

### Read a lesson

Turn the pages at the bottom. A lesson opens again where you left it. You can’t edit a lesson, and it never asks you questions by itself.

A lesson reads like a textbook. Its parts and figures are numbered, so you can ask about “figure 2.1” in the chat beside it. New terms are in italics, and charts and diagrams look drawn by hand. The page fills most of the window, and gets larger words on a large screen. A small number after a sentence shows which page on the web it rests on. Press it to open that page, or look at the foot of the page for all of them.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/lesson-dark.webp"><img src="img/lesson-light.webp" alt="A page of a lesson on scaling, with a numbered figure and a small number that leads to its source."></picture>

**Outline** at the top right shows what the lesson covers and what was left out of it. Add a part there and press **Write**, and only that part is written. The rest stays word for word.

### Ask while you read

Type in the box, and a chat opens on the right while the lesson stays on the left. It knows the lesson and the page you’re on. Select words first to ask about exactly those.

You get a short, plain explanation, and it doesn’t quiz you. Ask for more and you get more. When a page asks you to try something yourself and you ask for the answer, you get the first part of it. Ask again and you get all of it.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/lesson-chat-dark.webp"><img src="img/lesson-chat-light.webp" alt="A lesson on the left, and a chat about it on the right."></picture>

It works like any other chat, and you find it under **Chats** too. Say “quiz me on this”, “make notes of this” or “put this on a whiteboard”, and that opens in the lesson’s place. Close it and the lesson is back.

- **The cross** closes the chat. **Chat** at the top right of the lesson opens it again.
- **The plus** starts a new chat on the same lesson. The chat’s name opens the ones before.
- **Asked before**, under the chat’s name, has what you asked under a lesson before these chats existed.

Ask “what is this based on?” to see the lesson’s sources, or ask for something to be added to it. New lessons and plans are made in a chat of their own.

## Practice and Review

Practice gives you a short sheet of new questions on a topic you choose. Click **Practice**, then a topic. To practise anything else, choose **Another topic** and name it.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/practice-dark.webp"><img src="img/practice-light.webp" alt="The Practice page, with topics to click."></picture>

### Answer the sheet

There are up to five questions, and they aren’t all the same kind. You might pick the right graph, point at a chart, find the wrong line of code, sort things, choose an answer, or write a sentence or two.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/practice-sheet-dark.webp"><img src="img/practice-sheet-light.webp" alt="A question that asks you to pick one of three graphs."></picture>

You can leave halfway. The sheet opens again as you left it.

### Check it

Press **Check all** when every question has an answer. You see what was right, and why.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/practice-checked-dark.webp"><img src="img/practice-checked-light.webp" alt="Two questions after checking, each with the reason under it."></picture>

If a result isn’t fair, open the three dots beside it. You can say that you misread it, that you got lucky, or that the question is wrong. It then doesn’t count.

### Review

**Review** is a small button under the box of an empty chat. It shows only when something you once knew is worth asking again. Once you finish it, it is gone for the day.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/chat-new-dark.webp"><img src="img/chat-new-light.webp" alt="An empty chat with the Review button under the box."></picture>

## Goals and plans

Tell Chat what you’re working towards. Meno makes a plan: the subjects in order, and what you’ll learn in each.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/plan-dark.webp"><img src="img/plan-light.webp" alt="A plan for learning machine learning, with six subjects in order."></picture>

1. Say your goal, such as “I want to understand machine learning”.
2. Click a subject to see what you’ll learn, why it is there and what it builds on.
3. Change the plan by saying so, or take a subject off with its cross.
4. Press **Start**.

The plan then shows on your Map. You can have several goals. Meno never suggests one unless you ask.

## Map

The Map shows your topics, what builds on what, and what comes next for your goal.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/map-dark.webp"><img src="img/map-light.webp" alt="The Map for one goal, with the next topic in blue."></picture>

- **Click a topic** to see how it stands, then open it or learn it.
- **Pick a goal** at the top left. You can also rename it, put it away or bring it back there.
- **Read the key** at the bottom left. It says what the looks on your Map mean, such as what’s next, begun or not yet. Later you may also see topics that have faded or are due for a recheck.

The Map changes by itself as you learn and answer questions. You can also tell it things in its box, such as “put gradient descent first”. It has no dates or deadlines.

## Notes

Press <kbd>⌘J</kbd> anywhere and write. That’s all it takes.

It works in other apps too, as long as Meno is open: its window comes to the front with an empty note. While Meno is open, <kbd>⌘J</kbd> therefore does nothing else in those apps, such as VS Code or Finder. To give it back to them, choose **⌘J from Any App** in the **Meno** menu at the top of the screen.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/note-dark.webp"><img src="img/note-light.webp" alt="A note with a list, a formula, a table and checkboxes."></picture>

### Where a note goes

Once you leave it, Meno gives the note a name and puts it in the folder it fits. If it isn’t sure, the note stays in Notes. A note you start inside a folder stays there, and a name you gave it stays too. A note you start from another app never counts as inside a folder.

You can also type “note:” and a thought in the box of any page.

### What a note can hold

Notes use Markdown, so `##` begins a heading and `-` begins a list. They can also hold checkboxes, tables, formulas, code, charts, diagrams and drawings. Click a table cell to type in it. Click a drawing to open it full size. Notes save by themselves.

### Ask about a note

Use the box under the page. Meno can explain what you wrote, or add a drawing. It isn’t told which words you selected, so name the part you mean.

### Bring notes in

Drop Markdown or text files, or a whole folder of them, on the window.

## Folders

Click **Notes** to see your folders. Each one shows its lessons and your own notes apart.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/folders-dark.webp"><img src="img/folders-light.webp" alt="A folder open in the Notes list."></picture>

- **Add to a folder** with its <kbd>+</kbd>. It makes a note, a whiteboard or another folder inside.
- **Move things** by dragging them, into a folder or into another order.
- **Rename** with a double-click.
- **Everything else**, such as Move to trash, is under a right-click or the three dots.

## Whiteboard

A whiteboard is for thinking with your hands. Meno sees what you draw, handwriting included, and answers beside it. Choose **New**, then **Whiteboard**, or ask for one in Chat.

### Circle something and ask about it

1. Press <kbd>Q</kbd>, or pick the dotted circle at the end of the tools.
2. Circle, underline or cross out what you mean.
3. Type or say your question. “This” and “here” mean what you marked.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/board-ask-dark.webp"><img src="img/board-ask-light.webp" alt="The cache is circled with the dotted marker, and a question is typed in the box."></picture>

The answer comes right above the box. The dotted mark is only for asking, so it never becomes part of your drawing.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/board-answer-dark.webp"><img src="img/board-answer-light.webp" alt="Meno’s answer, just above the box."></picture>

> You don’t have to circle. If you select something first, or leave the mouse over it, “this” means that.

### Draw

Use the pen, text, boxes, ovals and arrows. To type, pick the **T** and click where the words should go. Their colour and size are at the top left, also while you type. The shape pen turns a rough shape into a clean one. Arrows stay attached when you move what they join.

### Pick the model

The name in the box is the model that answers and draws on whiteboards. Click it to pick another one. Chat keeps its own.

### Let Meno work on the board

- **Draw it.** “Draw how a request reaches the database.”
- **Clean it.** “Clean this” straightens your drawing.
- **Test it.** “Poke holes” makes Meno question your design, one point at a time.
- **Walk through it.** “Trace what happens when I log in” puts numbers on the way.
- **Write it up.** “Make notes from this” turns the board into a page.

Meno changes what you drew only when you ask it to. Marks that only help an answer go away with it, unless you say to keep them. The button at the top right shows what you asked earlier on this board.

A drawing inside a note works the same way once you click it open.

### Give a board a persona

A persona is a file of yours that says who answers on a board, such as a strict teacher who answers with questions. It can say how to answer and what to hold back.

1. Write it down in a text or Markdown file, as you would brief a person.
2. Click the person at the top right of the board, then **Add file**.
3. Talk to the box as usual.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/persona-dark.webp"><img src="img/persona-light.webp" alt="A whiteboard with a strict teacher as its persona, asking back."></picture>

Meno still sees the board and draws when you ask. With Opus as the model, it thinks before it answers. The persona knows everything you said there since you picked it.

- **Each board has its own.** A new board starts with Meno. The personas you added are on the list of every board.
- **To change one**, add the file again under the same name.
- **To go back**, choose **Meno** on the same list.

> The persona speaks when you do. Say “let’s start” to begin.

## Talking instead of typing

### In the app

The app has no microphone of its own. Use a dictation tool, such as Wispr Flow or the dictation of your Mac: click where the words should go and speak.

### In Chrome

With Meno open, go to `http://127.0.0.1:5180` in Chrome. There you can speak anywhere there is a box.

- **On a page, the Map or a whiteboard:** hold the blue mark in the box, talk, and let go to send. Or tap it, keep your hands free to draw, and tap again when you’re done.
- **In Chat:** click the microphone, talk, and click it again. Your words wait in the box until you send them.

Press <kbd>Esc</kbd> to call it off.

> This uses Chrome’s speech recognition, so the sound goes to Google. Chrome asks for the microphone the first time.

## Search

Press <kbd>⌘K</kbd> and type. Results come as you type, and <kbd>Enter</kbd> opens the first one.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/search-dark.webp"><img src="img/search-light.webp" alt="Search with one result."></picture>

Search looks through your notes, lessons, drawings, chats and the files about you. A result opens at the words it found.

## Reading a PDF in Preview

Read a PDF in Preview as you always do. When something is unclear, highlight it, and Meno explains it beside the page.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/preview-dark.webp"><img src="img/preview-light.webp" alt="A line highlighted in a PDF, with Meno’s answer in a small window beside it."></picture>

### Turn it on

It starts out off, because your Mac has to allow it first.

1. Open Settings and set **Answer in Preview** to **On**.
2. Press **Open System Settings**. Under **Privacy & Security**, **Device Control and Data Access**, turn on **Meno Highlights**. Settings in Meno then says that it is ready.

Some updates of the Mac app make your Mac ask for this once more. Meno says so beside Preview, with the same button.

It works for as long as Meno is open, also with its window closed. If you quit Meno, there is no dot.

Your Mac may also ask once for each folder that your PDFs are in, such as Downloads. That lets Meno read the pages around what you highlight. If you say no, it answers from the highlight alone.

### Ask about a line

1. Drag over some words in the PDF, as if to copy them. Preview’s own marker pen is not needed.
2. Click the Meno dot that appears beside them, or press <kbd>⇧⌘J</kbd>.
3. Type under the answer to ask more. Meno can look through the whole PDF for it.

Press <kbd>Esc</kbd> to close the small window. An answer that isn’t finished goes on in Meno.

### Find it again

Each PDF gets a chat in Meno, with what you highlighted, the name of the PDF and the page. The page is left out when Meno can’t be sure of it. Press the name of the PDF to open it again. If you highlight more in the same PDF within an hour, it goes in the same chat.

The arrow at the top of the small window opens that chat in Meno.

### Let it remember what you read

Meno can keep short notes on each PDF you ask about, and use them when you ask in that PDF again. An answer on page 200 can then lean on something from page 40.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/reading-notes-dark.webp"><img src="img/reading-notes-light.webp" alt="The notes on one PDF, page by page, with what the book says and what was asked."></picture>

**It starts out Off.** Open Settings and set **Reading notes** to **On**. The PDFs you ask about then come up under it by themselves.

- **Tags.** Under an answer, small blue tags such as “p. 34” or “You asked · p. 36” show what it went by. Click one and Preview opens there.
- **Coming back.** Highlight something on a page you asked about before, and a line on top shows what you asked then. Click it to open that chat. Highlight the very same words, and the answer from then is there at once. **Ask again** gets a new one.
- **Your chats.** Chats about a PDF stand together under its name. Click the name to see its notes.
- **The notes.** Click a line to correct it, or × to forget it. **Forget this book** forgets all of them. Press **Undo** to take that back.

The notes come only from what you ask about: what you highlight, the page it’s on, and what you and Meno say. Meno doesn’t keep track of what you’ve read. It writes them once, about an hour after your last question in that PDF. The notes on one PDF are only used in that PDF.

### What Meno sees

It looks at Preview only, and only while Preview is in front. It sees what you highlight and which PDF is open, not your screen. What you ask about goes to Claude with a few pages around it, and other pages of that PDF when your next question needs them. Where the PDF is on your Mac stays on your Mac, and Meno keeps no copy of the PDF. With **Reading notes** on, the pages you highlighted on go to Claude once more, to write the notes.

> The switch in System Settings is worded for much more than that, because macOS has no smaller one. Turn **Answer in Preview** off in Meno and nothing is looked at any more.

## About you

Meno explains things better when it knows a little about you. Everything it goes by is in Settings, where you can change it.

<picture><source media="(prefers-color-scheme: dark)" srcset="img/settings-dark.webp"><img src="img/settings-light.webp" alt="About you in Settings."></picture>

### Change a line

Click a line to change it, or its cross to remove it. For a subject you can also set how well you know it: new, some, rusty or solid. You can tell Chat instead, such as “I’m not rusty in statistics any more”.

### Add files about you

Choose **Add file**, or drop files on Settings. A write-up of a project works well. PDF, Word and text files are fine, up to 50 MB each. Meno picks out what helps it teach you. If a file is a scan, press **Read with Claude**.

### Pick the models

Under **Models**, each part of Meno has its Claude model: chat, whiteboards, lesson outlines, writing and reviewing lessons, practice, notes, answers in Preview if you have the Mac app, and what Meno knows about you. Click the name to pick another one. The one it had from the start says **Default**.

Fable is the strongest, and uses up your Claude plan the fastest. Haiku is the quickest and uses the least.

A lesson that is being written is finished by the model it began with. One that waits, such as for a limit, goes on with the one you pick. When you pick another model for writing, Meno has lessons reviewed by a different one, unless you pick that too.

Small jobs behind the scenes, such as naming a chat, keep a model of their own.

### Change how Meno looks

At the end of Settings, choose a **Background**: White, Grey or Dark. Dark is the dark theme.

## Your folder

If you keep notes somewhere else, such as an Obsidian vault, Meno can read them there. Nothing has to be moved.

1. Open **Settings** and find **Your folder**.
2. Press **Choose a folder**.
3. Ask Chat about what is in it, or have a whiteboard draw from it.

Meno only reads the folder. It never changes a file there. It reads Markdown and text files, one folder at a time. To keep a file in Meno, press **Bring into Meno** under a reply that used it. That makes a copy.

What Meno reads there goes to Claude with your question.

## Memory from your chats

Meno keeps short lines about what came out of your chats, such as what clicked and what you got stuck on. It writes them ten minutes after a chat goes quiet, or when you start a new one.

**It starts out Off.** The lines are saved but not used. To let Meno use them, open Settings and set **Memory from your chats** to **On**.

In the same place you can see every line by subject, fix it, forget it, or open the chat it came from.

## Keyboard shortcuts

### Anywhere

| Key | What it does |
| --- | --- |
| <kbd>⌘K</kbd> | Search |
| <kbd>⌘J</kbd> | New note, also from other apps |
| <kbd>⇧⌘J</kbd> | Ask about what is highlighted in Preview, once that is on |
| <kbd>⌘F</kbd> | Find words on this page |
| <kbd>⌘[</kbd> <kbd>⌘]</kbd> | Back and forward |
| <kbd>⌘Z</kbd> | Undo |
| <kbd>⇧⌘Z</kbd> | Redo |
| <kbd>Enter</kbd> | Send |
| <kbd>⇧Enter</kbd> | New line in the box |
| <kbd>Esc</kbd> | Stop a reply, or close a list |

### Whiteboard tools

| Key | Tool |
| --- | --- |
| <kbd>V</kbd> | Select |
| <kbd>P</kbd> | Draw |
| <kbd>S</kbd> | Shape pen |
| <kbd>T</kbd> | Text |
| <kbd>R</kbd> | Rectangle |
| <kbd>O</kbd> | Ellipse |
| <kbd>A</kbd> | Arrow |
| <kbd>E</kbd> | Eraser |
| <kbd>Q</kbd> | Ask about |

### On the whiteboard

| Key | What it does |
| --- | --- |
| <kbd>⌘A</kbd> | Select everything |
| <kbd>⌘C</kbd> <kbd>⌘X</kbd> <kbd>⌘V</kbd> | Copy, cut and paste |
| <kbd>⌘D</kbd> | Duplicate |
| <kbd>⌘G</kbd> | Group |
| <kbd>⇧⌘G</kbd> | Ungroup |
| <kbd>Space</kbd> and drag | Move around the board |
| <kbd>⌘+</kbd> <kbd>⌘−</kbd> | Zoom in or out |
| <kbd>⌘0</kbd> | Back to full size |
| <kbd>⇧1</kbd> | Fit everything in view |
| <kbd>⇧2</kbd> | Fit what is selected |
| Arrow keys | Nudge, further with <kbd>⇧</kbd> |
| <kbd>Delete</kbd> | Remove what is selected |

## Your data

### Where it is

Everything you write is kept on your Mac, in `~/Library/Application Support/Meno/notebook`. Meno makes a backup each day and keeps seven daily and four weekly ones. Beside them is an `export` folder with your pages as plain files, which any program can open.

### What leaves your Mac

- Your questions go to Claude, with what Meno reads to answer them.
- What you ask about in Preview goes to Claude, with the pages of that PDF that it needs. With Reading notes on, the pages you highlighted on go once more, for the notes.
- Web searches go out when an answer needs one.
- If you talk to Meno in Chrome, the sound goes to Google. A dictation tool has its own rules.

### Get something back

What you throw away goes to **Trash**, under the gear. Press **Put back** to return it. To go back to a daily backup, quit Meno and run these in Terminal:

```
cd ~/Library/"Application Support"/Meno/app
npm run notebook -- copies
npm run notebook -- restore <copy>
```

What you have now is set aside, not thrown away.

## What Meno doesn’t do

- **Circling works on whiteboards only.** It isn’t there on notes or lessons.
- **No pictures in notes.** You can add drawings, but not photos. Meno also can’t see pictures inside your files.
- **No older versions of a page.** Undo, Trash and the daily backups are the ways back.
- **No PDF or Word files in your folder.** Add those under Files about you instead.
- **Answers beside a PDF are in Preview only.** Not in a browser or another PDF app. Scans without text can’t be highlighted, and get no reading notes.
- **No reminders and no deadlines.**
