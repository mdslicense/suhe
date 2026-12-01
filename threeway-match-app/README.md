# Three-Way Match (PR vs PO vs PV)

Checks that every line on a Payment Voucher agrees with its Purchase Order and Purchase Request:
quantity, unit of measure, unit price, line value and currency, using **exact** matching.
Built from `../PRD Three-Way Match (PR vs PO vs PV) Value & Unit Comparison.md`.

## Start it
Double-click **`Start Three-Way Match.bat`**. It opens `http://localhost:8765` in your browser
(served only to this PC). Keep the black window open while you work; close it to stop.

Everything runs inside the browser: files are not uploaded anywhere, and results are saved in this
browser on this PC. The libraries (Excel, PDF, OCR, charts) load from the internet, so the first
start needs a connection.

## Weekly routine
1. **Upload** — drop the new PR, PO and PV files (Excel or PDF, scans included), or choose the intake
   folder. The document type comes from a `PR` / `PO` / `PV` sub-folder, the file name, or the title.
   Sending the same document number again replaces the older copy.
2. **Review queue** — scanned values the OCR is unsure about, and lines with no document number, wait here
   and are *not compared* until you check them. Correct the highlighted fields and press *Confirm and compare*.
3. **Exceptions** — every difference, with PR / PO / PV values side by side and the source file and
   row/page. Set the status (Open, Under review, Resolved) and add a note. These stay saved.
4. **Monday** — the Dashboard shows exceptions still open from before this Monday, ageing, value at risk,
   and counts by type, supplier and category.
5. **Email** — *Email summary (Outlook)* opens a new Outlook message with the exceptions that are new since
   the last summary. After sending, press *Mark summary sent*. *Export Excel* saves the log
   (set Status to *All* and a date range for an audit export).

## Rules (PRD FR-1 to FR-9)
| Exception | When |
|---|---|
| Quantity mismatch | PR, PO and PV quantities are not exactly equal (partial payments included) |
| UoM mismatch | units differ after the alias table (10 BOX ordered, 10 PCS paid) |
| Price mismatch | PO and PV unit price differ; PR price is checked only when present |
| Value mismatch | qty × price ≠ line value on a document, or line values differ between documents, at the currency's decimals |
| Currency mismatch | currencies differ |
| Missing PO / Missing PR | PV has no PO, or PO has no PR; marked *pending* while the referenced document is not on file yet |
| Missing line | a line on one document is not on the other (matched by item code, then by description) |
| Duplicate payment | the same PO line appears on more than one PV |
| Extraction needs review | low OCR confidence, or a missing document number |

PR ↔ PO is checked once per PO line and PO ↔ PV once per PV line, so a difference is never reported twice.
Match rate = PV lines with no exception on the PV, its PO line or its PR line ÷ all PV lines.

## Settings
- **UoM alias table** — e.g. `PCS: pcs, pc, piece`. Owned by Procurement.
- **Item categories** — `ITEM CODE, Category` for the dashboard when files have no category column.
- **Currency decimals** — `IDR=2`.
- **OCR confidence threshold** — default 80%. OCR values are also accepted when independently confirmed
  (unit is in the alias table; qty × price equals the line value exactly).

## Number formats
`1,234.56`, `1.234,56`, `Rp 1.500.000`, `(12.00)` are all read. A single separator followed by exactly
three digits (`52,000`, `5.000`) is read as thousands.

## Files
`index.html` app · `tests.html` automated checks (open at `http://localhost:8765/tests.html`) ·
`js/match.js` comparison rules · `js/extract-*.js` Excel/PDF/OCR reading · `js/config.js` defaults.

## Not in this version
Scheduled daily run and automatic email sending (a browser app cannot run unattended), payment blocking,
tolerance bands, ERP integration.
