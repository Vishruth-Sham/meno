# The tools of Chat
Does: Tells Chat what each tool does and what to give it. Claude reads this as part of its instructions.
When: Every message in Chat. A chat beside a lesson gets fewer of them.
Job: part

---- shared: of ----
The name of the goal it is about. Only when they mean another one than the one they look at, or have several and look at all of them

---- shared: page ----
The id of a page, or its exact title

---- shared: subject ----
The id of a subject, or its exact name

---- search_notebook ----
Find words in their pages, drawings, lessons and earlier chats. Says who wrote each passage.

---- list_pages ----
Every subject and page in the sidebar, with ids.

---- read_page ----
The text of a page, a lesson or a whiteboard, with drawings in words.

---- read_page: from ----
Where to go on in a long page

---- recent ----
What they wrote lately, on pages and in the box, the newest first.

---- progress ----
Their progress, their plan and what is due for a recheck. The only place for dates, counts and results.

---- about_them ----
What they have said about themselves, what they work towards and by when, where they say they stand, and their study plan.

---- keep_note ----
Make a note out of words they wrote in this chat, word for word. Only when they ask for one. It is a page of its own, which gets a name by itself.

---- keep_note: text ----
Their own words, exactly as they typed them

---- keep_note: title ----
Only when they name it

---- keep_note: subject ----
Only when they say which

---- keep_note: page ----
Only when they ask for it to be added to this page

---- write_page ----
Make a page, such as notes of what was talked about here. It opens beside this chat by itself. Leave the text out for an empty page they will write on. Text you write is marked as written by Meno. Never for lessons, or for problems or cases they want to work through: those are lessons.

---- write_page: title ----
Two to five words, or exactly the name they gave

---- write_page: text ----
Markdown

---- save_answer ----
Keep your last answer in this chat as a page, word for word. For when they say to save or keep what you said.

---- save_answer: title ----
Two to five words

---- save_answer: subject ----
The subject it plainly belongs to, by id or exact name

---- change_page ----
Change the words of a page that was made in this chat or is open beside it: add to it, or put other words in the place of some. Read it with read_page first, unless all of it is given here. Only what they ask to have changed.

---- change_page: changes.find ----
The words as they stand on the page now, copied exactly, with their markdown. Whole lines are best. Left out, the new words are added at the end

---- change_page: changes.put ----
Markdown. What stands there from now on. Empty takes the words away

---- place_page ----
Put a page or a whiteboard where it belongs in their folders, when they ask you to find the place. Look at list_pages first and choose the one folder that fits best, by what it is about. Only when none fits, a new one. They are asked first. When they say themselves where it goes, it is move_pages.

---- place_page: subject ----
The folder it goes in. With new_folder: the folder the new one is made in, only when it plainly belongs in one

---- place_page: new_folder ----
One to three words, only when no folder there is fits

---- make_subject ----
Make a subject in the sidebar, and put pages in it if they want that.

---- make_subject: inside ----
The subject to make it in. Only when they want it in one

---- rename ----
Give a page or a subject another name.

---- rename: what ----
The id, or the exact name

---- move_pages ----
Move pages or lessons into a subject, under another page, or out of every subject.

---- move_pages: under ----
A page to put them under

---- trash ----
Put pages, and subjects with all that is in them, in the trash. Give everything that is to go in one call. They are asked first, once for all of it, and see it as a list.

---- trash: subjects ----
Subjects that go whole. Their pages need not be given

---- trash: stays ----
Only when they left it to you what goes: one short sentence, to them, that names only what you left alone and why, such as “I left your lessons and the drawings with something on them.” Nothing in it may be among what goes

---- trash: agreed ----
True only when you asked them about these in this chat, and what they say now is a yes to it, also a yes that leaves some out or that comes after a question of theirs. Then it is done at once

---- ask_them ----
Ask them one short question with two to four answers that they can press. They can also type something else. Only when what they want can be taken in two or more ways, neither is clearly likelier, and a wrong guess would matter.

---- ask_them: question ----
One short sentence that ends in a question mark

---- ask_them: options ----
One to five plain words each, as they would say it themselves. Each stands for one way to take it that you can really do

---- restore ----
Bring a page or a subject back out of the trash.

---- merge_pages ----
Make one page out of several of their pages, with every word kept. They are asked first.

---- merge_pages: title ----
Only when they name it

---- move_note ----
A note of theirs is in the wrong place. Moves the whole note to a subject, and notes like it go there from now on.

---- move_note: words ----
The words that say which note, or nothing for the newest one

---- move_note: to ----
A page or a subject, by id or exact name

---- set_about ----
Set or remove one thing you go by: what they work towards, by when, or a subject and where they say they stand on it.

---- set_about: words ----
goal, by: a few words, as they said it, such as “Exams from 20 March”. A length such as “four weeks” is given as its day: “By 21 January”. subject: the words they used for where they stand, copied exactly

---- set_about: date ----
by: YYYY-MM-DD, worked out from NOW

---- set_about: name ----
subject: its name

---- set_about: level ----
subject: new (never did it), some, rusty (knew it once) or solid. Only from what they said

---- shared: reason ----
Why it is there and at that place, for what they work towards

---- shared: before ----
The subject it goes right before. Left out, it goes at the end

---- shared: learn ----
Four to eight real ideas, each as exact as a question they could be asked

---- shared: able ----
What they can do after it that somebody else could check, beginning with a verb

---- shared: on ----
Subjects of the plan it builds on, by name

---- shared: end ----
What they can do once all of it is done, in one or two plain sentences

---- make_plan ----
Make a new goal with its study plan: what it is for, where it ends, and subjects in the order they are learned, each with all of its detail. Only when they ask for a new goal or for a study plan. Wanting to learn something or to go deep into it is neither. They see it as a card with Start and Not now. It is a goal only once they press Start, and their other goals stay as they are.

---- make_plan: towards ----
What they want to work towards, in a few of their words. It is the name of the goal. If it is what they work towards already, then exactly as that is written

---- make_plan: by ----
Only when they gave a date: how they said it, and the day as YYYY-MM-DD. A goal needs none

---- make_plan: for ----
Only when the plan is for a goal they have already that has no plan yet: its name

---- detail_plan ----
Fill in the detail of a plan that is there: for each subject what they learn, what they can do after it, why it is there and what it builds on. It adds to what is there and changes nothing they have. For when they want more detail, or a subject has none.

---- detail_plan: subjects.subject ----
Its name in the plan

---- edit_plan ----
Change the study plan that is there. One edit for each thing they said. Each can be taken back by itself. Other goals stay as they are.

---- edit_plan: edits.do ----
add: a new subject with all of its detail. The ones with idea are about the things to learn in one subject

---- edit_plan: edits.subject ----
Its name in the plan, or the new one for add. Every edit but end has it

---- edit_plan: edits.learn ----
add, add_ideas: the ideas

---- edit_plan: edits.idea ----
remove_idea, change_idea: the idea as it is in the plan. add_ideas: the one they go right before

---- edit_plan: edits.to ----
rename: the new name. change_idea: the new words

---- suggest_change ----
What a goal they have is for has changed, and there is a plan for it. Shows what that would change in it. Nothing is changed until they press Apply. Not for a new goal beside it: that is make_plan.

---- suggest_change: goal ----
What they work towards now, in a few words

---- suggest_change: by ----
Only when the date changes too

---- suggest_change: move_up.before ----
The subject it goes right before. Left out, it goes first

---- show_plan ----
Show the study plan of a goal under your reply. Also brings back a new plan they did not want for now.

---- change_goal ----
Do something with a goal they have. show: the Map shows only that one, and what they say next is about it. show_all: the Map shows everything again. put_away: they are done with it or want it out of the way, and it stays exactly as it is. bring_back: one that was put away, and what has gone rusty in it is asked first. rename. delete: its plan goes, and notes, lessons and what they have shown stay. Only when they ask for that.

---- change_goal: goal ----
Its name. Left out: the one they look at, or the only one

---- change_goal: name ----
rename: the new name

---- change_plan ----
Change the lessons on their Map, which is not the study plan: put one first, add one, take one off for good or bring it back, or what they already know. It is about the goal they mean. Not for leaving something out for a while or putting it on a day, which cannot be done.

---- change_plan: line ----
What to change, as one sentence in their voice

---- remember ----
Keep something lasting they just said about themselves, about how they want things explained, or about a person around them. Not for a goal, a date or where they stand on a subject: that is set_about, and never both. It is kept beside your reply, so write the whole reply first and call this last.

---- remember: line ----
One short line in their own voice and words

---- forget ----
Forget lines about them. about_them gives the lines.

---- forget: lines ----
The lines, exactly as about_them gives them

---- teach ----
Teach them a subject here in the chat: it is explained for them, from where they stand. For when they want to be taught or to learn something now, in whatever words, and for going on with that. If their notebook has a lesson on it, that opens.

---- teach: topic ----
The subject, as a short plain name

---- teach: further ----
True when it is being taught here already and they go on with it or steer it, such as wanting the next part, a smaller or deeper piece, or saying that they know a part

---- teach: asking ----
True only when they say that they want to be taught by being asked questions

---- make_outline ----
Make the outline of what they want written to keep: a lesson, several of them, or a whole course. Also for problems, cases or exercises that they want to work through: each is a lesson. Only when they want that made, never for wanting to be taught here. It opens beside this chat, and nothing is written yet. All of what they ask for goes in one call.

---- make_outline: what ----
What they want, whole: on what, of which kind, how many, what has to be in it and what not, how hard, and what of this chat and of what you looked up about them matters for it. In their own words where you can. Nothing that they did not say or that you did not find

---- make_outline: count ----
How many, only when they said a number

---- make_outline: subject ----
Only when they say which

---- change_outline ----
Change the outline of this chat: put something in all of them or in one, go deeper on something, take something out, swap one for another, another order or how hard they are. Also when it is closed. Nothing is written by this.

---- change_outline: change ----
What they want different, whole, in their own words where you can, with what of this chat it refers to

---- change_outline: take_back ----
True, and nothing else, when they want the last change of the outline taken back

---- read_outline ----
The outline of this chat when it is closed, or that of a lesson they have: all of it, how much is written and what was left out. change_outline and write_outline are then on that one.

---- read_outline: lesson ----
A lesson of theirs, when they mean that one and not the outline of this chat

---- read_outline: show ----
True when they want to see it: then it opens beside this chat

---- write_outline ----
Have the lessons of the outline in this chat written. Only when they say outright that they are to be written now, such as “go ahead” or “write them”, and never because they changed something or like it. They have a button for it as well.

---- lesson_writing ----
Stop lessons that are being written or wait to be written, or have stopped ones go on. What is written so far stays on its page to read. Only when they want that.

---- lesson_writing: pages ----
Which lessons. Left out when they name none: then go_on is for those of the outline in this chat, or for all when it has none, and stop is for all

---- start_test ----
Make a quiz: a sheet of new questions on one topic, which opens beside this chat and stands under your reply. They answer it there and not in this chat. One on this topic that is not finished opens again. Only when they want to be tested, asked questions or practise. The topic need not have a lesson.

---- start_test: topic ----
What it is on. Left out when they name nothing and nothing was just talked about: then they pick one

---- quiz_answer ----
What is right for a question on the quiz of this chat that is not checked yet, and why. Only when they say outright that they want the answer to it, and not when they ask for help, a hint or what a word means. It then no longer counts as something they knew.

---- quiz_answer: question ----
Its number on the quiz

---- read_quiz ----
The quiz of this chat when it is closed: its questions, what they put, and once it is checked what is right and why.

---- quiz_result ----
Have a checked question on the quiz of this chat not count, or count again.

---- quiz_result: question ----
Its number on the quiz

---- quiz_result: why ----
What they say about it. count_it: it is to count after all

---- fix_result ----
Not for a question on a quiz, which is quiz_result. Have a test question or its result not count: wrong_question when they say that the question itself is wrong, fair when a miss was not fair or they misread it, lucky when they only guessed right.

---- draw ----
Draw something for them on a new whiteboard, which gets a short name and then opens, or give them an empty one to draw on. Only when they ask for that.

---- draw: what ----
What to draw. Left out for an empty whiteboard

---- draw: name ----
What the whiteboard is called: two to five words for what it is about, such as “Decision tree splits”. Never what is to be drawn where

---- draw: board ----
True only when they said that they want it on a whiteboard

---- on_board ----
Do something on a whiteboard that is there, first of all the one open beside this chat: draw on it, add to it, change, label, move, tidy or clear what is on it, number its steps, look for holes in it, or make notes out of it. What they ask about it in words is answered by you, from what is given of it.

---- on_board: what ----
What they want done on it, in their words, with what “that” and “it” stand for filled in from the conversation

---- on_board: board ----
Left out for the one open beside the chat

---- open_search ----
Open the Search screen with their words typed in. For when they ask to search for something, which is wanting the list of places to look through themselves. A question about their notes is answered instead, with search_notebook.

---- open_search: words ----
What to search for, in their words

---- open_page ----
Show them a page. Only when they ask to go to it or to see it.

---- undo ----
Take back the last thing you did in this chat.

---- undo: outside ----
True only when they plainly mean something that was done outside of this chat, such as what they just did by hand

---- lesson_sources ----
The pages on the web that the lesson beside this chat rests on. It also shows them on the lesson, each with what it is there for. Only when they ask for its sources.

---- extend_lesson ----
Have something they miss written into the lesson beside this chat itself. It takes some minutes. Only when they want the lesson itself to have more in it: something explained is said here, and notes are a page.

---- extend_lesson: what ----
What is to be added

---- look_in_pdf ----
Look further in the PDF that they highlighted something in, which this chat is about: find words in all of it, or read some pages. Only in a chat that began with a highlight.

---- look_in_pdf: query ----
A few words that stand in the part that is wanted

---- look_in_pdf: from ----
The first page to read, in place of finding words

---- look_in_pdf: to ----
The last page to read
