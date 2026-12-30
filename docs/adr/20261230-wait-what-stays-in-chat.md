# wait-what stays in chat

The user types wait-what when a chat message was unclear, but under [ADR 0046](0046-a-flow-starts-only-on-request.md) typing `/skill:wait-what` starts a Flow and puts the plainer version on a page. The user chose in the `wait-what-without-page-09d8b4` grill that wait-what always answers in chat, even when a Flow is bound to the session, because that is where the unclear message is. This amends ADR 0046 for one skill.

## Considered Options

- Use a bound Flow when one exists, and chat otherwise. The page would keep the clearer explanation, but the user would leave chat to read it, and each use would add a Stage.
- Keep a vstack line in wait-what that forbids Flows, as setup-vstack does. wait-what would stay adapt only for that line.
- Exempt every skill whose instructions never mention a Flow. That would also change other typed skills, including skills outside vstack that publish to a Flow today.

## Consequences

- wait-what goes back to Matt's text at the Pin, so its Disposition returns to adopt.
- An adopt skill cannot state the exception in its own text, so `skill://flow-page`'s "Stage entry/exit line" names wait-what. An agent that loaded that rule earlier in a session therefore does not apply the typed-command case to wait-what.
