# ISYARAT

Latih isyarat **Bahasa Isyarat Malaysia (BIM)** di depan kamera. Tengok rangka 3D bercahaya, tiru, dan dapatkan bintang serta satu dua tip yang jelas.

*Practise Malaysian Sign Language (BIM) in front of a camera: watch a glowing 3D skeleton, copy it, get stars and one or two clear tips. The rest of this page is in English.*

## What it is, and what it is not

- A **practice tool**, not a translator or interpreter.
- It compares hands and arms only. BIM also uses **facial expression and mouth movement**, which this app does not check.
- Signs vary by region and by person. A good score does not mean fluent. Please learn with Deaf (Pekak) teachers.
- **Not yet reviewed by a BIM signer.** The app says so on screen. After a review, change `REVIEWED` to `true` in `src/i18n.js`.
- **Camera video never leaves the device.** Recordings are made in the browser and go only where you save or share them. Progress is kept in the browser.

For reference videos see the [BIM Sign Bank](https://www.bimsignbank.org/). Nothing from it is copied here.

## Run it

The camera needs `https://` or `localhost`, so opening `index.html` by double click does not work.

    python3 -m http.server 8000     # then open http://localhost:8000

Plain HTML, CSS and JavaScript modules: no build step, no server, works offline from any sub-path. On GitHub: **Settings → Pages → Deploy from a branch → pick the branch, `/ (root)`**.

## Add a sign

1. Add a line to `tools/signs.json`. `gloss` must be spelled exactly as in the [MySign dataset](https://huggingface.co/datasets/mysigner/MySign).

       { "gloss": "THANK YOU", "ms": "Terima kasih", "en": "Thank you" }

2. Run `cd tools && npm install && npm run convert`. This downloads about 30 MB per recording, converts it, and deletes the original. Needs Node 20 or newer.
3. Run `npm run proof` and read the last lines. If the new sign is often mixed up with another, leave it out.

Never commit `.fbx` files (`.gitignore` already blocks them).

## Do the scores mean anything?

`npm run proof` plays every recording against the recordings of all **other** signers and asks which sign is closest.

| Test | Result |
| --- | --- |
| The 12 signs in the app, motion capture against motion capture | 48 of 51 right (94%); guessing gives 8% |
| One pass mark for all signs | refuses 3.9% of right signs, accepts 6.1% of wrong ones |
| 14 other signs that were never used for tuning | 63 of 70 right (90%) |
| The 14 signs first tried | 46 of 57 right (81%) |
| The app's hand tracking on computer-drawn signers (51 recordings) | 47 get 2 or 3 stars for the right sign; 8 of about 561 wrong signs do |

Read these with care. The 12 signs were picked because they are easy to tell apart, so 94% is flattering; the untuned 90% is closer to the truth for a new sign. The last row uses a rendered body, **not real people**. No real learner, camera or BIM signer has tested it yet.

APOLOGIZE, EAT, DRINK and WORK were left out: the recordings show different versions, or are too close to another sign.

### Faults found in the dataset

- Many files listed under different signers are identical copies. Only 432 of 1000 glosses have five different recordings. Copies are merged and never counted as a second signer.
- `Signer004/Tired.fbx` does not move at all. Such files are dropped.
- DOCTOR and SLEEP by signer 4 are clearly different versions from the rest. They are kept, as valid variation.

## How scoring works

All rules and limits are at the top of `src/scoring.js`. Movements are lined up in time, so speed hardly matters, and compared with **every** recording of the sign; the closest counts. Used: palm position relative to the shoulders, finger bend, thumb, palm direction, pointing direction, movement. The mirrored version is tried too, for left-handers. Depth is never used for tips, because one camera cannot measure it. If a hand could not be seen for too long, there is no rating and the app says which hand.

**Hand tracking:** MediaPipe Hand + Pose (lite) was chosen over Holistic. On the rendered signers it recognised 47 of 52 recordings, against 44 for Holistic, and it was faster. At start the app times GPU and CPU on the device and keeps the faster one.

**Usage statistics blocked:** the MediaPipe library tries to send usage statistics (not video) to Google. The `Content-Security-Policy` line in `index.html` stops it, so a red "blocked" message in the browser console is expected.

## Tests

    npm test                                                          # scoring, no browser needed
    node test/browser/app.mjs <pictures> <output> phone practice:water:<folder>   # the real app with a fake webcam

The browser tests need Playwright, and pictures made by `test/browser/render-person.mjs`.

## Credits and licences

- **Sign data:** [MySign](https://huggingface.co/datasets/mysigner/MySign), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Changed: converted from FBX to joint positions. The files in `data/` carry the same licence, see `data/LICENSE`. **Non-commercial: no ads, no payments.**
- **Vocabulary of the dataset:** BIM Sign Bank, Malaysian Federation of the Deaf (MFD).
- **Hand and body tracking:** [MediaPipe](https://github.com/google-ai-edge/mediapipe), Apache 2.0, in `vendor/mediapipe/`.
- **Font:** Instrument Sans, SIL Open Font License 1.1, in `vendor/font/`.
