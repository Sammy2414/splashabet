# Splashabet

A free word game for you and your friends, played in a sunny 3D lagoon.

One player draws two categories, picks one and starts the round. On your turn,
tap a letter, name something that starts with it, then tap the timer to pass
the turn on. If the shark finishes a lap first, you lose a ring. The last
swimmer with a ring wins.

- **Online rooms** for 2 to 10 players: share a link or a five-letter code. No accounts.
- **One device**: pass a phone around, or swim solo for a best score.
- **18 category packs** with 427 categories, plus your own.
- **Spoken or typed answers.** Spoken suits a voice call; typed suits a group chat.
- The **Challenge** button questions a word. Its owner explains, then the others judge: two players, the challenger decides; more, the others vote. If it fails, that player goes again.

## Put it online for free

There is nothing to build and no server to run. With GitHub Pages:

*Settings → Pages → Deploy from a branch*, pick `main` and `/ (root)`, and save.

A minute later the game is at `https://<your-username>.github.io/splashabet/`.
Any other static host works too: upload the folder as it is.

## Run it on your computer

    npm start        # then open http://localhost:8080
    npm test         # checks the rules

## How online play works

The host's browser runs the game and friends connect straight to it. The free
public [PeerJS](https://peerjs.com) server introduces them to each other, with a
relay for networks that block direct links. So:

- The host needs to keep the game open. If the host leaves, the room closes.
- Friends who drop out get their place back when they rejoin from the same tab.
- To use your own introduction server, edit `js/config.js`.

## Where things are

| File | What it does |
| --- | --- |
| `js/categories.js` | The categories. Edit freely |
| `js/game.js` | The rules, with tests in `test/` |
| `js/scene.js`, `js/letters3d.js` | The lagoon, the shark and the 3D alphabet |
| `js/net.js` | Online rooms |
| `js/main.js` | Screens and input |
| `js/sound.js` | Sound effects, made in code |

The name, rules, artwork, letter shapes and sounds are original to this project.
Bundled libraries and fonts keep their own licences in `vendor/`: three.js and
PeerJS (MIT), Titan One and Nunito (SIL Open Font License).
