# Tin Elaka account data

The alpha uses Supabase Auth for sign-in. Auth stores the sign-in identity and provider data needed
to maintain a session. The game stores a player profile with a username, display name, avatar
choice and favourite faction. Cloud decks belong to the signing-in account. Local decks and
settings stay in the browser unless the player chooses a cloud save or imports a deck.

Opponent-facing information includes profile name, avatar, faction, room readiness, and match
information the opponent is allowed to see. A selected deck name is visible to the other room
member. Individual cloud deck cards, sign-in email addresses and credentials are excluded from
that display. The server retains completed match summaries and uses them to calculate the
multiplayer record. Detailed events expire according to the backend retention setting. The
staging default is 14 days after completion or abandonment. Local practice does not enter the
online match record.

## Deletion requests

Open **Player Profile → Account data and deletion requests** for the in-game instructions.
Send a private request to the project maintainer using the support channel the owner publishes.
Include the player username and say whether you want the account deleted or a profile correction.
Keep passwords, verification codes and API keys private. Avoid posting account details in a
public issue.

For the maintainer, confirm the requester controls the account using a private interaction.
Review the effect on active matches, saved decks and completed shared records before carrying out
any irreversible change. Notify the requester of the scope and outcome through the same channel.
Browser-local saves require clearing the device's local game storage.

Before publishing, the owner needs to supply a monitored private support channel and confirm
the deletion handling for shared match records and backups. This document describes the
available controls and data handling for the alpha.
