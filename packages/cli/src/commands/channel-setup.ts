// What the help of each command that creates a scheduled delivery says of its channels.
export const CHANNEL_SETUP_CHECK =
  "Without a configured channel, the server accepts the body and never delivers anything. Check first: `mb setting get 'email-configured?'` for email, `mb setting get 'slack-token-valid?'` for Slack. Quote the key, since `?` is a shell glob. Reading these takes an admin: if the server refuses, ask the user whether the channel is set up.";
