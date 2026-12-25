# 257 Speech to Text Notes - AI

Built by MITHAIGHAR TOUFIQ

A notes app with voice dictation where the browser supports it, and full
typed-note features everywhere: create, edit, pin, duplicate, delete, search,
sort, word counts, timestamps and export. Notes stay on this device.

## How to run

Open `index.html` in a browser. Typing, search, storage and export work
offline from `file://` with no build step and no external assets. Dictation
usually needs a secure context (https or localhost) and, in Chrome, an
internet connection - see Honest limits.

Files: `index.html`, `style.css`, `script.js`, `README.md`.

## Features

- Dictation using the Web Speech API (`SpeechRecognition` or the
  `webkitSpeechRecognition` prefix), fully guarded:
  - Live interim transcript while you speak; final words are appended to the
    note with sane spacing and capitalization after sentence endings.
  - Language picker: English (India), English (US), Hindi, Urdu, Telugu and
    Malayalam.
  - Continuous mode that restarts recognition after browser pauses, but never
    after a fatal error such as denied permission, so there is no prompt loop.
  - Plain-language messages for denied permission, no speech, missing
    microphone and network failure. Typed fallback always works.
- Notes CRUD: create, edit in place, pin or unpin, duplicate, copy text,
  download a single note, and delete with a two-tap confirmation.
- Each note records created and updated timestamps, word count, approximate
  reading time, and whether it was typed, dictated or mixed.
- Live draft word and character counts while writing.
- Search across title and body, plus sorting: newest, oldest, title A to Z,
  most words. Pinned notes always stay on top.
- Stats header: note count, total words, pinned count.
- Export all notes as a readable text file or as JSON. Import JSON back
  (either a plain list or this app's export format) with validation: invalid
  entries are skipped and counted, titles and bodies are length-checked, and
  the 500-note cap is respected.
- Validation: empty notes cannot be saved, titles cap at 120 characters and
  bodies at 10,000. A missing title becomes "Untitled note".
- Persistence in `localStorage` inside try/catch, so the app still runs where
  storage is blocked. A clearly labelled sample note is seeded once.
- Note text is rendered with `textContent`, so dictated or typed HTML cannot
  inject markup into the page.

## How it works

1. Dictation events deliver interim and final transcripts. Final chunks go
   through `appendTranscript()`, which adds spacing and capitalizes after a
   full stop, question mark or exclamation mark.
2. Pure logic functions handle the rest and are easy to test without a
   microphone: `validateNote`, `createNote`, `searchNotes`, `sortNotes`,
   `wordCount`, `exportText` and `parseImport`.
3. The UI layer renders notes from state, saves state to `localStorage` after
   every change, and uses Blob downloads for export, guarded for browsers
   where downloads are unavailable.

## Honest limits

- Dictation is the browser's speech recognition, not a model in this page and
  not cloud AI from this project. Accuracy, punctuation and language quality
  depend entirely on the browser vendor's service.
- Support varies: Chrome and Edge usually support recognition, Firefox
  generally does not, and Safari support is partial. In Chrome, recognition
  audio is sent to Google servers and needs internet, so dictation there is
  not offline and not private to the device. This page itself has no server
  and sends nothing anywhere; saved notes never leave the device.
- Microphone access usually requires https or localhost, so opening the file
  directly may block dictation even in a supporting browser.
- Recognition can mishear names, numbers and mixed-language speech. Always
  review dictated text before saving - the editor keeps everything editable
  for exactly that reason.
