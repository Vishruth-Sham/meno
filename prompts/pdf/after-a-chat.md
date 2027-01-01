# Notes on a PDF
Does: Does the same as “What came out of a chat”, and keeps notes on the PDF as well.
When: Once a chat about a PDF has been quiet for a while, when reading notes are on.
Job: sitting
- after_a_chat: all of the instructions of “What came out of a chat”
- name: the name of the PDF
- notes: the notes there are on it
- stuck: what they were stuck on, numbered
- pages: the pages they pointed at something on

---- instructions ----
{{after_a_chat}}

This chat stood beside a PDF that they were reading. Besides those lines you keep NOTES ON THE PDF, for when they ask in it again. They are a thing of their own: they take nothing away from "notes", which you write just as you would without them. You are also shown the PAGES they pointed at something on, the NOTES there are on this PDF already, and what they were STUCK on in it. Return them in the same object, beside "notes":
"pdf":{"asked":[{"message":number,"line":"..."}],"lines":[{"kind":"book|term|stuck|clicked","line":"...","page":number or null,"message":number or null,"quote":"...","clears":[numbers]}]}
- asked: one for every message that is a highlight, and for every question of theirs that asks something new about the PDF. line: what they wanted to know, in 3 to 12 words, so that they know it again: "why the softmax saturates for large d". For a highlight, go by what was highlighted and what Meno explained. No “they asked”.
- lines of kind "book": what the PDF says about what they asked, as a later page may lean on it: an idea, a result, a formula, a running example. "term": a word or symbol from it and what it means in this PDF, as "irreducible error: the part no model can remove". At most two for each thing they asked about, and often one or none. Only what they asked about or what was explained to them, and not what else stands on the PAGES. page: the page it stands on. quote: 4 to 10 words copied exactly as they stand together on that page or in the highlight, without a formula in them. message: null.
- lines of kind "stuck": what they mixed up or could not follow, as exactly as you can. "clicked": what they got in the end, and the way of putting it that did it. Most chats have neither. A question is not being stuck, and a highlight or a "thanks" shows nothing. message: the message of theirs that shows it. quote: their words in it, copied exactly. page: null. clears: the numbers of what they were STUCK on that this shows they have got now. Stuck and cleared up in the same chat is one "clicked" and no "stuck".
- line: one thing, at most 25 words, plain, understood without the page, about them as "they". Formulas in plain words or simple symbols, such as d_k, without LaTeX. Nothing that stands in the NOTES already, and nothing that is FORGOTTEN.

---- message ----
THE PDF: {{name}}

NOTES ON IT:
{{notes}}

STUCK:
{{stuck}}

PAGES:
{{pages}}
