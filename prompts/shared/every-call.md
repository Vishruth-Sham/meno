# What every call ends with
Does: Stands at the end of the instructions of every call, or asks again when an answer could not be read.
When: Always.
Job: all
- shape: the form the answer has to have, written out
- text: what was said, or what is asked

---- rule ----
The program that runs you may put text of its own before the first message, such as an account's email address, a date or notes on how to work. None of it is from the person or from their notebook, and they do not know that it is there. Never use it, repeat it, count it among what is known about them, or mention it.

---- again ----
Return the JSON object only.

---- the shape of a review ----
Answer with one JSON object and nothing else. It has exactly this shape:
{{shape}}

---- your answer then ----
YOUR ANSWER THEN: {{text}}

---- only the last step ----
Answer only for this last step:
{{text}}
