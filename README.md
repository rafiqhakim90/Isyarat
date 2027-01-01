# ISYARAT

Learn **Malaysian Sign Language (BIM, Bahasa Isyarat Malaysia)**, a few signs a day. Watch a 3D signer, copy them in front of your camera, and get stars and one or two clear tips.

*Belajar Bahasa Isyarat Malaysia sikit demi sikit: tengok, tiru di depan kamera, dan dapatkan tip yang jelas. Aplikasi ada dalam English dan Bahasa Malaysia.*

60 signs in 10 units. English is the default; Bahasa Malaysia is one tap away.

## What it is, and what it is not

- A **practice tool**, not a translator or interpreter.
- It compares hands and arms only. The figure has a blank face because the recordings contain none. BIM also uses **facial expression and mouth movement**, which this app does not check.
- Signs vary by region and by person. A good score does not mean fluent. Please learn with Deaf (Pekak) teachers.
- **Not yet reviewed by a BIM signer.** The app says so on screen. After a review, change `REVIEWED` to `true` in `src/i18n.js`.
- **Camera video never leaves the device.** Recordings are made in the browser and go only where you save or share them. Progress is kept in the browser.

For reference videos see the [BIM Sign Bank](https://www.bimsignbank.org/). Nothing from it is copied here.

## Run it

The camera needs `https://` or `localhost`, so opening `index.html` by double click does not work.

    python3 -m http.server 8000     # then open http://localhost:8000

Plain HTML, CSS and JavaScript modules: no build step, no server, works offline from any sub-path. On GitHub: **Settings → Pages → Deploy from a branch → pick the branch, `/ (root)`**.

## How the lessons work

The order of steps and all numbers are in `src/lesson.js` (`RULES`).

- A lesson teaches three signs: **watch** it, **copy** it at the camera, choose its **meaning**, **pick** it among others, then sign it from **memory**. The steps of different signs are mixed.
- A missed sign comes back a few steps later. There are no "lives" to lose.
- **Spaced repetition:** a sign remembered well returns after 1, 2, 4, 8, 16, then 32 days. A forgotten one returns sooner. "Review" on the home screen collects what is due.
- Each unit ends with a mixed lesson. Points and days in a row are for encouragement only.
- Without a camera the lessons still work, by watching and choosing.

## Add a sign or a unit

1. Add a line to a unit in `tools/signs.json`. `gloss` must be spelled exactly as in the [MySign dataset](https://huggingface.co/datasets/mysigner/MySign).

       { "gloss": "...", "ms": "...", "en": "..." }

2. Run `cd tools && npm install && npm run convert`. This downloads about 30 MB per recording, converts it, and deletes the original. Needs Node 20 or newer.
3. Run `npm run proof` and read the last lines. If the new sign is often mixed up with another, add `"camera": false`. It is then taught by watching and choosing, and never judged by the camera.

Never commit `.fbx` files (`.gitignore` already blocks them).

### Where the signs come from

The units were chosen for everyday use, **not** from an official BIM syllabus. A Deaf teacher should check the choice, the order and the Malay words.

Basic signs that are **not in the dataset**, and so not in the app: hello, thank you, please, yes, you, mother, father, what, who, when, why, toilet, hospital, house, school. They were not guessed or taken from another sign language.

Nineteen signs have `"camera": false`, because the recordings show that the scoring cannot tell them apart fairly. The numbers 1 to 9 differ mostly in the fingers; others are too close to another sign, or the signers do them differently.

## Do the scores mean anything?

`npm run proof` plays every recording against the recordings of all **other** signers.

| Test | Result |
| --- | --- |
| The 41 camera signs, motion capture against motion capture, with the app's rules | refuses 8.0% of right signs, accepts 1.1% of wrong ones |
| The same through a pretend camera (`npm test`) | 156 of 173 right signs get 2 or 3 stars; 14 of 1640 wrong ones do |
| Which of the 41 signs is closest? | right 81% of the time; guessing gives 2% |
| The same for all 60 signs | right 62% of the time, which is why 19 are not judged |
| The app's real hand tracking on computer-drawn signers, 77 recordings, each **unknown** to the app | 65 get 2 or 3 stars for the right sign (84%); 65 of 3080 wrong signs do (2.1%) |
| The same 77, when the app knows that recording (a learner who copies it exactly) | 77 of 77 |

Read these with care. The 41 signs were picked **because** they pass this test, so the numbers flatter the app. The tracking tests use a rendered body, **not real people**. No real learner or BIM signer has tested it yet.

### Faults found in the dataset

- Many files listed under different signers are identical copies. Only 432 of 1000 glosses have five different recordings. Copies are merged and never counted as a second signer.
- `Signer004/Tired.fbx` does not move at all. Such files are dropped.
- DOCTOR and SLEEP by signer 4 are clearly different versions from the rest. They are kept, as valid variation.

## How scoring works

All rules and limits are at the top of `src/scoring.js`. Other signs are compared too: if one fits clearly better, the app says so. Movements are lined up in time, so speed hardly matters, and compared with **every** recording of the sign; the closest counts. Used: palm position relative to the shoulders, finger bend, thumb, palm direction, pointing direction, movement. The mirrored version is tried too, for left-handers. Depth is never used for tips, because one camera cannot measure it. If a hand could not be seen for too long, there is no rating and the app says which hand.

**The 3D signer** (`src/figure.js`, `src/stage.js`) is built in code around the recorded joints, with no model files. Joints are where the recording has them; clothes, hair and face are made up. The same skeleton is drawn over the signer and over the learner's own camera picture, live and in the comparison afterwards, so that the two can be compared joint by joint; it can be switched off in the settings under the "i" button.

**Hand tracking:** MediaPipe Hand + Pose (lite) was chosen over Holistic. On the rendered signers it recognised 47 of 52 recordings, against 44 for Holistic, and it was faster. At start the app times GPU and CPU on the device and keeps the faster one.

The model's own 3D hand is often turned the wrong way when two hands are close (NAME), so `src/tracker.js` takes width and height from the picture and only the depth from the model. Cameras also place the shoulders about 3 cm higher than the recordings do, which `SHOULDER_LIFT` in `src/features.js` corrects.

**Usage statistics blocked:** the MediaPipe library tries to send usage statistics (not video) to Google. The `Content-Security-Policy` line in `index.html` stops it, so a red "blocked" message in the browser console is expected.

## Tests

    npm test                                                          # scoring, no browser needed
    node test/browser/app.mjs <pictures> <output> phone lesson   # the real app with a fake webcam

The browser tests need Playwright, and pictures made by `test/browser/render-person.mjs`.

## Credits and licences

- **Sign data:** [MySign](https://huggingface.co/datasets/mysigner/MySign), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Changed: converted from FBX to joint positions. The files in `data/` carry the same licence, see `data/LICENSE`. **Non-commercial: no ads, no payments.**
- **Vocabulary of the dataset:** BIM Sign Bank, Malaysian Federation of the Deaf (MFD).
- **Hand and body tracking:** [MediaPipe](https://github.com/google-ai-edge/mediapipe), Apache 2.0, in `vendor/mediapipe/`.
- **Font:** Instrument Sans, SIL Open Font License 1.1, in `vendor/font/`.
