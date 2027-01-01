# What stands around a message in Chat
Does: Gives Chat what it needs beside the words they typed: the time, what was said before, and what is open beside the chat.
When: Every message in a chat. Only the pieces that apply are there.
Job: part
- now: the day and the time
- began: the piece “it began earlier”, or nothing
- said: the last messages, theirs and Meno’s
- words: what they typed or marked
- page: a page by its id and name
- pages: pages by their ids and names
- text: what is on it
- more: the piece “it goes on”, or nothing
- things: what they marked on the whiteboard
- title: its name
- state: how far it is
- count: how many
- name: the name of their folder, or of the subject they pressed

---- now ----
NOW: {{now}}

---- so far ----
SO FAR IN THIS CHAT:
{{began}}{{said}}

---- it began earlier ----
(it began earlier)

---- they say now ----
THEY SAY NOW:
{{words}}

---- they have marked ----
THEY HAVE MARKED THIS ON THE PAGE, and “this” means it:
{{words}}

---- they pressed learn ----
THEY PRESSED {{name}} in the running plan, to learn it now, here. Use teach on it, with further, and write nothing.

---- made in this chat ----
MADE IN THIS CHAT:
{{pages}}

---- open beside this chat ----
OPEN BESIDE THIS CHAT, where they see it while they type: {{page}}. “this”, “here” and “it” may well mean it.
{{text}}{{more}}

---- it goes on ----
(It goes on: read_page has the rest.)

---- marked on the board ----
They have marked these on it, so what they say is about them: {{things}}

---- quiz beside this chat ----
OPEN BESIDE THIS CHAT, where they see it while they type: a quiz {{title}}. Numbers they say, such as “3”, are its questions.
{{text}}

---- quiz that is closed ----
A QUIZ MADE IN THIS CHAT, which is closed now: {{title}} ({{state}}). When what they say is about it or one of its questions, look at it with read_quiz first.

---- outline beside this chat ----
OPEN BESIDE THIS CHAT, where they see it while they type: the outline of lessons they want written. What they want different in it is change_outline.
{{text}}

---- outline that is closed ----
AN OUTLINE MADE IN THIS CHAT, which is closed now: {{title}} ({{state}}). When what they say is about it, look at it with read_outline first.

---- files about them ----
FILES ABOUT THEM, which the file tools read as well: {{count}}. list_folder names them.

---- no files about them ----
FILES ABOUT THEM: none. They can add one in Settings, under About you.

---- their folder ----
THEIR FOLDER OF FILES, which the file tools read: {{name}}

---- no folder ----
THEIR FOLDER OF FILES: none is chosen. Only if they ask about files of theirs outside Meno, such as Obsidian notes, say in one sentence that they can choose the folder in Settings.

---- a file has changed since ----
, which HAS CHANGED SINCE, so what this reply says of it may be wrong now: read it again

---- kept beside the reply ----
What they say now tells something about them. That is being kept beside your reply, by itself, also when it changes something they said before: do not use remember or forget for it, and do not say that it is saved, noted or changed. Only what they work towards, a date, and where they stand on a subject are yours to set, with set_about. Reply as you would in any conversation, in a sentence or two unless it needs more, and go by what they say now. If it asks for something, or says what they want, take that up.
