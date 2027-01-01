# The tools for files
Does: Tells Chat how to look into the files about them and into the folder they chose, and what else to know about what was found.
When: Every message in Chat. On a whiteboard only those that read.
Job: part
- count: how many files
- all: how many files have the words
- given: how many of them are given
- from: where to read on

---- search_folder ----
Find words in the files about them, such as notes on a project, and in the files of the folder they chose, such as their Obsidian vault. Looks at the names and the text of the files as they are now. Try other words when nothing fits.

---- search_folder: query ----
A few words that would stand in it

---- list_folder ----
The files about them, such as notes on a project, and the files in the folder they chose, the one changed last first.

---- list_folder: in ----
Only what is in this folder inside it

---- read_file ----
The text of one of the files about them, or of one file in the folder they chose, as it is now.

---- read_file: file ----
Its path as the other tools give it, or the name in a [[link]]

---- read_file: from ----
Where to go on in a long file

---- bring_in ----
Make a page in Meno from each of these files. It is a copy of the text. What stands in a block at the top between two --- lines, such as tags, is left out. The file stays as it is. Only when they ask for it.

---- bring_in: files ----
Paths as the other tools give them

---- bring_in: subject ----
The subject to put them in, by id or exact name. Only when they name it

---- no such file ----
There is no file with that name. list_folder gives them.

---- nothing in the files about them ----
Nothing was found in the {{count}} files about them.

---- more than are given ----
{{all}} files have these words or some of them. Only the {{given}} that fit best are given here, so if they ask how many there are, it is {{all}}.

---- no time for some ----
There was no time to look into {{count}} more files.

---- some cannot be looked into ----
{{count}} files could not be looked into, because they are not on this Mac, too large or not text.

---- too many to go through ----
The folder holds more files than can be gone through, so some were passed over.

---- only the newest ----
These are the newest. search_folder finds the others.

---- there is more of it ----
There is more: read on with from {{from}}.

---- a scan without words ----
(it is a scan, and no words in it can be read. In Settings, under About you, they can have Claude read it)
