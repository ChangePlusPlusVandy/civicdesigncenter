# Event log

The game records what happens, so that researchers can study it later.

- **Recorded:** everything that changes the game, such as bids, buildings,
  gifts and results. Refused attempts are recorded too.
- **Not recorded:** opening a panel, scrolling, and other actions that change
  nothing.
- **Never recorded:** usernames. Each player appears as a random ID.

## Download the data

A teacher can download two files for each game from the console:

| File            | Each row is           | Use it to see                             |
| --------------- | --------------------- | ----------------------------------------- |
| `events.csv`    | One event             | What each player and city did, in order   |
| `snapshots.csv` | One city in one round | How each city changed from round to round |

## Read `events.csv`

- Look at `outcome` first. A `rejected` row changed nothing.
- `type` says what happened, such as `auction.bid_changed` or
  `trade.gift_sent`. `payload` holds the details.
- One action can make several rows. They share a `client_action_id`.
- `round` and `phase` are those before the action took effect.

The [full list of events](agents/EVENTS.md) explains every type and field, and
how they match the data from LC2.

The [idle-builder prototype](IDLE-PROTOTYPE.md) keeps a separate log. Its
downloads of student activity and reflections do contain names.
