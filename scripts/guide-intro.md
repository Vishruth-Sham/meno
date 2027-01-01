# Meno’s prompts

What Meno tells Claude stands in this folder: how to talk, how to teach, how to write lessons and quizzes, and when to do what. Each prompt is one text file that you can open, read and change like a note.

## Where to start reading

These eight decide most of what you notice in Meno. Read them in this order.

1. [Chat](chat/chat.md) is behind every reply on the Chat page.
2. [What Claude is told about you](shared/about-them.md) is how your own lines, your goals and your plan are put to Claude.
3. [Teach me](teacher/teach-me.md) is how a subject is explained to you.
4. [How an outline is made](lessons/outline-rules.md) decides what a lesson covers.
5. [Writing a lesson](lessons/write.md) and [how a chapter is written](lessons/style.md) decide how it reads.
6. [Reviewing a lesson](lessons/review.md) decides what is let through.
7. [Writing a quiz](practice/write-questions.md) decides what you are asked.
8. [The teacher](teacher/teacher.md) is how Meno talks while you work on a question.

For each of them, open the full example as well. It shows one whole message exactly as Claude gets it, with everything filled in.

## How a file looks

At the top it says what the prompt is for and when it runs. Claude never sees that part. Below it come the words for Claude, in pieces. Each piece has a line with its name above it, such as `---- instructions ----`. Most files have one long piece and a few short ones that are only put in when they apply.

Something like `{{topic}}` is a blank. Meno fills it in each time, and this page says with what.

## Changing one

Open a file, change its sentences and start Meno again. The Mac app runs a copy of its own, so there the change counts once Meno is installed again (`mac/README.md`). You can also ask Claude Code in this project for what you want different, in your own words.

Leave these as they are, because Meno counts on them:

- The blanks, and the lines with the names of the pieces.
- A line that says in which form Claude has to answer, such as “Return one JSON object”, and the names in it.
- Words in capitals, names of tools such as `write_page`, and a word Claude is to answer with, such as “Asked”.

A whole piece can only be taken out together with the code that asks for it. An empty piece counts as a mistake, and then Meno uses the old words of that whole file. The same happens when a blank is missing. Meno keeps working, and its log says which file it was.

A full example keeps the old words until it is made again.

## What is not here

How long, how many and which model stand together in one other file, [server/settings.ts](../server/settings.ts). For example, that Chat remembers the last 24 messages, that a quiz has five questions, and who writes and who reviews a lesson. The models there are the ones Meno has from the start: another one picked in Meno, in the box or in its Settings, goes before it. A few limits are also said in the words of a prompt, such as “at most six”. When you change such a number, change both.

A few things still stand in the code itself:

- How a result is put when Claude looks something up, such as “Nothing was found.”, “written by them”, or how far the lessons of an outline are.
- What the review of a lesson is told about each fault, such as “This was left open.”
- The names of your notes, dates and numbers, and how they are lined up in a message.
- A few rules that go by words and not by meaning: one that deletes sentences that sound like praise, two that drop lines about you that sound private or like a judgment, and two in lessons that look for the words “diagram” and “question”.
- The order of a hint, a second hint and then the answer.

# For the agents who work on this

`npm run prompts` writes this page and `server/promptShape.ts`, which tells the code the pieces and blanks of each file. Run it after changing a head, a piece name, a blank or a setting. The words at the beginning and here come from `scripts/guide-intro.md`, and the rest from the heads of the files and from `server/settings.ts`.

`npm run prompts -- examples` makes the examples again. It runs the tests with pretend models, writes down every call, and takes one call for each prompt, from the made-up person in `tests/unit/examples.test.ts` where there is one. A test says when an example is older than its prompts.

`MENO_RECORD=<folder> npm test` only writes the calls down. Two such folders, from before and after a change, show what Claude is given differently.
