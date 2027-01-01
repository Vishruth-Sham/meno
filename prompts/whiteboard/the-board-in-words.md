# The board, in words
Does: Tells what is on the board and where. Code fills it in.
When: With every message on a whiteboard, and when holes are looked for.
Job: part
- view: the part of the board they see
- sure: the piece “only the cursor”, or nothing
- pointed: what they marked or selected
- pointer: where the cursor is
- ring: the area they marked
- marks: the numbers and circles Meno put there
- recent: what they made last
- omitted: the piece “more left out”, or nothing
- count: how many things are left out
- free: empty places
- world: which part the picture shows
- width: its width
- height: its height

---- view ----
VIEW: {{view}}

---- pointed ----
POINTED{{sure}}: {{pointed}}

---- only the cursor ----
(only where the cursor was)

---- pointer ----
POINTER: {{pointer}}

---- ring ----
RING: {{ring}}

---- your marks ----
YOUR MARKS: {{marks}}

---- recent ----
RECENT: {{recent}}

---- items ----
ITEMS{{omitted}}:

---- more left out ----
({{count}} more, further away, left out)

---- free ----
FREE: {{free}}

---- picture ----
PICTURE: world {{world}} at {{width}} by {{height}} px.
