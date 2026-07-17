// R5/R4 accounts log in with just a username (no real email needed).
// Behind the scenes we give those accounts a fake email like
// "warlord99@members.local" when creating them in Supabase, and this
// function reconstructs that fake email from whatever the login screen
// receives, so the person typing it never needs to know the trick.
const USERNAME_DOMAIN = 'members.local'

export function toAuthEmail(identifier) {
  const trimmed = identifier.trim()
  return trimmed.includes('@') ? trimmed : `${trimmed.toLowerCase()}@${USERNAME_DOMAIN}`
}