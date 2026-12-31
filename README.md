# Aura Memer

A Discord bot that automatically posts image memes from selected Reddit communities.

## Features

- `/meme setup` chooses the destination text channel and the one role to ping.
- `/meme start` and `/meme stop` control automatic posting.
- `/meme speed` sets the interval in seconds (minimum 60 seconds).
- `/meme categories` accepts multiple comma-separated categories: `dank,funny,relatable,gaming`.
- `/meme status` shows the current settings.
- `/meme test` posts one test meme.
- Commands are restricted to members with Discord Manage Server permission.
- The bot only allows the configured role mention; it never uses @everyone or @here.
- Reddit NSFW/spoiler flags are filtered, and only direct image posts from selected general-audience communities are considered.
- SQLite stores settings and recently posted IDs. Mount a persistent volume at `/data`.

Reddit moderation flags are not perfect. Server admins should review posts and pause the bot if anything unsuitable appears.

## Discord setup

1. Create an application in the Discord Developer Portal: https://discord.com/developers/applications
2. Add a bot user and copy its token privately.
3. Copy the Application ID as `CLIENT_ID`.
4. Copy your server ID as `GUILD_ID` (optional but makes slash commands appear faster).
5. In OAuth2 URL Generator, select `bot` and `applications.commands`.
6. Grant View Channels, Send Messages, and Embed Links.
7. Invite the bot to your server.
8. Make the role you want pinged mentionable in Discord role settings.

Never paste your bot token into chat or commit it to GitHub. If exposed, reset it in the Developer Portal.

## Run locally

Requires Node.js 22 or newer.

```bash
npm install
cp .env.example .env
# Add DISCORD_TOKEN and CLIENT_ID to .env privately.
npm start
```

## Bot commands

- `/meme setup channel:#memes role:@MemePing`
- `/meme categories list:dank,funny,relatable,gaming`
- `/meme speed seconds:600`
- `/meme start`
- `/meme status`
- `/meme test`
- `/meme stop`

The scheduler checks every 15 seconds. The minimum interval is 60 seconds; 5–10 minutes is a sensible starting point.

## Hosting

Use a host that supports a persistent Node.js process and persistent storage. Mount a persistent volume at `/data`. Configure these environment variables in the host's secret-variable settings:

- `DISCORD_TOKEN`
- `CLIENT_ID`
- `GUILD_ID` (optional)
- `DATA_DIR=/data`

Do not assume a free web-service tier supports always-on background workers. Check the host's current free-tier limits and usage before deploying; do not enable paid billing unless you choose to.
