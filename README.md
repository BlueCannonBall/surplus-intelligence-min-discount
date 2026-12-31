# Surplus Intelligence Minimum Discount

OpenCode plugin for setting the minimum discount sent with Surplus Intelligence requests (`X-Min-Discount`).

## Features

- Composer pill and popover for `llm-budget` models whose model ID starts with `surplus-intelligence/`
- `/surplus-min` slash command: with no argument it opens a picker with presets and a custom value, so it works on mobile; `/surplus-min <0-100>` sets a value directly (`0` or `off` turns it off)
- One value per model, remembered like model effort and stored on the OpenCode server, so the slash command and request hook work in the mobile app too
- Shows the discount both as a percentage and as a multiplier (`80%` is `5x cheaper`)
- When Surplus refuses a request for `minimum_discount_not_met`, the error explains the best available discount and what to lower, and Desktop offers to apply the suggested value
- When off, no `X-Min-Discount` header is sent

The Desktop GUI can be approved and used when the app is unlocked.

## Install

```sh
git clone https://github.com/BlueCannonBall/surplus-intelligence-min-discount.git \
  ~/.config/opencode/plugins/surplus-intelligence-min-discount
```

Restart OpenCode or reload the plugin. OpenCode Desktop will ask you to approve the plugin and its `server-rpc` capability.

The `llm-budget` provider in your OpenCode config must point to a proxy that forwards `X-Min-Discount` to Surplus Intelligence.

## Usage

- Set the value for a model from the composer popover while that model is selected.
- Or run `/surplus-min 85` in a session using a Surplus model to require at least 85% off (6.67x cheaper) for that model.
- Run `/surplus-min off` or `/surplus-min 0` to turn the header off for that model.
- Run `/surplus-min` with no argument to open a picker showing the current model's value and presets (`0`, `50`, `75`, `90`, `100`) plus a custom value. This uses OpenCode's form UI, so it works in the mobile app and web app too.

The request header is only added for `surplus-intelligence/` models under the `llm-budget` provider. Surplus applies the strictest minimum discount across the URL, header, and API key, so this plugin cannot lower a higher minimum set on the key.

## Screenshots

![Composer popover](screenshots/surplus-composer-popover.png)
