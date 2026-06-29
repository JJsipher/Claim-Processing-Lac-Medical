# Demo Accounts

These demo accounts are intended for testing the configurable claim flow.

Shared password for all demo accounts:

```text
DemoClaims123!
```

| Department | Manager / Approver | Employee |
| --- | --- | --- |
| Sales | `sales.manager.demo@lacmedical.test` | `sales.employee.demo@lacmedical.test` |
| Project | `project.manager.demo@lacmedical.test` | `project.employee.demo@lacmedical.test` |
| Equipment Service | `equipment-service.manager.demo@lacmedical.test` | `equipment-service.employee.demo@lacmedical.test` |
| Healthcare IT Service | `healthcare-it-service.manager.demo@lacmedical.test` | `healthcare-it-service.employee.demo@lacmedical.test` |
| HR & Admin | `hr-and-admin.manager.demo@lacmedical.test` | `hr-and-admin.employee.demo@lacmedical.test` |
| Finance | `finance.manager.demo@lacmedical.test` | `finance.employee.demo@lacmedical.test` |
| Procurement | `procurement.manager.demo@lacmedical.test` | `procurement.employee.demo@lacmedical.test` |
| Logistic | `logistic.manager.demo@lacmedical.test` | `logistic.employee.demo@lacmedical.test` |
| Sales Support | `sales-support.manager.demo@lacmedical.test` | `sales-support.employee.demo@lacmedical.test` |
| Admin & Management | `admin-and-management.manager.demo@lacmedical.test` | `admin-and-management.employee.demo@lacmedical.test` |
| Others | `others.manager.demo@lacmedical.test` | `others.employee.demo@lacmedical.test` |
| CVS Medical | `cvs-medical.manager.demo@lacmedical.test` | `cvs-medical.employee.demo@lacmedical.test` |

Notes:

- Manager demo accounts are created as `super_admin`.
- Employee demo accounts are created as `employee`.
- Each demo account is assigned to its matching department in `user_profiles` and `user_department_assignments`.
- You can recreate or refresh them with:

```bash
npm run seed:demo-accounts
```
