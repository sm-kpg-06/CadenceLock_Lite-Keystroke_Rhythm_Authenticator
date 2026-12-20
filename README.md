# CadenceLock (Lite) — Keystroke Rhythm Authenticator

A biometric-style keystroke dynamics authenticator built with **Pure Vanilla HTML5, CSS3, and ES6+ JavaScript** (zero frameworks or third-party libraries). It verifies users not only by what passphrase they type, but by the high-resolution timing rhythm (`performance.now()`) between their keystrokes.

## Features

- **Enrollment Mode**: Records 3 consecutive repetitions of a custom passphrase, computes averaged inter-key flight times via `getIntervals()`, and persists the rhythm profile in `localStorage`.
- **Unlock / Verification Mode**: Compares live typing against the enrolled profile and grants or denies access using a configurable **Timing Tolerance** slider.
- **Live Visual Cadence Bar**: Displays expected baseline vs. actual flight times per character transition in real time.
- **Strict Input Hygiene**:
  - Blocks `paste` and `drop` on both enrollment and verification inputs.
  - Ignores held-down key repeats (`event.repeat`).
  - Ignores non-printable modifier keys (`Shift`, `Control`, `Alt`, `Meta`, etc.).
  - Pops/syncs timing entries cleanly on `Backspace` and input clearing.
- **Normalized Rhythm Mode vs. Strict Millisecond Mode**: Toggle between raw millisecond comparison and mean-normalized relative cadence comparison.
- **Attempt History Log**: Persists the last 5 unlock attempts with match percentage, mode, and tolerance in `localStorage`.

## How the Similarity Algorithm Works

1. **Interval Extraction (`getIntervals` in `app.js`)**:
   Raw `performance.now()` timestamps `[t_0, t_1, ..., t_n]` are converted into inter-key flight times:
   ```js
   deltas[i] = timestamps[i + 1] - timestamps[i]
   ```
2. **Optional Normalization (`normalizeIntervals` in `app.js`)**:
   In **Normalized Rhythm Mode**, each interval is divided by the mean interval of that attempt so overall typing speed differences do not penalize a consistent rhythm.
3. **Deterministic Scoring (`scoreIntervals` in `app.js`)**:
   For each transition `i`:
   ```js
   const error = Math.abs(actual[i] - expected[i]) / Math.max(expected[i], 1e-6);
   const score = Math.max(0, 1 - error);
   ```
   The overall similarity percentage is `(sum(score) / len) * 100`.
4. **Access Decision (`evaluateAttempt` in `app.js`)**:
   Access is granted when the typed string matches `profile.passphrase` **and** `overallScore >= (100 - tolerance)`.

---

## README Questions

### Question 01
> *If I type 5 letters, hit Backspace twice, and then hold Shift for a capital letter, how does your keydown handler keep the timestamps synced with the actual text? Show me where you handle that in your code.*

In `app.js`, `handleKeyDown` and `handleInputSync` work together to keep `timestampArray` strictly 1:1 with `input.value.length`:

1. **Typing 5 letters**: Each printable key passes `isPrintableKey(event)` (`event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey`), pushing 5 `performance.now()` timestamps.
2. **Hitting `Backspace` twice**: `handleKeyDown` checks `if (event.key === "Backspace")` and calls `timestampArray.pop()` each time, reducing the array from 5 entries to 3. In addition, `handleInputSync` (bound to the `input` event) trims `timestampArray.length = inputEl.value.length` if a selection or `Ctrl/Cmd+A + Backspace` deleted multiple characters at once.
3. **Holding `Shift` for a capital letter**:
   - Holding `Shift` fires `keydown` with `event.key === "Shift"` (`event.key.length === 5`, not `1`), so `isPrintableKey(event)` returns `false` and `Shift` is ignored.
   - Any held-down auto-repeat events are also dropped immediately by `if (event.repeat) return;`.
   - When the capital letter itself is pressed, `event.key.length === 1` is `true`, so exactly one timestamp is pushed, keeping `timestampArray.length === 4` matching the 4 characters in the input.

Relevant code in `app.js`:
```js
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
```

### Question 02
> *Open your scoring function. If the saved gap between two keys is 200ms and I type it in 300ms, what exact score does your code give me, and what changes when I drag the tolerance slider?*

In `scoreIntervals(expected, actual)` (`app.js`):
```js
const denom = Math.max(expected[i], 1e-6);
const error = Math.abs(actual[i] - expected[i]) / denom;
const score = Math.max(0, 1 - error);
```
With `expected[i] = 200` and `actual[i] = 300`:
- `error = Math.abs(300 - 200) / 200 = 100 / 200 = 0.5`
- `score = Math.max(0, 1 - 0.5) = 0.5`
- Converted to percentage: **`50.0%`**.

When you drag the **Timing Tolerance** slider (`toleranceSlider`, range `10%` to `70%`, default `30%`):
1. **Required Unlock Threshold (`evaluateAttempt`)**: `requiredScore = 100 - tolerance`.
   - At the default `30%` tolerance, `requiredScore = 70%`, so a `50.0%` score is **Denied**.
   - Dragging the slider to `50%` or higher lowers `requiredScore` to `50%` or less, flipping the same `50.0%` attempt to **Access Granted** (live re-evaluated via `updateScoringControls()`).
2. **Per-Bar Visual State (`renderCadenceBars`)**: Each bar compares `err` (`0.5`) against `toleranceRatio` (`tolerance / 100`):
   - `err <= toleranceRatio` → green (`state-match`)
   - `err <= toleranceRatio * 1.5` → amber (`state-close`)
   - `err > toleranceRatio * 1.5` → red (`state-mismatch`)

---

## Running Locally

Open `index.html` directly in any modern browser, or serve the repository root locally:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000/`.

## Project Structure

```text
.
├── index.html          # Enrollment & Unlock UI, cadence bar, tolerance slider & history
├── styles.css          # Dark-mode biometric UI & match/close/mismatch bar states
├── app.js              # Keystroke timing capture, normalization, scoring & localStorage
└── README.md           # Algorithm overview, Q&A & demo media
```

## Demo Screen Recordings

https://github.com/user-attachments/assets/a0d37037-580b-41d1-a25d-254fe93b238b

https://github.com/user-attachments/assets/ecfef8c0-9f66-477f-a637-fe6adc36ba63

https://github.com/user-attachments/assets/74b3fe32-be82-4361-aafc-da11616e9cd3

https://github.com/user-attachments/assets/48f0bbff-2afb-48bb-9496-f30ca11223ca
