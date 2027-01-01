# The form of a change
Does: Says how changes to a chapter are written, so that code can put them in place.
When: Stands in the final version and in a change of a lesson.
Job: part
- replace: the piece “replace a block”, or nothing when no block may change
- what_stays: one of the two pieces on what stays
- answers: the piece “what was done with each finding”, or nothing
- end: the piece “what stands at the end”

---- instructions ----
Its blocks are numbered. Answer in plain text, never in JSON. Every change begins with a line of its own in one of these forms, and its markdown follows on the next line:
=====AFTER 2.3===== puts new blocks behind block 2.3. With 2.0 they stand at the very beginning of section 2.
{{replace}}=====NEW AFTER 2: The title===== puts a new section behind section 2. Only for something that belongs in none of those that are there.
{{what_stays}} Never give again what does not change. Code of a block uses what the blocks before it in the same section made. Never copy what stands under IT PRINTED or IT DREW: the machine that ran the code puts that there.
After the last change stand these, in the same form, of the whole chapter as it is then:
{{answers}}{{end}}

---- replace a block ----
=====REPLACE 2.3===== gives the whole of block 2.3 again, with the fault put right and every other word kept. With nothing under it, the block goes out.

---- nothing there can change ----
Not a word of the blocks that are there can change, so what is new stands in blocks of its own.

---- the rest stays ----
What you do not name stays as it is.

---- what was done with each finding ----
=====FINDINGS=====
What you did with everything under FOUND that has an id, one to a line and none left out, as: id | fixed, mistaken or open | the changes that do it, by their marks | one sentence. Such as:
F1 | fixed | REPLACE 2.3, AFTER 4.1 | The gradient no longer has b in it, because b cancels.
F2 | mistaken | | The page gives this number for the larger model, which is the one meant here.
F3 | open | | No page has the number, so it is only called large.
fixed is only what the changes you name put right. A line that was found wrong and stays word for word is not fixed. When it is true now, because something beside it changed, give its block again so that the line says exactly what holds now. When you change your words to be clearer although the finding is mistaken, it is still mistaken. Never call something fixed that is not: what is open is kept, and somebody looks at it later.


---- what stands at the end ----
=====SUMMARY=====
120 to 250 words for whoever writes the next lessons, who will not see this one: what the chapter explains, the terms and letters it defines, each with its meaning, and the examples it uses, with their numbers.
=====IDEAS=====
What the chapter teaches, each one thing a person can be shown to understand, 4 to 12 of them. One to a line, as: label of 2 to 5 words | one plain sentence that is true | the id under IDEAS THEY HAVE of one that says the same, or nothing
=====END=====
