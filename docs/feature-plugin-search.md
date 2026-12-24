# Feature — Search plugin

`RepeaterSearchPlugin` provides a search panel for profile locations,
receivers, and transmitters.

## Contents

- [Functionality](#functionality)

## Functionality

- The panel shows a localized title, a search input with localized placeholder,
  and a results list.
- Search entries are built in this order:
  1. Profile locations, labeled as location names.
  2. Receivers with a resolvable location, labeled as receiver names.
  3. Transmitters with a resolvable location, labeled as transmitter names.
- Filtering is a case-insensitive substring match against the full label after
  trimming the query. An empty query returns no results. At most the first 30
  matching entries are shown, in entry order without sorting.
- Each result is clickable and pans the map to the entry’s location and sets a
  close-up zoom level. Clicking a result does not close the panel or clear the
  query.
- Language changes update the title and placeholder, rebuild translated labels,
  and re-filter the current query.
- Detaching unsubscribes and clears entries, context, and result buttons.
