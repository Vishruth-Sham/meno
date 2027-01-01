# What the tools of Chat answer when they cannot do it
Does: Tells Chat why a tool did nothing, and which tool or words would do it.
When: Chat used a tool and it could not do what was asked.
Job: part
- name: the name that Chat gave
- subjects: the subjects of that name, each with its id
- goal: the name of the goal
- goals: the names of their goals
- words: the words that were looked for
- folder: the folder it is in
- pages: what is in the trash
- what: what is missing, such as “which subject”
- next: from “What the tools of Chat answer”: to try once more, or to say that it could not be made

---- no such page ----
There is no page “{{name}}”. list_pages gives every page with its id.

---- several subjects of that name ----
Several subjects are called “{{name}}”: {{subjects}}. Give the id of the one they mean.

---- no such subject ----
There is no subject “{{name}}”. make_subject makes one.

---- that goal is put away ----
{{goal}} is put away. change_goal brings it back, if they want that.

---- no such goal ----
There is no goal “{{name}}”. Their goals: {{goals}}.

---- no goal at all, by name ----
There is no goal “{{name}}”. They have none.

---- a page needs a name ----
A page needs a name.

---- there is such a page ----
There is a page called “{{name}}” already. Take another name.

---- not their words ----
Those are not words they wrote in this chat. For words of your own use write_page.

---- no answer to keep ----
There is no answer to keep yet.

---- it is a whiteboard ----
That is a whiteboard. on_board changes it.

---- it is a lesson ----
The words of a lesson are not changed.

---- not a page of this chat ----
That page was not made in this chat and is not open beside it, so its words are left alone. open_page opens it.

---- those words are not there ----
Nothing was changed. These words are not on the page: {{words}}. Read it again with read_page.

---- those words are there twice ----
Nothing was changed. These words are there more than once: {{words}}. Give more of what stands around them.

---- what is to change ----
Say what is to change.

---- which folder ----
Say which folder, or give a name for a new one.

---- it is in there already ----
It is in {{folder}} already.

---- there is such a folder ----
There is a folder called “{{name}}” already. Give that as the subject.

---- there is such a subject ----
There is a subject called “{{name}}” already.

---- what is to go ----
Say what is to go.

---- question or answers missing ----
Give a question and at least two different answers.

---- not in the trash ----
That is not in the trash. In it: {{pages}}.

---- which subject ----
Say which subject.

---- not among their subjects ----
{{name}} is not among their subjects.

---- no such date ----
That date does not exist.

---- something is not given ----
Say {{what}}.

---- no plan to change ----
There is no plan yet. Set what they work towards with set_about.

---- no plan yet ----
There is no plan yet.

---- no goal yet ----
They have no goal yet.

---- it has to come back first ----
{{goal}} is put away. bring_back brings it back, if they want that.

---- no new name ----
Say the new name.

---- not read as a change ----
Nothing in their plan was changed: that could not be read as a change to it.

---- no outline here ----
There is no outline in this chat.

---- no lessons on this mac ----
Lessons cannot be made on this Mac now.

---- the outline failed: limit ----
No outline was made, and there is none: the limit of their Claude plan is reached. {{next}}

---- the outline failed ----
No outline was made, and there is none: it did not come out right. {{next}}

---- what is to be different ----
Say what is to be different.

---- all written already ----
All of it is written already or on its way.

---- nothing to stop ----
No lesson is being written there.

---- no lesson of this chat stands still ----
No lesson of this chat stands still. read_outline says how far they are.

---- no lesson stands still ----
No lesson stands still there.

---- no quiz here ----
There is no quiz in this chat.

---- no whiteboard yet ----
There is no whiteboard here yet. draw makes one.

---- not a whiteboard ----
That is not a whiteboard.

---- what to do on it ----
Say what to do on it.

---- what to search for ----
Say what to search for.

---- nothing outside to take back ----
There is nothing to take back.

---- nothing to take back ----
Nothing done in this chat is left to take back.

---- still being worked on ----
This lesson is still being worked on.

---- nothing can be added ----
Nothing can be added to this lesson.

---- no pdf here ----
This chat is not about a PDF.

---- what to look for ----
Say what to look for, or which pages to read.

---- no lesson beside ----
There is no lesson beside this chat.

---- it did not work ----
That did not work.
