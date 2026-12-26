# City Settlers specifications

This folder defines how City Settlers is meant to work. Each document has two
parts:

- **For people:** a plain-language summary and background. Start here.
- **For agents:** the exact, complete rules with their IDs. Coding agents work
  from this part. Developers use it to implement or review a change.

When the two parts disagree, "For agents" wins
([`SPEC-GUIDELINES.md`](SPEC-GUIDELINES.md) §3).

## For people

| You want to                                | Read                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------- |
| Know what the product does and for whom    | [`REQUIREMENTS.md`](REQUIREMENTS.md)                                            |
| Learn how a game is played                 | [`GAME-RULES.md`](GAME-RULES.md)                                                |
| See how the system fits together           | [`INTERACTIONS.md`](INTERACTIONS.md), then [`ARCHITECTURE.md`](ARCHITECTURE.md) |
| Read the exported research data            | [`EVENTS.md`](EVENTS.md)                                                        |
| Try or understand the idle-builder sandbox | [`IDLE-PROTOTYPE.md`](IDLE-PROTOTYPE.md)                                        |
| Know where a scenario's values come from   | [`scenarios/README.md`](../scenarios/README.md)                                 |
| Change a specification                     | [`SPEC-GUIDELINES.md`](SPEC-GUIDELINES.md)                                      |
| Run the project on your computer           | [`README.md`](../README.md)                                                     |
| Contribute a change                        | [`CONTRIBUTING.md`](../CONTRIBUTING.md)                                         |
| Set up or deploy the server                | [`deploy/droplet`](../deploy/droplet/README.md)                                 |
| Recreate the retired Azure host            | [`deploy/azure-appservice`](../deploy/azure-appservice/README.md)               |

An interactive version of the diagrams is in
[`diagrams/system-map.html`](diagrams/system-map.html). Open it in a browser
from a local checkout.

## For agents

Start from [`AGENTS.md`](../AGENTS.md). It lists which document to read for
each area of the code. Read that document's "Scope" and "For agents" parts
before you change behavior.

| Document                                        | Defines                                                 | IDs    |
| ----------------------------------------------- | ------------------------------------------------------- | ------ |
| [`REQUIREMENTS.md`](REQUIREMENTS.md)            | Screens, devices, performance, accessibility, privacy   | `REQ`  |
| [`GAME-RULES.md`](GAME-RULES.md)                | Engine contract, phases, mechanics, scenario parameters | `RULE` |
| [`ARCHITECTURE.md`](ARCHITECTURE.md)            | Server, sockets, auth, database, deployment, layout     | `ARCH` |
| [`EVENTS.md`](EVENTS.md)                        | Event log, payload schemas, data export                 | `EVT`  |
| [`INTERACTIONS.md`](INTERACTIONS.md)            | Diagram upkeep                                          | —      |
| [`IDLE-PROTOTYPE.md`](IDLE-PROTOTYPE.md)        | Sandbox layout, saving, limits, tests; read both parts  | —      |
| [`SPEC-GUIDELINES.md`](SPEC-GUIDELINES.md)      | How specifications are written, changed and audited     | —      |
| [`scenarios/README.md`](../scenarios/README.md) | Scenario file format                                    | —      |
