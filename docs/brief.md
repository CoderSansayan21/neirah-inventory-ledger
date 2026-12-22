NEIRAH TECH SOLUTION  /  TECHNICAL RECRUITMENT
Neirah Tech Solution  •  Candidate assessment  |  1
CANDIDATE TASK BRIEF  |  SE-05 / SOFTWARE ENGINEERING
Inventory And Stock Movement Ledger
Individual assessment  |  5 calendar days  |  Suggested effort: 12–16 hours
1. Project background and objective
A multi-location retailer needs reliable stock counts for receipts, issues and transfers. Staff should never 
be able to create negative inventory.
Develop a working, independently demonstrable prototype that implements the workflows below. Your 
submission must show the normal business process, enforce the stated restrictions, and recover safely 
when an operation fails.
2. Functional requirements and user workflows
2.1  Warehouse and catalogue
Create a catalogue with unique SKU, product name and unit; maintain two warehouse records. Display 
each warehouse's current stock by product, search by SKU and flag low stock using a documented 
threshold. Opening stock must be represented by a seeded opening movement or explicitly documented 
starting balance, not unexplained numbers.
2.2  Receiving and issuing
Create separate receive and issue forms with warehouse, product, quantity, reference and reason. 
Validate positive whole quantities and sufficient stock for an issue. The server calculates the new balance 
and writes the movement and balance in one transaction. A failed movement must not alter stock or 
leave a partial ledger entry.
2.3  Transfer and adjustments
Transfer stock between distinct warehouses as a single atomic operation: decrease source and increase 
destination by equal quantity. Managers may make a reasoned adjustment or a compensating reversal, 
never edit historical ledger entries. Give requests a stable ID so duplicate clicks or timeout retries cannot 
post the same movement twice.
2.4  Reconciliation and history
Show a movement log with actor, timestamp, action, signed quantity and reference. Filter by product, 
warehouse and date; export the displayed balances. Reconcile each warehouse opening balance plus 
signed movements to the current balance. Demonstrate competing issue requests when only one can 
succeed and verify the rejected request has no ledger effect.

NEIRAH TECH SOLUTION  /  TECHNICAL RECRUITMENT
Neirah Tech Solution  •  Candidate assessment  |  2
SE-05 / SOFTWARE ENGINEERING  |  TECHNICAL SPECIFICATION
Implementation requirements
3. Mandatory implementation scope
01. Implement products/SKUs, warehouses and opening stock via ledger movements; use integer 
quantities and unique SKU identifiers.
02. Implement receive, issue and transfer actions with reasons, reference numbers and authenticated 
actor.
03. Use an append-only movement ledger and atomic balance updates; prevent negative stock and 
duplicate requests.
04. Provide current stock and low-stock views by location with filters, pagination and CSV export.
05. Implement adjustment as a new compensating movement (not deletion of history); restrict 
adjustment to managers.
4. Technical design and business rules
Required data / configuration model: Product, Warehouse, StockBalance, Movement, MovementLine; 
SKU, quantity, from/to locations, reason, reference, request ID, actor and timestamps.
Permissions and ownership: Staff receives/issues/transfers; manager makes adjustments with reason. 
Read-only users view balances and exports. No actor may edit a committed ledger entry.
Interface / endpoint contract: POST /movements/receive; POST /movements/issue; POST 
/movements/transfer; POST /movements/adjust; GET /stock?warehouse=&sku=; GET /movements.
Validation and business rules: All quantities positive integers for standard actions; adjustment direction 
explicit. One transaction updates both transfer sides; balance must never go below zero. Use stable 
request IDs and reject changed payload reuse.

NEIRAH TECH SOLUTION  /  TECHNICAL RECRUITMENT
Neirah Tech Solution  •  Candidate assessment  |  3
SE-05 / SOFTWARE ENGINEERING  |  VERIFICATION
Testing and acceptance criteria
5. Test data and demonstration setup
Two warehouses, 5 SKUs, initial stock 10 at A and 3 at B for one SKU; transfer 4, issue 2, then simulate two 
competing issues of 3 at A.
Provide seed data or fixtures and instructions to reset the demonstration environment. Make the stated 
failure conditions reproducible rather than relying on chance.
6. Mandatory acceptance criteria
01. A transfer decreases source and increases destination by the same amount or changes neither.
02. Concurrent issues that exceed available stock cannot both succeed.
03. Repeated movement ID returns the original result without double-counting.
04. CSV balances reconcile to the movement history; unauthorized adjustment is refused.
7. End-to-end demonstration
Verify transfer conservation and ledger reconciliation, failed issue leaves no movement, retry does not 
duplicate. Test unauthorized manager adjustment and export totals.
For mutation tests, verify the response and persisted database state before and after the operation. For 
concurrency tests, use two independent requests or sessions; verify the rejected request leaves no partial 
change. Test authorization through the API as well as the UI.
8. Test evidence format
For each acceptance criterion, record the test ID, preconditions, action/input, expected result, actual 
result and pass/fail. Include commands for automated tests, and explain any manual-only checks. Failed 
or unfinished tests must be reported.

NEIRAH TECH SOLUTION  /  TECHNICAL RECRUITMENT
Neirah Tech Solution  •  Candidate assessment  |  4
SE-05 / SOFTWARE ENGINEERING  |  CANDIDATE INSTRUCTIONS
Submission and evaluation
9. Technology and assessment boundaries
React/Next.js or equivalent frontend; Node.js/NestJS, Spring Boot, Django/FastAPI or equivalent backend; 
PostgreSQL/MySQL recommended. Justify alternatives.
Use fictional data and your own code repository. A local runnable solution is sufficient; no paid service, 
live client access or real customer information is required. Prioritize a complete core workflow over extra 
features.
10. Submission deliverables
Submit a Git repository link with setup instructions, dependency versions, sample credentials, seed or 
fixture data, assumptions, known limitations, and instructions for running tests. Include a 3-5 minute 
screen-recorded demonstration of the main workflow and at least one failure scenario.
Task-specific evidence: Ledger reconciliation example, transaction strategy, ER diagram and race-condition 
test.
Include an entity relationship diagram, a short permission matrix, API documentation with example 
requests/responses, database migrations/seed commands, and a requirement-to-test mapping.
11. Assessment criteria
Criterion Marks
Functional correctness and business rules 30
Architecture, data model and API design 20
Security, validation and edge cases 20
Testing and code maintainability 20
Documentation and demonstration 10
Total 100
12. Review and demonstration conditions
Be ready to explain design choices, demonstrate a fresh setup, and make a small change during the 
interview. Disclose AI/tool assistance and verify generated code. Do not commit secrets. Incomplete items 
should be documented rather than hidden.