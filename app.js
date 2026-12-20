(() => {
  "use strict";

  const STORAGE_KEY_PROFILE = "cadencelock_profile_v1";
  const STORAGE_KEY_HISTORY = "cadencelock_history_v1";
  const REQUIRED_REPETITIONS = 3;
  const MAX_HISTORY_ITEMS = 5;

  const el = {
    tabEnroll: document.getElementById("tabEnroll"),
    tabVerify: document.getElementById("tabVerify"),
    enrollSection: document.getElementById("enrollSection"),
    verifySection: document.getElementById("verifySection"),
    profileStatusBadge: document.getElementById("profileStatusBadge"),
    resetProfileBtn: document.getElementById("resetProfileBtn"),

    enrollForm: document.getElementById("enrollForm"),
    enrollTargetInput: document.getElementById("enrollTargetInput"),
    enrollInput: document.getElementById("enrollInput"),
    enrollClearBtn: document.getElementById("enrollClearBtn"),
    enrollOutput: document.getElementById("enrollOutput"),
    enrollStepLabel: document.getElementById("enrollStepLabel"),
    enrollRepNum: document.getElementById("enrollRepNum"),
    enrollDots: [
      document.getElementById("enrollDot0"),
      document.getElementById("enrollDot1"),
      document.getElementById("enrollDot2")
    ],

    verifyForm: document.getElementById("verifyForm"),
    verifyInput: document.getElementById("verifyInput"),
    verifyClearBtn: document.getElementById("verifyClearBtn"),
    verifyOutput: document.getElementById("verifyOutput"),
    toleranceSlider: document.getElementById("toleranceSlider"),
    toleranceValue: document.getElementById("toleranceValue"),
    requiredScoreLabel: document.getElementById("requiredScoreLabel"),
    normalizedModeToggle: document.getElementById("normalizedModeToggle"),
    scoringModeText: document.getElementById("scoringModeText"),

    cadenceBars: document.getElementById("cadenceBars"),
    telemetryKeys: document.getElementById("telemetryKeys"),
    telemetryIntervals: document.getElementById("telemetryIntervals"),
    telemetryLastDelta: document.getElementById("telemetryLastDelta"),
    telemetryScore: document.getElementById("telemetryScore"),

    historyContainer: document.getElementById("historyContainer"),
    clearHistoryBtn: document.getElementById("clearHistoryBtn")
  };

  const state = {
    mode: "enroll",
    profile: loadProfile(),
    history: loadHistory(),
    enrollRepetitions: [],
    enrollTimestamps: [],
    verifyTimestamps: [],
    lastAttempt: null
  };

  function getIntervals(timestamps) {
    const deltas = [];
    for (let i = 1; i < timestamps.length; i++) {
      deltas.push(timestamps[i] - timestamps[i - 1]);
    }
    return deltas;
  }

  function normalizeIntervals(intervals) {
    if (intervals.length === 0) return [];
    const sum = intervals.reduce((acc, v) => acc + v, 0);
    const mean = sum / intervals.length;
    if (mean <= 0) return intervals.map(() => 1);
    return intervals.map((v) => v / mean);
  }

  function scoreIntervals(expected, actual) {
    const len = Math.min(expected.length, actual.length);
    if (len === 0) {
      return { overallScore: 0, intervalScores: [], intervalErrors: [] };
    }

    const intervalScores = [];
    const intervalErrors = [];
    let scoreSum = 0;

    for (let i = 0; i < len; i++) {
      const denom = Math.max(expected[i], 1e-6);
      const error = Math.abs(actual[i] - expected[i]) / denom;
      const score = Math.max(0, 1 - error);
      intervalErrors.push(error);
      intervalScores.push(score);
      scoreSum += score;
    }

    return {
      overallScore: (scoreSum / len) * 100,
      intervalScores,
      intervalErrors
    };
  }

  function averageIntervals(runs) {
    if (runs.length === 0) return [];
    const len = runs[0].length;
    const avg = new Array(len).fill(0);
    for (const run of runs) {
      for (let i = 0; i < len; i++) {
        avg[i] += run[i];
      }
    }
    return avg.map((total) => total / runs.length);
  }

  function isPrintableKey(event) {
    return event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
  }

  function handleKeyDown(event, timestampArray, onUpdate) {
    if (event.repeat) return;

    if (event.key === "Backspace") {
      if (timestampArray.length > 0) {
        timestampArray.pop();
      }
      return;
    }

    if (!isPrintableKey(event)) {
      return;
    }

    timestampArray.push(performance.now());
    if (onUpdate) onUpdate();
  }

  function handleInputSync(inputEl, timestampArray, onUpdate) {
    const len = inputEl.value.length;
    if (len === 0) {
      timestampArray.length = 0;
    } else if (timestampArray.length > len) {
      timestampArray.length = len;
    } else {
      while (timestampArray.length < len) {
        timestampArray.push(performance.now());
      }
    }
    if (onUpdate) onUpdate();
  }

  function blockClipboardAction(event, outputEl, defaultHint) {
    event.preventDefault();
    setFeedback(
      outputEl,
      "is-warning",
      "Clipboard Blocked",
      "Pasting or dropping text is disabled. Type the passphrase manually so keystroke timing can be measured."
    );
    setTimeout(() => {
      if (outputEl.classList.contains("is-warning") && defaultHint) {
        setFeedback(outputEl, "is-neutral", defaultHint.title, defaultHint.detail);
      }
    }, 3000);
  }

  function loadProfile() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_PROFILE);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.passphrase === "string" &&
        Array.isArray(parsed.intervals) &&
        parsed.intervals.length > 0
      ) {
        return parsed;
      }
    } catch {
      return null;
    }
    return null;
  }

  function saveProfile(profile) {
    state.profile = profile;
    localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(profile));
    renderProfileStatus();
  }

  function clearProfile() {
    state.profile = null;
    state.enrollRepetitions = [];
    state.enrollTimestamps = [];
    state.verifyTimestamps = [];
    state.lastAttempt = null;
    localStorage.removeItem(STORAGE_KEY_PROFILE);

    el.enrollTargetInput.readOnly = false;
    el.enrollTargetInput.value = "";
    el.enrollInput.value = "";
    el.verifyInput.value = "";
    updateEnrollProgressUI();
    renderProfileStatus();
    renderCadenceBars([]);
    updateTelemetry([], null);
    setFeedback(
      el.enrollOutput,
      "is-neutral",
      "Profile Reset",
      "Enter a passphrase above, then type it 3 times to capture your baseline rhythm."
    );
    switchMode("enroll");
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_HISTORY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, MAX_HISTORY_ITEMS) : [];
    } catch {
      return [];
    }
  }

  function addHistoryEntry(entry) {
    state.history = [entry, ...state.history].slice(0, MAX_HISTORY_ITEMS);
    localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(state.history));
    renderHistory();
  }

  function clearHistory() {
    state.history = [];
    localStorage.removeItem(STORAGE_KEY_HISTORY);
    renderHistory();
  }

  function switchMode(mode) {
    state.mode = mode;
    const isEnroll = mode === "enroll";

    el.tabEnroll.classList.toggle("is-active", isEnroll);
    el.tabEnroll.setAttribute("aria-pressed", String(isEnroll));
    el.tabVerify.classList.toggle("is-active", !isEnroll);
    el.tabVerify.setAttribute("aria-pressed", String(!isEnroll));

    el.enrollSection.hidden = !isEnroll;
    el.verifySection.hidden = isEnroll;

    if (isEnroll) {
      renderLiveEnrollPreview();
    } else {
      renderLiveVerifyPreview();
    }
  }

  function renderProfileStatus() {
    if (state.profile) {
      el.profileStatusBadge.textContent = `Profile Enrolled (${state.profile.passphrase.length} chars)`;
      el.profileStatusBadge.className = "status-pill status-ready";
      el.resetProfileBtn.hidden = false;
    } else {
      el.profileStatusBadge.textContent = "No Profile Enrolled";
      el.profileStatusBadge.className = "status-pill status-empty";
      el.resetProfileBtn.hidden = true;
    }
  }

  function updateEnrollProgressUI() {
    const count = state.enrollRepetitions.length;
    const currentStep = Math.min(count + 1, REQUIRED_REPETITIONS);
    el.enrollStepLabel.textContent =
      count >= REQUIRED_REPETITIONS
        ? "Enrollment Complete (3 of 3)"
        : `Repetition ${currentStep} of ${REQUIRED_REPETITIONS}`;
    el.enrollRepNum.textContent = String(currentStep);

    el.enrollDots.forEach((dot, idx) => {
      dot.classList.remove("is-current", "is-done");
      if (idx < count) {
        dot.classList.add("is-done");
      } else if (idx === count) {
        dot.classList.add("is-current");
      }
    });
  }

  function setFeedback(outputEl, stateClass, headline, detail) {
    outputEl.className = `feedback-box ${stateClass}`;
    outputEl.innerHTML = "";
    const h = document.createElement("div");
    h.className = "result-headline";
    h.textContent = headline;
    const d = document.createElement("div");
    d.className = "result-detail";
    d.textContent = detail;
    outputEl.append(h, d);
  }

  function formatChar(ch) {
    return ch === " " ? "␣" : ch;
  }

  function updateTelemetry(timestamps, scorePercent) {
    const intervals = getIntervals(timestamps);
    el.telemetryKeys.textContent = String(timestamps.length);
    el.telemetryIntervals.textContent = String(intervals.length);
    el.telemetryLastDelta.textContent =
      intervals.length > 0 ? `${Math.round(intervals[intervals.length - 1])} ms` : "—";
    el.telemetryScore.textContent =
      typeof scorePercent === "number" ? `${scorePercent.toFixed(1)}%` : "—";
  }

  function renderCadenceBars(actualIntervals, typedText = "", expectedIntervals = null) {
    const toleranceRatio = Number(el.toleranceSlider.value) / 100;
    const isNormalized = el.normalizedModeToggle.checked;

    const hasExpected = Array.isArray(expectedIntervals) && expectedIntervals.length > 0;
    const rowCount = hasExpected
      ? expectedIntervals.length
      : actualIntervals.length;

    if (rowCount === 0) {
      el.cadenceBars.innerHTML =
        '<p class="empty-state">Start typing to see live inter-key flight time bars.</p>';
      return;
    }

    const expectedCompare =
      hasExpected && isNormalized
        ? normalizeIntervals(expectedIntervals)
        : expectedIntervals;

    const actualCompare =
      hasExpected && isNormalized && actualIntervals.length === expectedIntervals.length
        ? normalizeIntervals(actualIntervals)
        : actualIntervals;

    const allValues = [
      ...(expectedIntervals || []),
      ...actualIntervals,
      250
    ];
    const maxMs = Math.max(...allValues, 1);

    const frag = document.createDocumentFragment();
    const labelSource =
      state.profile && state.mode === "verify"
        ? state.profile.passphrase
        : typedText;

    for (let i = 0; i < rowCount; i++) {
      const row = document.createElement("div");
      row.className = "cadence-row";

      const pair = document.createElement("span");
      pair.className = "cadence-pair";
      const c1 = labelSource[i] ? formatChar(labelSource[i]) : "•";
      const c2 = labelSource[i + 1] ? formatChar(labelSource[i + 1]) : "•";
      pair.textContent = `${c1} → ${c2}`;

      const track = document.createElement("div");
      track.className = "bar-track";

      const expMs = hasExpected ? expectedIntervals[i] : null;
      const actMs = i < actualIntervals.length ? actualIntervals[i] : null;

      if (expMs !== null) {
        const expBar = document.createElement("div");
        expBar.className = "bar-expected";
        expBar.style.width = `${Math.min(100, (expMs / maxMs) * 100)}%`;
        track.appendChild(expBar);
      }

      if (actMs !== null) {
        const actBar = document.createElement("div");
        actBar.className = "bar-actual";
        actBar.style.width = `${Math.min(100, (actMs / maxMs) * 100)}%`;

        if (hasExpected && expectedCompare && i < actualCompare.length) {
          const expVal = expectedCompare[i];
          const actVal = actualCompare[i];
          const err = Math.abs(actVal - expVal) / Math.max(expVal, 1e-6);

          if (err <= toleranceRatio) {
            actBar.classList.add("state-match");
          } else if (err <= toleranceRatio * 1.5) {
            actBar.classList.add("state-close");
          } else {
            actBar.classList.add("state-mismatch");
          }
        }
        track.appendChild(actBar);
      }

      const msLabel = document.createElement("span");
      msLabel.className = "cadence-ms";
      if (actMs !== null && expMs !== null) {
        msLabel.textContent = `${Math.round(actMs)}/${Math.round(expMs)}ms`;
      } else if (actMs !== null) {
        msLabel.textContent = `${Math.round(actMs)} ms`;
      } else if (expMs !== null) {
        msLabel.textContent = `—/${Math.round(expMs)}ms`;
      }

      row.append(pair, track, msLabel);
      frag.appendChild(row);
    }

    el.cadenceBars.innerHTML = "";
    el.cadenceBars.appendChild(frag);
  }

  function renderHistory() {
    if (state.history.length === 0) {
      el.historyContainer.innerHTML =
        '<p class="empty-state">No verification attempts recorded yet.</p>';
      el.clearHistoryBtn.hidden = true;
      return;
    }

    el.clearHistoryBtn.hidden = false;
    const frag = document.createDocumentFragment();

    for (const item of state.history) {
      const row = document.createElement("div");
      row.className = "history-item";

      const status = document.createElement("span");
      status.className = `history-status ${item.unlocked ? "is-unlocked" : "is-denied"}`;
      status.textContent = item.unlocked ? "UNLOCKED" : "DENIED";

      const reason = document.createElement("span");
      reason.textContent = item.summary;

      const meta = document.createElement("span");
      meta.className = "history-meta";
      meta.textContent = `${item.modeLabel} • Tol ${item.tolerance}%`;

      const time = document.createElement("span");
      time.className = "history-meta";
      time.textContent = item.time;

      row.append(status, reason, meta, time);
      frag.appendChild(row);
    }

    el.historyContainer.innerHTML = "";
    el.historyContainer.appendChild(frag);
  }

  function renderLiveEnrollPreview() {
    const intervals = getIntervals(state.enrollTimestamps);
    const baseline =
      state.enrollRepetitions.length > 0
        ? averageIntervals(state.enrollRepetitions)
        : null;
    renderCadenceBars(intervals, el.enrollInput.value, baseline);
    updateTelemetry(state.enrollTimestamps, null);
  }

  function handleEnrollSubmit(event) {
    event.preventDefault();

    const target = el.enrollTargetInput.value;
    const typed = el.enrollInput.value;

    if (target.length < 4) {
      setFeedback(
        el.enrollOutput,
        "is-denied",
        "Passphrase Too Short",
        "Please enter a passphrase of at least 4 characters."
      );
      el.enrollTargetInput.focus();
      return;
    }

    if (typed !== target) {
      setFeedback(
        el.enrollOutput,
        "is-denied",
        "Passphrase Mismatch",
        "Typed passphrase does not match the target passphrase. Repetition cleared."
      );
      state.enrollTimestamps = [];
      el.enrollInput.value = "";
      renderLiveEnrollPreview();
      el.enrollInput.focus();
      return;
    }

    if (state.enrollTimestamps.length !== typed.length) {
      setFeedback(
        el.enrollOutput,
        "is-warning",
        "Timing Sync Reset",
        "Keystroke count did not match text length. Please re-type this repetition cleanly."
      );
      state.enrollTimestamps = [];
      el.enrollInput.value = "";
      renderLiveEnrollPreview();
      return;
    }

    const intervals = getIntervals(state.enrollTimestamps);
    state.enrollRepetitions.push(intervals);
    el.enrollTargetInput.readOnly = true;

    const doneCount = state.enrollRepetitions.length;
    state.enrollTimestamps = [];
    el.enrollInput.value = "";
    updateEnrollProgressUI();

    if (doneCount < REQUIRED_REPETITIONS) {
      setFeedback(
        el.enrollOutput,
        "is-neutral",
        `Repetition ${doneCount} of ${REQUIRED_REPETITIONS} Recorded`,
        `Type the passphrase ${REQUIRED_REPETITIONS - doneCount} more time(s) at your natural pace.`
      );
      renderLiveEnrollPreview();
      el.enrollInput.focus();
      return;
    }

    const avgProfile = averageIntervals(state.enrollRepetitions);
    saveProfile({
      passphrase: target,
      intervals: avgProfile,
      createdAt: new Date().toISOString()
    });

    setFeedback(
      el.enrollOutput,
      "is-unlocked",
      "Enrollment Complete!",
      `Saved ${avgProfile.length} averaged inter-key intervals for "${target}" to localStorage. Switch to Unlock Mode to test it.`
    );

    renderCadenceBars([], target, avgProfile);
    updateTelemetry([], null);
  }

  function renderLiveVerifyPreview() {
    const intervals = getIntervals(state.verifyTimestamps);
    const expected = state.profile ? state.profile.intervals : null;

    let liveScore = null;
    if (expected && intervals.length > 0) {
      const isNormalized = el.normalizedModeToggle.checked;
      const expSlice = expected.slice(0, intervals.length);
      const expComp = isNormalized ? normalizeIntervals(expSlice) : expSlice;
      const actComp = isNormalized ? normalizeIntervals(intervals) : intervals;
      liveScore = scoreIntervals(expComp, actComp).overallScore;
    }

    renderCadenceBars(intervals, el.verifyInput.value, expected);
    updateTelemetry(state.verifyTimestamps, liveScore);
  }

  function evaluateAttempt(typed, actualIntervals, recordHistory = true) {
    if (!state.profile) {
      setFeedback(
        el.verifyOutput,
        "is-warning",
        "No Profile Enrolled",
        "Please complete Enrollment Mode (3 repetitions) before verifying."
      );
      return;
    }

    const tolerance = Number(el.toleranceSlider.value);
    const requiredScore = 100 - tolerance;
    const isNormalized = el.normalizedModeToggle.checked;
    const modeLabel = isNormalized ? "Normalized" : "Strict ms";

    if (typed !== state.profile.passphrase) {
      setFeedback(
        el.verifyOutput,
        "is-denied",
        "Access Denied — Incorrect Passphrase",
        "The typed text does not match the enrolled passphrase."
      );
      if (recordHistory) {
        addHistoryEntry({
          unlocked: false,
          summary: "Wrong passphrase (0.0%)",
          modeLabel,
          tolerance,
          time: new Date().toLocaleTimeString()
        });
      }
      return;
    }

    const expected = state.profile.intervals;
    const expCompare = isNormalized ? normalizeIntervals(expected) : expected;
    const actCompare = isNormalized
      ? normalizeIntervals(actualIntervals)
      : actualIntervals;

    const { overallScore } = scoreIntervals(expCompare, actCompare);
    const unlocked = overallScore >= requiredScore;

    updateTelemetry(

      [0, ...actualIntervals],
      overallScore
    );
    renderCadenceBars(actualIntervals, typed, expected);

    if (unlocked) {
      setFeedback(
        el.verifyOutput,
        "is-unlocked",
        `Access Granted — ${overallScore.toFixed(1)}% Rhythm Match`,
        `Verified in ${modeLabel} (${overallScore.toFixed(1)}% >= ${requiredScore}% required).`
      );
    } else {
      setFeedback(
        el.verifyOutput,
        "is-denied",
        `Access Denied — ${overallScore.toFixed(1)}% Rhythm Match`,
        `Passphrase matched, but cadence was below the ${requiredScore}% threshold (${tolerance}% tolerance).`
      );
    }

    if (recordHistory) {
      addHistoryEntry({
        unlocked,
        summary: `${overallScore.toFixed(1)}% match (req ${requiredScore}%)`,
        modeLabel,
        tolerance,
        time: new Date().toLocaleTimeString()
      });
    }
  }

  function handleVerifySubmit(event) {
    event.preventDefault();
    const typed = el.verifyInput.value;
    const actualIntervals = getIntervals(state.verifyTimestamps);

    state.lastAttempt = {
      typed,
      intervals: actualIntervals
    };

    evaluateAttempt(typed, actualIntervals, true);

    state.verifyTimestamps = [];
    el.verifyInput.value = "";
  }

  el.tabEnroll.addEventListener("click", () => switchMode("enroll"));
  el.tabVerify.addEventListener("click", () => switchMode("verify"));
  el.resetProfileBtn.addEventListener("click", clearProfile);
  el.clearHistoryBtn.addEventListener("click", clearHistory);

  el.enrollInput.addEventListener("keydown", (e) => {
    handleKeyDown(e, state.enrollTimestamps, renderLiveEnrollPreview);
  });
  el.enrollInput.addEventListener("input", () => {
    handleInputSync(el.enrollInput, state.enrollTimestamps, renderLiveEnrollPreview);
  });
  el.enrollInput.addEventListener("paste", (e) => {
    blockClipboardAction(e, el.enrollOutput, {
      title: "Ready",
      detail: "Continue typing your passphrase manually."
    });
  });
  el.enrollInput.addEventListener("drop", (e) => {
    blockClipboardAction(e, el.enrollOutput);
  });

  el.enrollClearBtn.addEventListener("click", () => {
    state.enrollTimestamps = [];
    el.enrollInput.value = "";
    renderLiveEnrollPreview();
    el.enrollInput.focus();
  });
  el.enrollForm.addEventListener("submit", handleEnrollSubmit);

  el.verifyInput.addEventListener("keydown", (e) => {
    handleKeyDown(e, state.verifyTimestamps, renderLiveVerifyPreview);
  });
  el.verifyInput.addEventListener("input", () => {
    handleInputSync(el.verifyInput, state.verifyTimestamps, renderLiveVerifyPreview);
  });
  el.verifyInput.addEventListener("paste", (e) => {
    blockClipboardAction(e, el.verifyOutput, {
      title: "Ready to verify",
      detail: "Type your passphrase and press Enter."
    });
  });
  el.verifyInput.addEventListener("drop", (e) => {
    blockClipboardAction(e, el.verifyOutput);
  });

  el.verifyClearBtn.addEventListener("click", () => {
    state.verifyTimestamps = [];
    state.lastAttempt = null;
    el.verifyInput.value = "";
    renderLiveVerifyPreview();
    setFeedback(
      el.verifyOutput,
      "is-neutral",
      "Ready to verify",
      "Type your passphrase and press Enter."
    );
    el.verifyInput.focus();
  });
  el.verifyForm.addEventListener("submit", handleVerifySubmit);

  function updateScoringControls() {
    const tol = Number(el.toleranceSlider.value);
    el.toleranceValue.textContent = `${tol}%`;
    el.requiredScoreLabel.textContent = `${100 - tol}%`;
    el.scoringModeText.textContent = el.normalizedModeToggle.checked
      ? "Normalized Rhythm Mode"
      : "Strict Millisecond Mode";

    if (state.lastAttempt && state.mode === "verify") {
      evaluateAttempt(state.lastAttempt.typed, state.lastAttempt.intervals, false);
    } else if (state.mode === "verify") {
      renderLiveVerifyPreview();
    }
  }

  el.toleranceSlider.addEventListener("input", updateScoringControls);
  el.normalizedModeToggle.addEventListener("change", updateScoringControls);

  renderProfileStatus();
  updateEnrollProgressUI();
  updateScoringControls();
  renderHistory();

  if (state.profile) {
    renderCadenceBars([], state.profile.passphrase, state.profile.intervals);
  }
})();
