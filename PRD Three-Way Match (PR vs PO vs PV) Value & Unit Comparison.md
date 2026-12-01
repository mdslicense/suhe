# PRD: Three-Way Match (PR vs PO vs PV) Value & Unit Comparison

Dec 1, 2026 · @Bryan

## Overview

This product automatically checks that the value and unit of every line item agree across the Purchase Request (PR), Purchase Order (PO) and Payment Voucher (PV), and reports every difference before payment is released.

**Problem.** PR, PO and PV currently exist as Excel and PDF files. Finance and Procurement compare them by hand, which is slow, misses errors, and lets overpayments or wrong-unit payments (e.g. 10 boxes ordered, 10 pieces paid) reach the supplier.

**Goal.** Produce a scheduled exceptions report and dashboard that flags any value or unit mismatch across the three documents, using exact matching.

**In scope:** extracting line data from Excel and PDF files, linking PR → PO → PV, comparing quantity, unit of measure (UoM), unit price and line value, and reporting exceptions.

**Out of scope:** approving or blocking payments, editing source documents, tolerance bands, and system integrations beyond file intake (a later phase).

| Success metric | Target |
| --- | --- |
| Documents compared automatically | 100% of PVs in each run |
| Extraction accuracy on key fields (qty, UoM, price, value) | ≥ 98% on a sample of 200 lines |
| Manual comparison effort | Reduced by ≥ 80% |
| Mismatches caught before payment | ≥ 95% of seeded test errors |

## Users and use cases

Accounts Payable and Procurement are the primary users; Finance management and Internal Audit consume the results.

| User | Need | Use case |
| --- | --- | --- |
| AP officer | Know which PVs are safe to pay | Review the exceptions list before each payment run |
| Procurement | Confirm what was ordered matches what was requested | Investigate PR vs PO differences and correct the PO or PR |
| Finance manager | See error trends by supplier and category | Open the dashboard at month-end close |
| Internal Audit | Evidence of control operating | Export the exceptions log for a period |

## Inputs

The system reads PR, PO and PV files dropped into a shared intake folder and extracts one row per line item.

| Field | PR | PO | PV |
| --- | --- | --- | --- |
| Document number | PR no. | PO no. | PV no. |
| Link to prior document | none | PR no. | PO no. |
| Supplier | optional | required | required |
| Item code / description | required | required | required |
| Quantity | required | required | required |
| Unit of measure (UoM) | required | required | required |
| Unit price | optional | required | required |
| Line value | optional | required | required |
| Currency | optional | required | required |
| Document date | required | required | required |

**File handling.** Excel files are read by column header mapping. PDFs with a text layer are parsed directly; scanned PDFs go through OCR. Each extracted field carries a confidence score, and low-confidence fields are sent to a manual review queue instead of being silently compared.

**Folder convention.** Files are named or filed by document type (PR, PO, PV) so the system knows how to parse them.

## Functional requirements

The system matches each PV line back to its PO line and PR line, then flags any difference in quantity, UoM, unit price or line value using exact comparison.

**Matching steps**

1. Ingest new files and extract line items; send low-confidence fields to manual review.
2. Link documents: PV → PO by the PO number on the PV, PO → PR by the PR number on the PO.
3. Match lines within a linked set by item code (fall back to description if no code).
4. Normalize before comparing: trim spaces, standardize UoM aliases (e.g. PCS = pc = piece), and keep currency as stated.
5. Compare each field across PR, PO and PV and assign a result per line.
6. Write the results to the exceptions log and refresh the dashboard.

| ID | Requirement | Rule |
| --- | --- | --- |
| FR-1 | Quantity check | PR qty = PO qty = PV qty, exact |
| FR-2 | Unit check | PR UoM = PO UoM = PV UoM after alias normalization; a different UoM is always an exception, even if the numbers match |
| FR-3 | Unit price check | PO price = PV price, exact; PR price compared when present |
| FR-4 | Value check | Line value = qty × unit price, and PR = PO = PV line value, exact to the currency's decimal places |
| FR-5 | Currency check | Currency must be the same on all three documents |
| FR-6 | Missing link | A PV with no PO, or a PO with no PR, is reported as an exception |
| FR-7 | Missing line | A line present in one document but not the others is reported |
| FR-8 | Duplicate | The same PO line paid on more than one PV is reported |
| FR-9 | Traceability | Each exception shows the source file, page or row, and extracted values side by side |

**Exception types:** Quantity mismatch, UoM mismatch, Price mismatch, Value mismatch, Currency mismatch, Missing PR/PO/PV, Missing line, Duplicate payment, Extraction needs review.

## Outputs

Each run produces an exceptions report and a dashboard, refreshed daily and on demand.

**Exceptions report (Excel export and on-screen).** One row per line with an exception:

| Column | Content |
| --- | --- |
| PR / PO / PV no. | The linked document numbers |
| Supplier, item | Who and what |
| Exception type | From the list in the requirements |
| PR, PO, PV values | Qty, UoM, unit price, line value side by side |
| Difference | Value gap in currency; unit difference stated in words |
| Source | File name and page or row for each document |
| Status | Open, Under review, Resolved (set by the user) |

**Dashboard.** Match rate (% of lines fully matched), exception count by type, by supplier and by category, value at risk (sum of value differences), ageing of open exceptions, and a count of items waiting in the manual review queue.

**Alerts.** A daily email summary to AP and Procurement listing new exceptions since the last run.

## Non-functional requirements, risks and rollout

**Non-functional requirements**

- Performance: process 1,000 documents in under 30 minutes.
- Auditability: keep every run, input file and result for at least 7 years (confirm retention policy).
- Security: access limited to AP, Procurement, Finance and Audit; supplier and price data is confidential.
- Reliability: a failed file never stops the batch; it is logged and retried.

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Poor scans or inconsistent PDF layouts cause wrong extraction | False or missed exceptions | Confidence scores, manual review queue, per-supplier templates |
| UoM written differently (box, bx, carton) | False UoM mismatches | Maintained UoM alias table owned by Procurement |
| Exact matching flags harmless rounding | Alert fatigue | Track rounding cases; propose a tolerance rule in a later phase |
| Documents arrive late or incomplete | Missing-link noise | Hold PVs until the PO is on file, report as pending, not error |

**Rollout**

1. Weeks 1–2: collect 200 sample PR/PO/PV sets and define field mappings.
2. Weeks 3–6: build extraction, matching and the exceptions report.
3. Weeks 7–8: pilot on one category and compare against manual checks.
4. Week 9 onward: expand to all categories and add the dashboard and daily email.

**Open questions**

- [x] Is there a PR → PO line reference, or must lines be matched by item code and description? yes should be matched
- [x] Are partial deliveries and partial payments expected (PV qty below PO qty)? Exact match would flag them. yes
- [x] Which currencies are used, and are PR values estimates in a different currency? same
- [x] Where do the files live today, and who owns the intake folder? folder
- [x] Who resolves exceptions, and within what time? me and every monday
