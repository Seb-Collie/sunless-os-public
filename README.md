# Sunless OS

Sunless is a local macOS workspace for directing AI work and seeing what actually happened. Submit a goal in Spire, inspect its assignments and saved results in Command, and use Core and Activity to follow recorded evidence without confusing cached history for live execution.

## What this snapshot includes

- **Spire** shows what each provider can use before sending. It can recover one exact saved submission after a lost confirmation without sending the goal again.
- **Command** separates blocked, failed and unconfirmed work. Verified local assignments have a read-only history and a status breakdown for the goal they belong to.
- **Core and Activity** visualise evidence from the local ledger. A saved view is explicitly labelled. You can pin one verified assignment for the session.
- **Provider observations** keep SDK heartbeats and reported bot activity separate. A recent observation does not prove that a provider can accept work.

The repository includes the macOS shell, browser interface and Python bridge. A browser preview can show the interface but cannot run the local runtime. Native provider execution requires separate configuration and authorisation; the offline tests do not call providers.

## Explore the project

- [Project and development guide](sunless-os/README.md)
- [Event contract](sunless-os/docs/core-event-contract.md)
- [Design system](sunless-os/docs/core-design-system.md)

Run the offline checks from the repository root:

```sh
node --test sunless-os/tests/*.test.cjs
python3 -B -m unittest discover -s sunless-os/bridge -p 'test_*.py'
```

The signed native export requires macOS and Apple’s command-line tools. See the development guide for supported checks and local setup.
