# Surplus Intelligence Minimum Discount

OpenCode plugin for setting the minimum discount sent with Surplus Intelligence requests (`X-Min-Discount`).

## Features

- Settings page in OpenCode Desktop
- Composer pill and popover for `llm-budget` models whose model ID starts with `surplus-intelligence/`
- `/surplus-min <0-100>` slash command (`0` or `off` turns it off)
- One global value shared across workspaces
- When off, no `X-Min-Discount` header is sent

The value is stored on the OpenCode server in plugin storage, so the slash command and request hook work in the mobile app too. The Desktop GUI can be approved and used when the app is unlocked.

## Install

```sh
git clone https://github.com/BlueCannonBall/surplus-intelligence-min-discount.git \
  ~/.config/opencode/plugins/surplus-intelligence-min-discount
```

Restart OpenCode or reload the plugin. OpenCode Desktop will ask you to approve the plugin and its `server-rpc` capability.

The `llm-budget` provider in your OpenCode config must point to a proxy that forwards `X-Min-Discount` to Surplus Intelligence.

## Usage

- Set the value from the Settings page or the composer popover.
- Or run `/surplus-min 85` to require at least 85% off.
- Run `/surplus-min off` or `/surplus-min 0` to turn the header off.
- Run `/surplus-min` with no argument to see the current value.

The request header is only added for models under the `llm-budget` provider whose model ID starts with `surplus-intelligence/`. Surplus applies the strictest minimum discount across the URL, header, and API key, so this plugin cannot lower a higher minimum set on the key.

## Screenshots

![Settings page](screenshots/surplus-settings.png)

![Composer popover](screenshots/surplus-composer-popover.png)
