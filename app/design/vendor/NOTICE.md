# Art and library used by the arena design page

Everything here is other people's free work, copied in as files. None of it is
run as a program by the build, and nothing is installed. Fetched 2026-12-02.

| Folder | What | Maker | Licence | Changed? |
| --- | --- | --- | --- | --- |
| `kaykit/characters/` | Five figures from KayKit Adventurers 1.0 | Kay Lousberg | CC0 (see `LICENSE.txt` beside them) | Yes: animations removed to keep the page small. The Knight keeps 18; the other four keep none and reuse the Knight's. |
| `kaykit/dungeon/` | Building pieces from KayKit Dungeon Remastered 1.0 | Kay Lousberg | CC0 (see `LICENSE.txt` beside them) | No |
| `colosseum/` | A low-poly colosseum, from Poly Pizza (poly.pizza/m/83ftBPyiSf) | CreativeTrio | CC0 / public domain, as shown on its page | No |
| `three/` | three.js 0.160.0, the 3D drawing library, with two of its add-ons | three.js authors | MIT (see `LICENSE` beside it) | No |
| `pixel-agents/` | Pictures used by the earlier office take | see its own notice | see its own notice | see its own notice |

CC0 asks for no credit; the makers are named here and on the page anyway.
The page is built by `app/design/build-arena.mjs`, which reads these files and
writes one page. Not every copied piece is used by the page; the build script
lists the ones that are. The build turns the three
library files into one ordinary script inside the page (their `import` and
`export` lines only); the files in `three/` themselves are not changed.
