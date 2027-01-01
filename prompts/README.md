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

# Every prompt

## Used everywhere

### [What Claude is told about the person](shared/about-them.md)

Gives what they said about themselves, their goals, their study plan and what came out of earlier chats.

**When it runs.** Put into messages to the teacher, Teach me, outlines, lessons and whiteboards. In Chat only how they want to be taught and who they are come along with every message, and Claude looks up their goals and plan when it needs them. Only what is known is there.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [A goal changed in Settings](examples/chat/about-you.md), [Chat](examples/chat/chat.md), [Changing a lesson that is there](examples/lessons/change.md), [Lesson, step 3: the final version](examples/lessons/final.md), [Making an outline](examples/lessons/outline.md), [Lesson, step 2: the review](examples/lessons/review.md), [Lesson, step 1: writing it](examples/lessons/write.md), [Answers in Preview](examples/pdf/highlight.md), [Teach me](examples/teacher/teach-me.md), [The teacher](examples/teacher/teacher.md), [On a whiteboard](examples/whiteboard/whiteboard.md).

**What fills the blanks.**

- `{{lines}}`: their own lines, one under the other
- `{{subjects}}`: the subjects, by name, with what they said of each
- `{{count}}`: how many goals they have
- `{{which}}`: which goal they look at, from one of the pieces below
- `{{goal}}`: what they work towards, or the name of a goal
- `{{by}}`: when it is
- `{{plan}}`: the study plan, put together from the pieces below
- `{{goals}}`: names of goals
- `{{end}}`: what they can do once the plan is done
- `{{subject}}`: the subject it begins with
- `{{number}}`: its place in the plan
- `{{name}}`: the name of the subject
- `{{known}}`: the piece “known already”, or nothing
- `{{why}}`: why it is in the plan
- `{{learn}}`: what they learn in it
- `{{able}}`: what they can do after it
- `{{notes}}`: lines from earlier chats, by topic

### [How a diagram is written](shared/diagram.md)

Teaches how to write a small diagram that Meno can draw.

**When it runs.** Put into Chat, the teacher, Teach me and lessons, wherever a diagram may stand. Left out for somebody who wants no pictures.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [Chat](examples/chat/chat.md), [Changing a lesson that is there](examples/lessons/change.md), [Lesson, step 3: the final version](examples/lessons/final.md), [Lesson, step 1: writing it](examples/lessons/write.md), [Teach me](examples/teacher/teach-me.md).

### [What every call ends with](shared/every-call.md)

Stands at the end of the instructions of every call, or asks again when an answer could not be read.

**When it runs.** Always.

**Which model.** All of them.

**What fills the blanks.**

- `{{shape}}`: the form the answer has to have, written out
- `{{text}}`: what was said, or what is asked

## Chat

### [Chat](chat/chat.md)

Answers anything they ask on the Chat page, and does things in the notebook with the tools.

**When it runs.** Every message they send in a chat. Also the chat beside a lesson, a quiz, an outline or a whiteboard.

**Which model.** Sonnet 5.6, without thinking first. It has at most 25 minutes.

**What fills the blanks.**

- `{{what_it_is_given}}`: one of the two pieces below it, depending on whether earlier chats may be used

**What Claude really gets.** [A full example](examples/chat/chat.md).

### [What stands around a message in Chat](chat/message.md)

Gives Chat what it needs beside the words they typed: the time, what was said before, and what is open beside the chat.

**When it runs.** Every message in a chat. Only the pieces that apply are there.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [Chat](examples/chat/chat.md), [On a whiteboard](examples/whiteboard/whiteboard.md).

**What fills the blanks.**

- `{{now}}`: the day and the time
- `{{began}}`: the piece “it began earlier”, or nothing
- `{{said}}`: the last messages, theirs and Meno’s
- `{{words}}`: what they typed or marked
- `{{page}}`: a page by its id and name
- `{{pages}}`: pages by their ids and names
- `{{text}}`: what is on it
- `{{more}}`: the piece “it goes on”, or nothing
- `{{things}}`: what they marked on the whiteboard
- `{{title}}`: its name
- `{{state}}`: how far it is
- `{{count}}`: how many
- `{{name}}`: the name of their folder, or of the subject they pressed

### [The tools of Chat](chat/tools.md)

Tells Chat what each tool does and what to give it. Claude reads this as part of its instructions.

**When it runs.** Every message in Chat. A chat beside a lesson gets fewer of them.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [A goal changed in Settings](examples/chat/about-you.md), [Chat](examples/chat/chat.md).

### [Chat beside a lesson](chat/beside-a-lesson.md)

Adds rules for a chat that stands beside a lesson: short explanations, no quizzing.

**When it runs.** Every message in a chat that was begun on a lesson.

**Which model.** It is a part of other prompts, so the model is theirs.

**What fills the blanks.**

- `{{lesson}}`: the lesson, by its id and name
- `{{pages}}`: the piece “its pages”, or nothing
- `{{which}}`: “ITS FIRST PAGE” or “THE PAGE THEY ARE ON”
- `{{text}}`: the words of that page
- `{{more}}`: that it goes on, or nothing
- `{{numbers}}`: the piece “its numbers”, or nothing
- `{{rows}}`: the pages or the numbers, one under the other

### [A goal changed in Settings](chat/about-you.md)

Says what a goal that was changed by hand would change in the study plan.

**When it runs.** They change what they work towards in Settings, under About you, while a plan is there.

**Which model.** Sonnet 5.6, without thinking first. It has at most 2 minutes.

**What Claude really gets.** [A full example](examples/chat/about-you.md).

### [When Chat may draw](chat/diagrams.md)

Says when a small diagram may stand in a reply in Chat.

**When it runs.** Every message in Chat, unless they want no pictures.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [Chat](examples/chat/chat.md).

**What fills the blanks.**

- `{{diagram}}`: all of “How a diagram is written”

### [The tools for earlier chats](chat/earlier-chat-tools.md)

Tells Chat how to look into what was said and learned before.

**When it runs.** Every message in Chat, when Settings lets Meno use earlier chats.

**Which model.** It is a part of other prompts, so the model is theirs.

### [The tools for files](chat/file-tools.md)

Tells Chat how to look into the files about them and into the folder they chose, and what else to know about what was found.

**When it runs.** Every message in Chat. On a whiteboard only those that read.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [Chat](examples/chat/chat.md), [On a whiteboard](examples/whiteboard/whiteboard.md).

**What fills the blanks.**

- `{{count}}`: how many files
- `{{all}}`: how many files have the words
- `{{given}}`: how many of them are given
- `{{from}}`: where to read on

### [Naming a chat](chat/name-a-chat.md)

Gives a chat its name in the sidebar.

**When it runs.** Once, after the first messages of a chat.

**Which model.** Haiku 5.5, without thinking first. It has at most 10 seconds.

**What Claude really gets.** [A full example](examples/chat/name-a-chat.md).

### [What the tools of Chat answer](chat/what-tools-answer.md)

Tells Chat, once a tool is done, what happens next and what to say or not to say.

**When it runs.** After Chat used the tool in question.

**Which model.** It is a part of other prompts, so the model is theirs.

**What fills the blanks.**

- `{{goals}}`: the names of their goals
- `{{plan}}`: the study plan in words
- `{{outline}}`: the outline in words
- `{{lessons}}`: names of lessons
- `{{diagram}}`: all of “How a diagram is written”
- `{{done}}`: what was done, such as “Moved Attention to Machine learning”
- `{{changes}}`: what would change in the plan
- `{{lines}}`: the lines about them that were said just now
- `{{goal}}`: the name of the goal
- `{{why}}`: that it is written already, or on its way

### [What the tools of Chat answer when they cannot do it](chat/what-tools-refuse.md)

Tells Chat why a tool did nothing, and which tool or words would do it.

**When it runs.** Chat used a tool and it could not do what was asked.

**Which model.** It is a part of other prompts, so the model is theirs.

**What fills the blanks.**

- `{{name}}`: the name that Chat gave
- `{{subjects}}`: the subjects of that name, each with its id
- `{{goal}}`: the name of the goal
- `{{goals}}`: the names of their goals
- `{{words}}`: the words that were looked for
- `{{folder}}`: the folder it is in
- `{{pages}}`: what is in the trash
- `{{what}}`: what is missing, such as “which subject”
- `{{next}}`: from “What the tools of Chat answer”: to try once more, or to say that it could not be made

## The teacher

### [The teacher](teacher/teacher.md)

Talks with them while a question is being worked on, or answers a line outside of Chat. Each message hands it exactly one of the moves below.

**When it runs.** On a page, the Map or a whiteboard, and while they are being asked questions. Not in Chat, which has its own.

**Which model.** Sonnet 5.6, without thinking first. It has at most 20 seconds.

**What Claude really gets.** [A full example](examples/teacher/teacher.md).

### [What the teacher is given with a move](teacher/message.md)

Gives the teacher what was said so far, the question, what has to be held back and the move.

**When it runs.** Every message to the teacher. Only the pieces that apply are there.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [The teacher](examples/teacher/teacher.md), [Working out a question together](examples/teacher/work-it-out.md).

**What fills the blanks.**

- `{{points}}`: points, one under the other
- `{{said}}`: what was said before, theirs and Meno’s
- `{{question}}`: the question they are working on
- `{{words}}`: what they marked, or an explanation they did not follow
- `{{move}}`: one of the moves in “The teacher”
- `{{misconception}}`: what the marker made of their reply
- `{{hint}}`: the hint that was prepared with the question
- `{{opened}}`: what they asked at first
- `{{answer}}`: the prepared answer
- `{{text}}`: what is on the whiteboard or the page
- `{{wrote}}`: the reply that was turned down
- `{{why}}`: why it was turned down
- `{{name}}`: the name of the page
- `{{more}}`: that the page goes on, or nothing
- `{{tested}}`: what was tested on this page and how it went
- `{{facts}}`: their progress and plan, worked out by code
- `{{when}}`: when that was

### [Teach me](teacher/teach-me.md)

Explains a subject to them, from where they stand, and goes on with it.

**When it runs.** They ask to be taught something, in Chat or on a page, or go on with that.

**Which model.** Sonnet 5.6, without thinking first. It has at most a minute.

**What fills the blanks.**

- `{{before}}`: what was said so far, theirs and Meno’s
- `{{page}}`: what is on the page or the lesson in front of them
- `{{topic}}`: the subject, as a short name
- `{{words}}`: what they typed

**What Claude really gets.** [A full example](examples/teacher/teach-me.md).

### [Teach me, by asking](teacher/teach-me-by-asking.md)

Prepares three to five questions that lead them to a subject’s central idea, with hints and answers.

**When it runs.** They say that they want to be taught by being asked questions.

**Which model.** Sonnet 5.6, which may think first. It has at most a minute.

**What fills the blanks.**

- `{{before}}`: what was said so far
- `{{page}}`: what is on the page in front of them
- `{{steps}}`: the questions they have had on it
- `{{topic}}`: the subject, as a short name

**What Claude really gets.** [A full example](examples/teacher/teach-me-by-asking.md).

### [Working out a question together](teacher/work-it-out.md)

Prepares two to four questions that lead them to the answer to their own question, with hints and answers.

**When it runs.** They ask something on a page that they could reason out, and did not ask to be told.

**Which model.** Sonnet 5.6, which may think first. It has at most a minute.

**What Claude really gets.** [A full example](examples/teacher/work-it-out.md).

### [Working out what a line wants](teacher/what-a-line-wants.md)

Sorts one line they typed: a question, a note, something to do, wanting to be taught, and so on.

**When it runs.** Every line typed in the box outside of Chat.

**Which model.** Sonnet 5.6, without thinking first. It has at most 8 seconds.

**What fills the blanks.**

- `{{title}}`: the name of the page they are on
- `{{ideas}}`: the ideas of the notebook, with their ids
- `{{open}}`: the piece “open question”, or nothing
- `{{before}}`: the piece “just before”, or nothing
- `{{entry}}`: what they typed
- `{{question}}`: the question that is open
- `{{words}}`: what was said before

**What Claude really gets.** [A full example](examples/teacher/what-a-line-wants.md).

### [Marking an answer](teacher/mark-an-answer.md)

Says which points of a right answer their reply meets, and what kind of reply it is. Code decides from that whether it counts as right.

**When it runs.** Every reply to an open question, and every written answer on a quiz. A second one reads it again when the first is in doubt.

**Which model.** Sonnet 5.6, which may think first. It has at most 8 seconds.

**What fills the blanks.**

- `{{question}}`: the question
- `{{essential}}`: what a right answer has to say
- `{{extra}}`: true things worth having
- `{{wrong}}`: usual wrong answers
- `{{before}}`: what Meno said just before
- `{{reply}}`: what they typed

**What Claude really gets.** [A full example](examples/teacher/mark-an-answer.md).

### [Checking that a hint gives nothing away](teacher/check-a-held-reply.md)

Reads a hint before they see it, and says whether it gives the answer away.

**When it runs.** Every reply in which the teacher holds something back.

**Which model.** Sonnet 5.6, without thinking first. It has at most 4 seconds.

**What fills the blanks.**

- `{{question}}`: the question they are working on
- `{{withheld}}`: what is held back
- `{{said}}`: what they typed
- `{{reply}}`: the hint

**What Claude really gets.** [A full example](examples/teacher/check-a-held-reply.md).

### [Checking that an explanation does not run ahead](teacher/check-an-explanation.md)

Says whether an explanation already states the answer to a question that is still to come.

**When it runs.** While an explanation is being written, when more questions follow it.

**Which model.** Haiku 5.5, without thinking first. It has at most 4 seconds.

**What fills the blanks.**

- `{{withheld}}`: the answers to questions still to come
- `{{text}}`: the explanation so far

**What Claude really gets.** [A full example](examples/teacher/check-an-explanation.md).

### [Checking prepared hints](teacher/check-hints.md)

Says which prepared questions or hints give the answer away. Those are not used.

**When it runs.** Right after questions were prepared, before a hint can be shown.

**Which model.** Sonnet 5.6, which may think first. It has at most 20 seconds.

**What fills the blanks.**

- `{{points}}`: what a right answer says
- `{{lines}}`: the question, the smaller question and the hints, numbered

**What Claude really gets.** [A full example](examples/teacher/check-hints.md).

### [When the teacher may draw](teacher/diagrams.md)

Says when a small diagram may stand in an explanation.

**When it runs.** With a move that explains, and in Teach me. Never while something is held back, and not for somebody who wants no pictures.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [Teach me](examples/teacher/teach-me.md).

**What fills the blanks.**

- `{{diagram}}`: all of “How a diagram is written”

### [Is there a lesson on it?](teacher/is-there-a-lesson.md)

Says whether one of their lessons teaches the topic they want to be taught.

**When it runs.** They ask to be taught something and have lessons.

**Which model.** Sonnet 5.6, without thinking first. It has at most 5 seconds.

**What fills the blanks.**

- `{{lessons}}`: their lessons, numbered, with what each teaches
- `{{topic}}`: what they want to be taught

**What Claude really gets.** [A full example](examples/teacher/is-there-a-lesson.md).

### [Is it an idea they have already?](teacher/same-idea.md)

Says whether a new idea is the same as one that is in the notebook.

**When it runs.** After questions were prepared on something new.

**Which model.** Haiku 5.5, which may think first. It has at most 6 seconds.

**What fills the blanks.**

- `{{statement}}`: the new idea, in one sentence
- `{{ideas}}`: the ideas there are, with their ids

**What Claude really gets.** [A full example](examples/teacher/same-idea.md).

## Lessons

### [Making an outline](lessons/outline.md)

Works out what lessons will cover, point by point. Every lesson is written from that.

**When it runs.** They ask for a lesson, exercises or a course.

**Which model.** Opus 5.6, which may think first with high effort. It has at most 20 minutes.

**What fills the blanks.**

- `{{rules}}`: all of “How an outline is made”
- `{{covers}}`: the piece “what covers holds”
- `{{who}}`: what is known about them that matters for it
- `{{lessons}}`: the lessons they have, with their ids
- `{{chat}}`: what was said in the chat
- `{{what}}`: what they want made
- `{{count}}`: the piece “how many”, or nothing
- `{{number}}`: how many they asked for

**What Claude really gets.** [A full example](examples/lessons/outline.md).

### [How an outline is made](lessons/outline-rules.md)

The rules for a good outline.

**When it runs.** Stands in “Making an outline” and in “Changing an outline”.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [Making an outline](examples/lessons/outline.md), [Changing an outline](examples/lessons/outline-change.md).

### [Changing an outline](lessons/outline-change.md)

Changes what they want different in an outline, and leaves the rest word for word.

**When it runs.** They ask for a change of an outline, in its chat.

**Which model.** Sonnet 5.6, which may think first. It has at most 8 minutes.

**What fills the blanks.**

- `{{rules}}`: all of “How an outline is made”
- `{{outline}}`: the outline as it is
- `{{what}}`: what they want different

**What Claude really gets.** [A full example](examples/lessons/outline-change.md).

### [Lesson, step 1: writing it](lessons/write.md)

Writes the whole chapter from its outline, after looking things up on the web.

**When it runs.** They press Write on an outline, for each lesson in turn.

**Which model.** Opus 5.6, thinking with medium effort, for at most an hour.

**What fills the blanks.**

- `{{choose}}`: the piece “choose the sections”, or nothing
- `{{depth}}`: the piece “how deep it goes”
- `{{form}}`: the piece “its form”

**What Claude really gets.** [A full example](examples/lessons/write.md).

### [Lesson: looking things up](lessons/look-up.md)

Tells the writer what to look up on the web before it writes, and what a search may hold.

**When it runs.** Stands after the instructions of writing, unless pages were read for it already.

**Which model.** Whoever writes the lesson. With the API key, Haiku 5.5 does the searching for it.

**What fills the blanks.**

- `{{searches}}`: how many searches at most
- `{{pages}}`: how many pages at most
- `{{sites}}`: the piece “sites”, or nothing
- `{{names}}`: sites that are often good

### [How a chapter is written](lessons/style.md)

Says how the text, the formulas, the code and the plots of a lesson are written.

**When it runs.** Stands before the instructions of writing, of the final version and of a change.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [Changing a lesson that is there](examples/lessons/change.md), [Lesson, step 3: the final version](examples/lessons/final.md), [Lesson, step 1: writing it](examples/lessons/write.md).

**What fills the blanks.**

- `{{diagram}}`: all of “How a diagram is written”

### [What every lesson call is given](lessons/message.md)

Tells what the lesson is on, what they know, what the other lessons cover, and its outline.

**When it runs.** With writing, the review, the final version and a change. Only the pieces that apply are there.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [Changing a lesson that is there](examples/lessons/change.md), [Lesson, step 3: the final version](examples/lessons/final.md), [Changing an outline](examples/lessons/outline-change.md), [Lesson, step 2: the review](examples/lessons/review.md), [Lesson, step 1: writing it](examples/lessons/write.md).

**What fills the blanks.**

- `{{title}}`: the name of the set of lessons
- `{{count}}`: how many lessons there are
- `{{kind}}`: what one of them is called, such as exercise
- `{{parts}}`: the common parts, or nothing
- `{{names}}`: the names of the common parts
- `{{rows}}`: the lessons or concepts, one under the other
- `{{letters}}`: letters that all lessons share, each with its meaning
- `{{lessons}}`: what the written ones cover
- `{{topic}}`: what this lesson is on
- `{{about}}`: the piece “what goes in it”, or nothing
- `{{knows}}`: what they know, one under the other
- `{{said}}`: the piece “apart from what they say”, or nothing
- `{{covered}}`: the piece “covered before”, or nothing
- `{{who}}`: the piece “who it is for”, or nothing
- `{{notes}}`: the piece “their own notes”, or nothing
- `{{text}}`: the words themselves
- `{{plan}}`: its goal, depth and example, or nothing
- `{{sections}}`: its sections with their points
- `{{pages}}`: the pages that were read
- `{{id}}`: the id of the page
- `{{left}}`: what is still to be written
- `{{number}}`: the number of the next section
- `{{given}}`: what was given before it broke off
- `{{ideas}}`: ideas they have, with their ids
- `{{hard}}`: how hard it is to be
- `{{part}}`: a part that all of them have

### [Lesson, step 2: the review](lessons/review.md)

Reads the whole draft against its outline and the pages, and lists all that has to change. It is never the model that wrote it.

**When it runs.** Once the draft is there and its code was run.

**Which model.** Sonnet 5.6, thinking with high effort, for at most 30 minutes.

**What fills the blanks.**

- `{{pages}}`: the pages that were read
- `{{failures}}`: code or figures that did not work
- `{{draft}}`: the whole draft, with what its code printed
- `{{text}}`: what is new, or what was open

**What Claude really gets.** [A full example](examples/lessons/review.md).

### [Lesson, step 3: the final version](lessons/final.md)

Puts right what the review found, by giving only what changes. Code puts it in place.

**When it runs.** After the review.

**Which model.** Opus 5.6, thinking with medium effort, for at most an hour.

**What fills the blanks.**

- `{{forms}}`: the piece “instructions” of “The form of a change”
- `{{found}}`: what the review and code found, with what the pages say on it
- `{{where}}`: one of the last two pieces
- `{{id}}`: the id of the page
- `{{text}}`: the words of the page

**What Claude really gets.** [A full example](examples/lessons/final.md).

### [The form of a change](lessons/form-of-a-change.md)

Says how changes to a chapter are written, so that code can put them in place.

**When it runs.** Stands in the final version and in a change of a lesson.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [Changing a lesson that is there](examples/lessons/change.md), [Lesson, step 3: the final version](examples/lessons/final.md).

**What fills the blanks.**

- `{{replace}}`: the piece “replace a block”, or nothing when no block may change
- `{{what_stays}}`: one of the two pieces on what stays
- `{{answers}}`: the piece “what was done with each finding”, or nothing
- `{{end}}`: the piece “what stands at the end”

### [Changing a lesson that is there](lessons/change.md)

Adds one thing to a finished lesson, or puts right what was found in it.

**When it runs.** They have something added to a lesson, or have it looked through again.

**Which model.** Opus 5.6, thinking with medium effort, for at most an hour.

**What fills the blanks.**

- `{{forms}}`: the piece “instructions” of “The form of a change”
- `{{what}}`: what they want
- `{{shows}}`: what the diagram is to show

**What Claude really gets.** [A full example](examples/lessons/change.md).

## Practice

### [Writing a quiz](practice/write-questions.md)

Writes the questions of a quiz, in pictures and in words.

**When it runs.** They ask to be tested, or open a topic in Practice.

**Which model.** Sonnet 5.6, without thinking first. It has at most 2 minutes.

**What fills the blanks.**

- `{{topic}}`: what the quiz is on
- `{{known}}`: ideas they have on it already
- `{{first}}`: numbers of the ideas to ask about first
- `{{count}}`: how many questions
- `{{parts}}`: the parts to ask about, numbered, with what was asked before
- `{{form}}`: how it was asked the last time
- `{{asked}}`: questions they have had on it

**What Claude really gets.** [A full example](examples/practice/write-questions.md).

### [Checking a quiz](practice/check-questions.md)

Answers each new question without knowing the answer. A question it cannot answer the same way is thrown out.

**When it runs.** Before a quiz is shown.

**Which model.** Sonnet 5.6, which may think first. It has at most a minute.

**What fills the blanks.**

- `{{questions}}`: the questions without their answers

**What Claude really gets.** [A full example](examples/practice/check-questions.md).

### [The quiz, for Chat](practice/quiz-in-words.md)

Tells Chat what is on a quiz and what they have put. What is right is only there once they had it checked.

**When it runs.** A quiz stands beside the chat, or Chat reads one that is closed.

**Which model.** It is a part of other prompts, so the model is theirs.

**What fills the blanks.**

- `{{answer}}`: the right answer
- `{{why}}`: why it is right

## Whiteboards

### [On a whiteboard](whiteboard/whiteboard.md)

Answers beside the whiteboard and draws on it.

**When it runs.** What they say on a whiteboard is about the board, or asks for a drawing.

**Which model.** Sonnet 5.6, without thinking first. It has at most 3 minutes.

**What fills the blanks.**

- `{{mode}}`: what this turn may do: answer, draw, trace or edit
- `{{notes}}`: the page around the drawing
- `{{before}}`: what was said before
- `{{files}}`: names of files that were read
- `{{text}}`: the page of the lesson

**What Claude really gets.** [A full example](examples/whiteboard/whiteboard.md).

### [With a persona on a whiteboard](whiteboard/persona.md)

Lets the file they picked for a whiteboard, such as a strict teacher, decide who answers there.

**When it runs.** A persona is picked for the whiteboard. The piece “who answers” is put under the instructions of “On a whiteboard”, and “sorting” takes the place of those of “Working out what a line on a whiteboard wants”.

**Which model.** It is a part of other prompts, so the model is theirs.

**What fills the blanks.**

- `{{persona}}`: the words of the file they picked
- `{{minutes}}`: how many minutes have gone by since the first line
- `{{at}}`: when it was said, in minutes since the first line
- `{{who}}`: the piece “them” or “you”
- `{{words}}`: what was said

### [The board, in words](whiteboard/the-board-in-words.md)

Tells what is on the board and where. Code fills it in.

**When it runs.** With every message on a whiteboard, and when holes are looked for.

**Which model.** It is a part of other prompts, so the model is theirs.

**Seen in the examples of.** [Poking holes in a drawing](examples/whiteboard/holes.md).

**What fills the blanks.**

- `{{view}}`: the part of the board they see
- `{{sure}}`: the piece “only the cursor”, or nothing
- `{{pointed}}`: what they marked or selected
- `{{pointer}}`: where the cursor is
- `{{ring}}`: the area they marked
- `{{marks}}`: the numbers and circles Meno put there
- `{{recent}}`: what they made last
- `{{omitted}}`: the piece “more left out”, or nothing
- `{{count}}`: how many things are left out
- `{{free}}`: empty places
- `{{world}}`: which part the picture shows
- `{{width}}`: its width
- `{{height}}`: its height

### [Poking holes in a drawing](whiteboard/holes.md)

Finds weak spots in what they drew, one by one, and answers what they say to each.

**When it runs.** They ask for that on a whiteboard.

**Which model.** Sonnet 5.6, which may think first. It has at most 30 seconds.

**What fills the blanks.**

- `{{notes}}`: the page around the drawing
- `{{hole}}`: the weak spot they talk about
- `{{talk}}`: what was said about it
- `{{reply}}`: what they typed

**What Claude really gets.** [A full example](examples/whiteboard/holes.md).

### [Working out what a line on a whiteboard wants](whiteboard/what-a-line-wants.md)

Sorts one line they typed at a whiteboard: answer, draw, change, notes, and so on.

**When it runs.** Every line typed on a whiteboard.

**Which model.** Sonnet 5.6, without thinking first. It has at most 8 seconds.

**What fills the blanks.**

- `{{board}}`: what is on the board, in words
- `{{ideas}}`: the ideas of the notebook, with their ids
- `{{open}}`: the piece “open question”, or nothing
- `{{before}}`: the piece “just before”, or nothing
- `{{question}}`: the question that is open
- `{{words}}`: what was said before
- `{{entry}}`: what they typed

**What Claude really gets.** [A full example](examples/whiteboard/what-a-line-wants.md).

## Answers in Preview

### [Answers in Preview](pdf/highlight.md)

Explains what they highlighted in a PDF, in a small window beside it.

**When it runs.** They highlight something in Preview and ask Meno.

**Which model.** Sonnet 5.6, without thinking first. It has at most a minute.

**What fills the blanks.**

- `{{where}}`: the name of the PDF and the page
- `{{before}}`: what was said about this PDF so far
- `{{pages}}`: the words of the pages around it
- `{{quote}}`: what they highlighted

**What Claude really gets.** [A full example](examples/pdf/highlight.md).

### [Notes on a PDF](pdf/after-a-chat.md)

Does the same as “What came out of a chat”, and keeps notes on the PDF as well.

**When it runs.** Once a chat about a PDF has been quiet for a while, when reading notes are on.

**Which model.** Sonnet 5.6, without thinking first. It has at most 2 minutes.

**What fills the blanks.**

- `{{after_a_chat}}`: all of the instructions of “What came out of a chat”
- `{{name}}`: the name of the PDF
- `{{notes}}`: the notes there are on it
- `{{stuck}}`: what they were stuck on, numbered
- `{{pages}}`: the pages they pointed at something on

**What Claude really gets.** [A full example](examples/pdf/after-a-chat.md).

### [A chat about a PDF](pdf/chat-about-a-pdf.md)

Gives Chat the PDF, the highlight and the pages around it, and says what to do when a page or a word cannot be found.

**When it runs.** They ask on in the chat of a highlight.

**Which model.** It is a part of other prompts, so the model is theirs.

**What fills the blanks.**

- `{{where}}`: the name of the PDF and the page
- `{{quote}}`: what they highlighted last
- `{{all}}`: the piece “which is all of it”, or nothing
- `{{pages}}`: the words of the pages around it
- `{{page}}`: the first page there was no room for

### [Using the notes on a PDF](pdf/notes-on-it.md)

Gives the notes on a PDF, and asks to say which of them were of use.

**When it runs.** They highlight or ask something in a PDF that has notes.

**Which model.** It is a part of other prompts, so the model is theirs.

**What fills the blanks.**

- `{{lines}}`: the notes, numbered

## Notes and what is kept about you

### [What to ask another AI](notes/ask-another-ai.md)

Is shown to them to copy into ChatGPT or another AI. Meno’s own Claude never gets it.

**When it runs.** They want to bring over what another AI knows about them.

**Which model.** None of Meno’s. You copy it into the other AI.

### [Forgetting: what goes along with it](notes/forget-what-goes-with-it.md)

Finds kept lines and messages that tell of the same matter in another way.

**When it runs.** They have something about them forgotten.

**Which model.** Sonnet 5.6, without thinking first. It has at most a minute.

**What fills the blanks.**

- `{{thing}}`: what is to be forgotten
- `{{lines}}`: what is kept from chats, numbered
- `{{messages}}`: messages from old chats, numbered

**What Claude really gets.** [A full example](examples/notes/forget-what-goes-with-it.md).

### [Forgetting: where it was said](notes/forget-where-it-was-said.md)

Finds the words in old chats that tell a fact they want forgotten.

**When it runs.** They have something about them forgotten.

**Which model.** Haiku 5.5, without thinking first. It has at most 20 seconds.

**What fills the blanks.**

- `{{fact}}`: what is to be forgotten
- `{{messages}}`: messages from old chats, numbered

**What Claude really gets.** [A full example](examples/notes/forget-where-it-was-said.md).

### [Reading what another AI knows about them](notes/from-another-ai.md)

Pulls out of a pasted text what a teacher could use, and marks what was a guess.

**When it runs.** They paste a long text about themselves.

**Which model.** Sonnet 5.6, which may think first. It has at most a minute.

**What fills the blanks.**

- `{{lines}}`: the lines on the list, numbered
- `{{forgotten}}`: the piece “forgotten”, or nothing
- `{{rows}}`: lines they had forgotten
- `{{paste}}`: what they pasted

**What Claude really gets.** [A full example](examples/notes/from-another-ai.md).

### [Grouping pages into folders](notes/group-into-folders.md)

Puts their pages into folders the way they ask.

**When it runs.** They ask outside of Chat to have the sidebar grouped.

**Which model.** Sonnet 5.6, which may think first. It has at most a minute.

**What fills the blanks.**

- `{{pages}}`: their pages, numbered, with their first words
- `{{title}}`: the name of a page that is given in full
- `{{text}}`: that page
- `{{folders}}`: the folders there are
- `{{ask}}`: what they typed

**What Claude really gets.** [A full example](examples/notes/group-into-folders.md).

### [Reading a line about them](notes/line-about-them.md)

Says what kind of line it is, whether they want pictures, and which older line it takes the place of.

**When it runs.** A line is added or changed by hand under About you.

**Which model.** Sonnet 5.6, without thinking first. It has at most 10 seconds.

**What fills the blanks.**

- `{{lines}}`: the lines on the list, numbered
- `{{text}}`: the new line

**What Claude really gets.** [A full example](examples/notes/line-about-them.md).

### [Merging pages](notes/merge-pages.md)

Puts the pieces of several pages in a sensible order. It writes no words of its own.

**When it runs.** They have pages merged.

**Which model.** Sonnet 5.6, which may think first. It has at most 2 minutes.

**What fills the blanks.**

- `{{title}}`: the name of one of the pages
- `{{pieces}}`: its pieces, numbered
- `{{ask}}`: what they typed

**What Claude really gets.** [A full example](examples/notes/merge-pages.md).

### [Naming and placing a new note](notes/new-note.md)

Gives a new note a name and says which folder it belongs in.

**When it runs.** A new note is left, and has no name or no place yet.

**Which model.** Haiku 5.5, without thinking first. It has at most 10 seconds.

**What fills the blanks.**

- `{{subjects}}`: their folders, numbered, with the names of what is in them
- `{{fixes}}`: notes they moved themselves before
- `{{title}}`: the name they gave it
- `{{note}}`: the note

**What Claude really gets.** [A full example](examples/notes/new-note.md).

### [Notes out of a whiteboard](notes/notes-from-a-whiteboard.md)

Turns a whiteboard into a page of notes.

**When it runs.** They ask for notes of a whiteboard.

**Which model.** Sonnet 5.6, without thinking first. It has at most a minute.

**What fills the blanks.**

- `{{title}}`: the name of the whiteboard
- `{{board}}`: what is on it, in words
- `{{talk}}`: what was said beside it

**What Claude really gets.** [A full example](examples/notes/notes-from-a-whiteboard.md).

### [Other words to look for](notes/other-words-to-look-for.md)

Gives words their notes may use for what they ask about.

**When it runs.** They ask outside of Chat what they wrote about something, and their own words find little.

**Which model.** Haiku 5.5, without thinking first. It has at most 5 seconds.

**What Claude really gets.** [A full example](examples/notes/other-words-to-look-for.md).

### [Something to be done with pages](notes/tidy-by-a-line.md)

Works out what a line wants done with their pages: merge, move, rename, group, throw away.

**When it runs.** They ask for that in the box outside of Chat.

**Which model.** Sonnet 5.6, without thinking first. It has at most 12 seconds.

**What fills the blanks.**

- `{{pages}}`: their pages, numbered, with their first words
- `{{folders}}`: their folders
- `{{lines}}`: lines about them, numbered
- `{{on}}`: the number of the page they are on
- `{{text}}`: what they typed

**What Claude really gets.** [A full example](examples/notes/tidy-by-a-line.md).

### [Keeping what they say about themselves](notes/what-they-said-about-themselves.md)

Pulls lasting facts about them out of a message, for About you.

**When it runs.** Beside a reply, when a message tells something about them.

**Which model.** Sonnet 5.6, without thinking first. It has at most 20 seconds.

**What fills the blanks.**

- `{{lines}}`: the lines on the list, numbered
- `{{text}}`: what they said

**What Claude really gets.** [A full example](examples/notes/what-they-said-about-themselves.md).

### [What they wrote about something](notes/what-they-wrote.md)

Picks the passages of their notes that answer their question, word for word.

**When it runs.** They ask outside of Chat what they wrote about something.

**Which model.** Haiku 5.5, without thinking first. It has at most 10 seconds.

**What fills the blanks.**

- `{{passages}}`: passages from their notes, numbered
- `{{question}}`: what they asked

**What Claude really gets.** [A full example](examples/notes/what-they-wrote.md).

### [Where a new lesson goes](notes/where-a-lesson-goes.md)

Says which folder a new lesson belongs in, or names a new one.

**When it runs.** Lessons are to be written and they named no folder.

**Which model.** Sonnet 5.6, without thinking first. It has at most 15 seconds.

**What fills the blanks.**

- `{{subjects}}`: their folders, numbered, with the names of what is in them
- `{{topic}}`: what the lesson is on

**What Claude really gets.** [A full example](examples/notes/where-a-lesson-goes.md).

## Files about you

### [Reading a file about them](files/read-a-file.md)

Finds up to six lines about them in a file they added.

**When it runs.** A file is added under About you, or a new version of it.

**Which model.** Sonnet 5.6, without thinking first. It has at most 1.5 minutes.

**What fills the blanks.**

- `{{most}}`: how many lines at most
- `{{mine}}`: lines that an earlier version of this file gave
- `{{others}}`: the other lines on the list
- `{{removed}}`: the piece “removed”, or nothing
- `{{rows}}`: lines they took off the list
- `{{file}}`: the words of the file

**What Claude really gets.** [A full example](examples/files/read-a-file.md).

### [Reading a scanned page](files/read-a-scan.md)

Writes out the words on a picture of a page.

**When it runs.** They have a scanned file read, under About you.

**Which model.** Sonnet 5.6, without thinking first. It has at most 1.5 minutes.

**What fills the blanks.**

- `{{page}}`: the number of the page

**What Claude really gets.** [A full example](examples/files/read-a-scan.md).

## Getting to know you

### [Getting to know them](getting-to-know/first-questions.md)

Asks one question at a time and keeps a short list of who they are, what they work towards and where they stand.

**When it runs.** The first time in Meno, or when they start it again under About you.

**Which model.** Sonnet 5.6, without thinking first. It has at most 45 seconds.

**What fills the blanks.**

- `{{today}}`: the day
- `{{rows}}`: the list so far, numbered
- `{{known}}`: lines they once said about themselves
- `{{open}}`: what is still unknown
- `{{said}}`: the conversation so far
- `{{lines}}`: lines they took off, numbered
- `{{words}}`: what they say or pasted

**What Claude really gets.** [A full example](examples/getting-to-know/first-questions.md).

## What is kept from chats

### [What came out of a chat](chat-memory/after-a-chat.md)

Writes a few lines on what came out of a chat, under topics, so that a later chat can go on from there.

**When it runs.** Once a chat has been quiet for a while.

**Which model.** Sonnet 5.6, without thinking first. It has at most 1.5 minutes.

**What fills the blanks.**

- `{{topics}}`: the topics there are, numbered
- `{{lines}}`: lines that are kept already, numbered
- `{{forgotten}}`: things they had forgotten
- `{{name}}`: the name of the chat
- `{{date}}`: its day
- `{{messages}}`: its messages, numbered

**What Claude really gets.** [A full example](examples/chat-memory/after-a-chat.md).

### [Putting topics under subjects](chat-memory/gather-topics.md)

Says which subject each topic from their chats is a part of, for the dots in Settings.

**When it runs.** There are new topics that have no subject.

**Which model.** Sonnet 5.6, without thinking first. It has at most a minute.

**What fills the blanks.**

- `{{subjects}}`: the subjects there are
- `{{topics}}`: the topics without one, numbered

**What Claude really gets.** [A full example](examples/chat-memory/gather-topics.md).

## The study plan

### [Changing the plan by a line](plan/change-by-a-line.md)

Turns one line about their study plan into changes: a topic first, off, known, a date.

**When it runs.** They say something about their plan on the Map, or Chat changes the lessons on the Map. Also to read a date they typed.

**Which model.** Sonnet 5.6, without thinking first. It has at most 15 seconds.

**What fills the blanks.**

- `{{today}}`: the day
- `{{goals}}`: their goals, numbered, with their topics
- `{{goal}}`: the goal and its date
- `{{topics}}`: the topics, numbered
- `{{line}}`: what they typed

**What Claude really gets.** [A full example](examples/plan/change-by-a-line.md).

# For the agents who work on this

`npm run prompts` writes this page and `server/promptShape.ts`, which tells the code the pieces and blanks of each file. Run it after changing a head, a piece name, a blank or a setting. The words at the beginning and here come from `scripts/guide-intro.md`, and the rest from the heads of the files and from `server/settings.ts`.

`npm run prompts -- examples` makes the examples again. It runs the tests with pretend models, writes down every call, and takes one call for each prompt, from the made-up person in `tests/unit/examples.test.ts` where there is one. A test says when an example is older than its prompts.

`MENO_RECORD=<folder> npm test` only writes the calls down. Two such folders, from before and after a change, show what Claude is given differently.
