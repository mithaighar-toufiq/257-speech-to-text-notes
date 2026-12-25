(function () {
  "use strict";

  var MAX_TITLE = 120;
  var MAX_BODY = 10000;
  var MAX_NOTES = 500;

  // ---------- Pure note logic (testable without a microphone) ----------
  function wordCount(text) {
    var clean = String(text || "").trim();
    if (!clean) return 0;
    return clean.split(/\s+/).length;
  }

  function readingMinutes(text) {
    var words = wordCount(text);
    if (words === 0) return 0;
    return Math.max(1, Math.round(words / 200));
  }

  function makeId(nowMs, rand) {
    return "n" + nowMs.toString(36) + Math.floor(rand * 1000000).toString(36);
  }

  function validateNote(title, body) {
    var t = String(title || "").trim();
    var b = String(body || "").trim();
    if (!t && !b) return { error: "Write a title or some note text first - an empty note cannot be saved." };
    if (t.length > MAX_TITLE) return { error: "Title is too long. Keep it under " + MAX_TITLE + " characters." };
    if (b.length > MAX_BODY) return { error: "Note text is too long. Keep it under " + MAX_BODY + " characters." };
    return { title: t || "Untitled note", body: b };
  }

  function createNote(title, body, nowIso, source) {
    var v = validateNote(title, body);
    if (v.error) return v;
    var when = nowIso || new Date().toISOString();
    return {
      note: {
        id: makeId(Date.parse(when) || Date.now(), Math.random()),
        title: v.title,
        body: v.body,
        created: when,
        updated: when,
        pinned: false,
        source: source === "dictated" || source === "mixed" ? source : "typed"
      }
    };
  }

  function searchNotes(notes, query) {
    var q = String(query || "").trim().toLowerCase();
    if (!q) return notes.slice();
    return notes.filter(function (n) {
      return n.title.toLowerCase().indexOf(q) !== -1 || n.body.toLowerCase().indexOf(q) !== -1;
    });
  }

  function sortNotes(notes, mode) {
    var sorted = notes.slice();
    sorted.sort(function (a, b) {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (mode === "oldest") return String(a.created).localeCompare(String(b.created));
      if (mode === "title") return a.title.toLowerCase().localeCompare(b.title.toLowerCase());
      if (mode === "words") return wordCount(b.body) - wordCount(a.body);
      return String(b.updated).localeCompare(String(a.updated));
    });
    return sorted;
  }

  function formatStamp(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "unknown time";
    return d.toLocaleDateString() + " " + d.toLocaleTimeString();
  }

  function exportText(notes) {
    var lines = ["Speech to Text Notes export", "Built by MITHAIGHAR TOUFIQ", "Notes: " + notes.length, ""];
    notes.forEach(function (n, i) {
      lines.push("---- Note " + (i + 1) + (n.pinned ? " (pinned)" : "") + " ----");
      lines.push("Title: " + n.title);
      lines.push("Created: " + formatStamp(n.created));
      lines.push("Updated: " + formatStamp(n.updated));
      lines.push("Words: " + wordCount(n.body));
      lines.push("");
      lines.push(n.body);
      lines.push("");
    });
    return lines.join("\n");
  }

  function parseImport(text) {
    var data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return { error: "That file is not valid JSON." };
    }
    var list = Array.isArray(data) ? data : (data && Array.isArray(data.notes) ? data.notes : null);
    if (!list) return { error: "JSON must be a list of notes, or an object with a notes list." };
    var notes = [];
    var skipped = 0;
    list.slice(0, MAX_NOTES).forEach(function (item) {
      if (!item || typeof item !== "object") { skipped++; return; }
      var v = validateNote(
        typeof item.title === "string" ? item.title : "",
        typeof item.body === "string" ? item.body : ""
      );
      if (v.error) { skipped++; return; }
      var created = typeof item.created === "string" && !isNaN(Date.parse(item.created)) ? item.created : new Date().toISOString();
      var updated = typeof item.updated === "string" && !isNaN(Date.parse(item.updated)) ? item.updated : created;
      notes.push({
        id: makeId(Date.now(), Math.random()),
        title: v.title,
        body: v.body,
        created: created,
        updated: updated,
        pinned: item.pinned === true,
        source: item.source === "dictated" || item.source === "mixed" ? item.source : "typed"
      });
    });
    return { notes: notes, skipped: skipped };
  }

  // Join a dictated chunk onto existing text with sane spacing.
  function appendTranscript(existing, chunk) {
    var base = String(existing || "");
    var add = String(chunk || "").trim();
    if (!add) return base;
    if (!base.trim()) return add.charAt(0).toUpperCase() + add.slice(1);
    var needsSpace = !/\s$/.test(base);
    var afterSentence = /[.!?]\s*$/.test(base);
    if (afterSentence) add = add.charAt(0).toUpperCase() + add.slice(1);
    return base + (needsSpace ? " " : "") + add;
  }

  // ---------- Storage (guarded) ----------
  function storeGet(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function storeSet(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* in-memory only */ }
  }

  // ---------- App state ----------
  var notes = storeGet("p257-notes", null);
  if (!Array.isArray(notes)) {
    notes = [];
    if (!storeGet("p257-seeded", false)) {
      var seed = createNote(
        "Welcome - sample note",
        "This sample note was created so you can see how notes look. Dictate your own with the red button where your browser supports it, or just type. Search, pin, edit, duplicate and export all work offline. Delete this note any time.",
        new Date().toISOString(),
        "typed"
      );
      if (seed.note) notes.push(seed.note);
      storeSet("p257-seeded", true);
      storeSet("p257-notes", notes);
    }
  }
  var editingId = null;
  var dictatedInDraft = false;
  var typedInDraft = false;

  function el(id) { return document.getElementById(id); }
  function saveNotes() { storeSet("p257-notes", notes); }
  function setStatus(msg) { el("statusText").textContent = msg; }

  function updateDraftCounts() {
    var body = el("noteBody").value;
    el("draftWords").textContent = wordCount(body) + (wordCount(body) === 1 ? " word" : " words");
    el("draftChars").textContent = body.length + (body.length === 1 ? " character" : " characters");
  }

  function renderStats() {
    el("statNotes").textContent = String(notes.length);
    el("statWords").textContent = String(notes.reduce(function (sum, n) { return sum + wordCount(n.body); }, 0));
    el("statPinned").textContent = String(notes.filter(function (n) { return n.pinned; }).length);
  }

  function download(filename, text, type) {
    try {
      var blob = new Blob([text], { type: type || "text/plain" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 500);
      return true;
    } catch (e) {
      return false;
    }
  }

  function renderNotes() {
    renderStats();
    var query = el("searchInput").value;
    var visible = sortNotes(searchNotes(notes, query), el("sortSelect").value);
    var wrap = el("notesList");
    wrap.innerHTML = "";
    visible.forEach(function (note) {
      var card = document.createElement("article");
      card.className = "note" + (note.pinned ? " pinned" : "");

      var h = document.createElement("h3");
      h.textContent = note.title + (note.pinned ? " (pinned)" : "");
      card.appendChild(h);

      var meta = document.createElement("p");
      meta.className = "meta";
      meta.textContent =
        "Created " + formatStamp(note.created) +
        " - Updated " + formatStamp(note.updated) +
        " - " + wordCount(note.body) + " words" +
        " - about " + readingMinutes(note.body) + " min read" +
        " - " + note.source;
      card.appendChild(meta);

      var body = document.createElement("p");
      body.className = "body";
      body.textContent = note.body || "(no text)";
      card.appendChild(body);

      var actions = document.createElement("div");
      actions.className = "actions";

      function addButton(label, className, handler) {
        var b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        if (className) b.className = className;
        b.addEventListener("click", function () { handler(b); });
        actions.appendChild(b);
        return b;
      }

      addButton(note.pinned ? "Unpin" : "Pin", "", function () {
        note.pinned = !note.pinned;
        saveNotes();
        renderNotes();
      });
      addButton("Edit", "", function () {
        editingId = note.id;
        el("noteTitle").value = note.title;
        el("noteBody").value = note.body;
        dictatedInDraft = false;
        typedInDraft = false;
        el("editorTitle").textContent = "Editing note";
        el("btnSave").textContent = "Save changes";
        el("btnCancelEdit").hidden = false;
        updateDraftCounts();
        el("noteTitle").focus();
        setStatus("Editing: " + note.title);
      });
      addButton("Duplicate", "", function () {
        var copy = createNote(note.title + " (copy)", note.body, new Date().toISOString(), note.source);
        if (copy.note) {
          copy.note.pinned = note.pinned;
          notes.unshift(copy.note);
          saveNotes();
          renderNotes();
          setStatus("Duplicated: " + note.title);
        }
      });
      addButton("Copy text", "", function () {
        var text = note.title + "\n\n" + note.body;
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          navigator.clipboard.writeText(text).then(function () {
            setStatus("Copied to clipboard: " + note.title);
          }).catch(function () {
            setStatus("Copy was blocked by the browser. Select the note text and copy manually.");
          });
        } else {
          setStatus("Clipboard access is not available here. Select the note text and copy manually.");
        }
      });
      addButton("Download", "", function () {
        var safe = note.title.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "note";
        if (!download(safe + ".txt", exportText([note]))) {
          setStatus("Download is not available in this browser context.");
        }
      });
      addButton("Delete", "danger", function (btn) {
        if (btn.getAttribute("data-confirm") === "yes") {
          notes = notes.filter(function (n) { return n.id !== note.id; });
          if (editingId === note.id) resetEditor();
          saveNotes();
          renderNotes();
          setStatus("Deleted: " + note.title);
        } else {
          btn.setAttribute("data-confirm", "yes");
          btn.textContent = "Tap again to confirm delete";
          btn.className = "confirm";
          setTimeout(function () {
            btn.removeAttribute("data-confirm");
            btn.textContent = "Delete";
            btn.className = "danger";
          }, 4000);
        }
      });

      card.appendChild(actions);
      wrap.appendChild(card);
    });
    el("notesEmpty").hidden = notes.length > 0;
    el("noMatch").hidden = !(notes.length > 0 && visible.length === 0);
  }

  function resetEditor() {
    editingId = null;
    el("noteTitle").value = "";
    el("noteBody").value = "";
    dictatedInDraft = false;
    typedInDraft = false;
    el("editorTitle").textContent = "New note";
    el("btnSave").textContent = "Save note";
    el("btnCancelEdit").hidden = true;
    el("interimText").textContent = "";
    updateDraftCounts();
  }

  el("btnSave").addEventListener("click", function () {
    var title = el("noteTitle").value;
    var body = el("noteBody").value;
    var source = dictatedInDraft && typedInDraft ? "mixed" : (dictatedInDraft ? "dictated" : "typed");
    if (editingId) {
      var v = validateNote(title, body);
      if (v.error) { setStatus(v.error); return; }
      var found = null;
      notes.forEach(function (n) { if (n.id === editingId) found = n; });
      if (!found) { setStatus("That note no longer exists. Saving as a new note instead."); editingId = null; }
      else {
        found.title = v.title;
        found.body = v.body;
        found.updated = new Date().toISOString();
        if (dictatedInDraft || typedInDraft) found.source = source;
        saveNotes();
        renderNotes();
        setStatus("Saved changes to: " + found.title);
        resetEditor();
        return;
      }
    }
    if (notes.length >= MAX_NOTES) { setStatus("Note limit reached (" + MAX_NOTES + "). Export and delete some notes first."); return; }
    var created = createNote(title, body, new Date().toISOString(), source);
    if (created.error) { setStatus(created.error); return; }
    notes.unshift(created.note);
    saveNotes();
    renderNotes();
    setStatus("Saved note: " + created.note.title + " (" + wordCount(created.note.body) + " words).");
    resetEditor();
  });
  el("btnNew").addEventListener("click", function () {
    resetEditor();
    setStatus("Editor cleared.");
  });
  el("btnCancelEdit").addEventListener("click", function () {
    resetEditor();
    setStatus("Editing cancelled. The saved note was not changed.");
  });
  el("noteBody").addEventListener("input", function () {
    typedInDraft = true;
    updateDraftCounts();
  });
  el("searchInput").addEventListener("input", renderNotes);
  el("sortSelect").addEventListener("change", renderNotes);

  el("btnExportAll").addEventListener("click", function () {
    if (!notes.length) { setStatus("No notes to export yet."); return; }
    if (!download("speech-notes.txt", exportText(sortNotes(notes, "newest")))) {
      setStatus("Download is not available in this browser context.");
    }
  });
  el("btnExportJson").addEventListener("click", function () {
    if (!notes.length) { setStatus("No notes to export yet."); return; }
    var payload = JSON.stringify({ app: "257 Speech to Text Notes", exported: new Date().toISOString(), notes: notes }, null, 2);
    if (!download("speech-notes.json", payload, "application/json")) {
      setStatus("Download is not available in this browser context.");
    }
  });
  el("importFile").addEventListener("change", function () {
    var file = el("importFile").files && el("importFile").files[0];
    if (!file) return;
    if (typeof FileReader === "undefined") {
      el("importMsg").textContent = "File reading is not available in this browser.";
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var result = parseImport(String(reader.result || ""));
      if (result.error) {
        el("importMsg").textContent = "Import failed: " + result.error;
        return;
      }
      var room = MAX_NOTES - notes.length;
      var adding = result.notes.slice(0, Math.max(0, room));
      notes = adding.concat(notes);
      saveNotes();
      renderNotes();
      el("importMsg").textContent =
        "Imported " + adding.length + " notes" +
        (result.skipped ? ", skipped " + result.skipped + " invalid entries" : "") +
        (result.notes.length > adding.length ? ", note limit reached so the rest were not added" : "") + ".";
    };
    reader.onerror = function () {
      el("importMsg").textContent = "Import failed: the file could not be read.";
    };
    reader.readAsText(file);
    el("importFile").value = "";
  });

  // ---------- Dictation (guarded, typed fallback always works) ----------
  var RecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  var recognition = null;
  var wantListening = false;
  var fatalError = false;

  el("supportText").textContent = RecognitionCtor
    ? "Dictation: available in this browser (in Chrome it may need internet and sends audio to Google servers). Language can be changed below."
    : "Dictation: not available in this browser. Typing works fully - every note feature on this page works without a microphone.";

  function setListeningUI(on) {
    el("btnDictate").classList.toggle("listening", on);
    el("dictateLabel").textContent = on ? "Stop dictation" : "Start dictation";
    if (!on) el("interimText").textContent = "";
  }

  function startRecognition() {
    try {
      recognition = new RecognitionCtor();
    } catch (e) {
      wantListening = false;
      setStatus("Dictation could not start in this browser. Type your note instead.");
      setListeningUI(false);
      return;
    }
    recognition.lang = el("langSelect").value;
    recognition.continuous = el("chkContinuous").checked;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onstart = function () {
      setListeningUI(true);
      setStatus("Listening in " + el("langSelect").selectedOptions[0].textContent + "... speak now. Words appear in the note text box.");
    };
    recognition.onresult = function (event) {
      var interim = "";
      for (var i = event.resultIndex; i < event.results.length; i++) {
        var transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          el("noteBody").value = appendTranscript(el("noteBody").value, transcript);
          dictatedInDraft = true;
          updateDraftCounts();
        } else {
          interim += transcript;
        }
      }
      el("interimText").textContent = interim ? "Hearing: " + interim : "";
    };
    recognition.onerror = function (event) {
      var messages = {
        "not-allowed": "Microphone permission was denied. Allow microphone access in the browser, or type your note instead.",
        "service-not-allowed": "The browser blocked the speech service. Type your note instead.",
        "no-speech": "No speech was heard. Press Start dictation and speak, or type instead.",
        "audio-capture": "No microphone was found on this device. Type your note instead.",
        "network": "Dictation needs a network connection in this browser and it failed. Typing works offline.",
        "aborted": "Dictation stopped."
      };
      if (event.error === "not-allowed" || event.error === "service-not-allowed" ||
          event.error === "audio-capture" || event.error === "network") {
        fatalError = true;
        wantListening = false;
      }
      setStatus(messages[event.error] || ("Dictation error: " + event.error + ". Type your note instead."));
    };
    recognition.onend = function () {
      // Browsers stop recognition on their own after pauses. In continuous
      // mode, restart while the user still wants to dictate - but never
      // after a fatal error, to avoid a permission prompt loop.
      if (wantListening && !fatalError && el("chkContinuous").checked) {
        try { recognition.start(); return; } catch (e) { /* fall through */ }
      }
      wantListening = false;
      setListeningUI(false);
    };
    try {
      recognition.start();
    } catch (e) {
      wantListening = false;
      setListeningUI(false);
      setStatus("Dictation could not start. Type your note instead.");
    }
  }

  el("btnDictate").addEventListener("click", function () {
    if (!RecognitionCtor) {
      setStatus("Dictation is not supported in this browser. Type your note in the text box - search, save and export all work without a microphone.");
      el("noteBody").focus();
      return;
    }
    if (wantListening) {
      wantListening = false;
      if (recognition) { try { recognition.stop(); } catch (e) { /* ignore */ } }
      setListeningUI(false);
      setStatus("Dictation stopped. Review the text, then save the note.");
      return;
    }
    fatalError = false;
    wantListening = true;
    startRecognition();
  });

  updateDraftCounts();
  renderNotes();

  window.SpeechNotes = {
    wordCount: wordCount,
    readingMinutes: readingMinutes,
    validateNote: validateNote,
    createNote: createNote,
    searchNotes: searchNotes,
    sortNotes: sortNotes,
    exportText: exportText,
    parseImport: parseImport,
    appendTranscript: appendTranscript,
    getNotes: function () { return notes.slice(); }
  };
})();
