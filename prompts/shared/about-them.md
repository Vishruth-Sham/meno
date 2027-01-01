# What Claude is told about the person
Does: Gives what they said about themselves, their goals, their study plan and what came out of earlier chats.
When: Put into messages to the teacher, Teach me, outlines, lessons and whiteboards. In Chat only how they want to be taught and who they are come along with every message, and Claude looks up their goals and plan when it needs them. Only what is known is there.
Job: part
- lines: their own lines, one under the other
- subjects: the subjects, by name, with what they said of each
- count: how many goals they have
- which: which goal they look at, from one of the pieces below
- goal: what they work towards, or the name of a goal
- by: when it is
- plan: the study plan, put together from the pieces below
- goals: names of goals
- end: what they can do once the plan is done
- subject: the subject it begins with
- number: its place in the plan
- name: the name of the subject
- known: the piece “known already”, or nothing
- why: why it is in the plan
- learn: what they learn in it
- able: what they can do after it
- notes: lines from earlier chats, by topic

---- how they want to be taught ----
HOW THEY WANT TO BE TAUGHT, in their own words. Follow it without mentioning it:
{{lines}}

---- about them ----
ABOUT THEM, in their own words. Use it only when it makes this explanation shorter, at most once, and never bring it up otherwise:
{{lines}}

---- where they stand ----
WHERE THEY SAY THEY STAND, never tested:
{{subjects}}

---- their goals ----
THEIR GOALS, {{count}}. {{which}}

---- they look at one ----
On their Map they look at {{goal}}, so that is the one they mean when they name none.

---- they look at all ----
On their Map they look at all of them.

---- one goal ----
WHAT THEY WORK TOWARDS: {{goal}}
BY WHEN: {{by}}
THEIR STUDY PLAN: {{plan}}

---- a plan they did not want ----
A PLAN THEY DID NOT WANT FOR NOW, which show_plan brings back:
{{goal}}

---- a plan that waits ----
A PLAN THAT WAITS FOR START, and is no goal until then:
{{goal}}

---- goals put away ----
GOALS THEY PUT AWAY: {{goals}}

---- plan is running ----
It is running.

---- plan is not started ----
It is not started. They start it with a button under it.

---- plan is put aside ----
They put it aside.

---- where the plan ends ----
Where it ends: {{end}}

---- what is passed over ----
It begins with {{subject}}, because what they know is passed over.

---- a subject of the plan ----
{{number}}. {{name}}{{known}}
   Why: {{why}}
   They learn: {{learn}}
   After it they can: {{able}}

---- known already ----
(they say they know it or have shown it, so it is passed over)

---- it builds on ----
   Builds on: {{subjects}}

---- from their earlier chats ----
FROM THEIR EARLIER CHATS, kept by Meno. Go on from it: begin where they got stuck, use what made it click, and do not explain again what is settled. It may be out of date, so what they say now counts more. Never read it out to them:
{{notes}}

---- what it may go back to ----
FROM EARLIER, which may have to do with what they say now:
{{lines}}

---- how long it takes ----
How long any of this takes is not known. Whether they will make it can only be answered with what is shown and what is left, never with hours, days of work or a yes
