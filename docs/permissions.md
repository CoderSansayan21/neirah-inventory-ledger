# Permission matrix

`MANAGER` includes the STAFF mutation permissions, as required by the project instructions. All permissions are enforced by API guards; the UI only hides/disables unavailable actions as a usability measure.

| Capability | STAFF | MANAGER | VIEWER |
|---|---:|---:|---:|
| Sign in and receive JWT | Yes | Yes | Yes |
| View current stock | Yes | Yes | Yes |
| Search/filter stock | Yes | Yes | Yes |
| View low-stock flags | Yes | Yes | Yes |
| View movement history | Yes | Yes | Yes |
| Export displayed balances | Yes | Yes | Yes |
| Receive stock | Yes | Yes | No |
| Issue stock | Yes | Yes | No |
| Transfer stock | Yes | Yes | No |
| Create adjustment | No | Yes | No |
| Create compensating reversal | No | Yes | No |
| Edit/delete a movement | No | No | No |
| Edit stock balance directly | No | No | No |
| Create products | No | Yes | No |
| Read catalogue/warehouses | Yes | Yes | Yes |

## Authorization rules

- A valid JWT identifies the actor; the API role guard checks the required role on every protected route.
- A viewer can read and export but cannot invoke any stock mutation.
- A staff user can receive, issue and transfer but cannot adjust or reverse.
- A manager can perform staff actions and manager-only adjustments/reversals.
- `POST /movements/receive`, `POST /movements/issue` and `POST /movements/transfer` enforce `STAFF` or `MANAGER` at the API guard; `VIEWER` receives HTTP 403 and unauthenticated callers receive HTTP 401.
- Movement actors are taken from the verified JWT subject. `actorId` and `role` are not accepted as movement request fields.
- `POST /movements/adjust` is MANAGER-only. A supplied `reversalOfMovementId` creates a full `REVERSAL` movement through the same manager-only endpoint; STAFF and VIEWER receive HTTP 403.
- `GET /stock`, `GET /movements`, `GET /stock/export` and `GET /stock/reconciliation` are authenticated read endpoints available to STAFF, MANAGER and VIEWER.
- No role can update or delete a committed movement. Corrections are new compensating movements.
- API authorization is tested independently from UI visibility.
