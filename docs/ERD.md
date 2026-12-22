# Foundation ERD
Only these entities are created by the current migration. Relationships are conceptual; see SQL for exact nullable/cardinality details.
```mermaid
erDiagram
 COMPANIES ||--|| INSTITUTION_PROFILES : configures
 COMPANIES ||--o{ BRANCHES : contains
 COMPANIES ||--o{ USERS : employs
 COMPANIES ||--o{ CUSTOMERS : serves
 BRANCHES ||--o{ USERS : assigns
 BRANCHES ||--o{ CUSTOMERS : serves
 USERS ||--o{ USER_ROLES : has
 ROLES ||--o{ USER_ROLES : grants
 ROLES ||--o{ ROLE_PERMISSIONS : includes
 PERMISSIONS ||--o{ ROLE_PERMISSIONS : defines
```
Loan, deposit, payment, accounting and field entities are planned only. A complete ERD and migration set must be designed and reviewed before implementing those modules.
