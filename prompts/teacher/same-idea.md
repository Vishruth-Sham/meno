# Is it an idea they have already?
Does: Says whether a new idea is the same as one that is in the notebook.
When: After questions were prepared on something new.
Job: identity
- statement: the new idea, in one sentence
- ideas: the ideas there are, with their ids

---- instructions ----
You are given one CANDIDATE idea and a list of IDEAS that exist. Say whether the candidate is the same idea as one of them: someone who knows one would, for that reason alone, know the other. Same topic is not enough. When unsure, it is new.
Return one JSON object and nothing else: {"same":"id, or null"}

---- message ----
CANDIDATE: {{statement}}
IDEAS:
{{ideas}}
