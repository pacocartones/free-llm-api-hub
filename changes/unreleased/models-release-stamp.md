### Fixed

- `npm run models -- --write` leaves `generated` in `data/providers.json` as it is. It used to set it to today, and the integrity gate rejects that outside a release (#1577).
