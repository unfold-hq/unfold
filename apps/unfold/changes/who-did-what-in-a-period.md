---
type: added
---
Choose a period on Who did what and download everything people did in it, in plain words and with what each action was about.

The CSV and JSON buttons used to hold only the rows you had listed so far. They now hold the whole period. Changes to access, projects, connections and settings used to read as an address, such as `PUT /api/admin/people/:id/access`, without saying whose. They now read "Turned an account off" with the person, for everything recorded from this version on. In the audit export the route no longer holds a short name either: `PUT /api/flags/new-board/choice` is `PUT /api/flags/:id/choice`, and the flag is under `unmapped.target`.
