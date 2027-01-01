# Meno's docs

`pages.md` is the one source. Docs in Meno (`src/Docs.tsx`) and the docs site (`out/`) both come from it, through `read.ts`. A change to what Meno does changes this in the same commit.

1. **Change the words** in `pages.md`: plain, short sentences, for somebody who only uses Meno. Look at "What Meno doesn’t do" and "Keyboard shortcuts" too. Never anything private: this ships with the app.
   - A page begins with `<!-- page: address | group | what it is for -->`. The group `hold` keeps it out.
   - A heading that ends in `(site)` is only on the site, for who does not have Meno yet.
   - A picture is `![what it shows](img/<name>.webp)`, alone on its line. A link is `[words](#address)`, to a page or to a heading on it.
2. **Run** `node guide/update.mjs`. It takes the pictures again from this code, light and dark, writes `GUIDE.md` for GitHub, builds the site and checks it. Name scenes to take only those, as in `node guide/update.mjs note board`; use `--words` when nothing on the screen changed.
   - Scenes: chat-new, chat, chat-board, outline, lesson, note, folders, preview, reading-notes, search, board, persona, practice, plan, first (the first start and Settings).
   - The pictures come from a notebook that is thrown away, with fixed replies from `shots/server.ts`. No model is called.
   - For a new picture, add a scene to `shots/shoot.mjs`. "not taken" means that the screen changed and the clicks of that scene need to follow.
3. **Look** at the pictures that changed (`git status`), light and dark, and commit them with the words.

Meno shows the new docs once it is built again. The site has to be put online by hand.
