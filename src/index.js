import { Plugin } from "@opencode/plugin";
import { MinDiscountRpc } from "./rpc.js";

const STORAGE_KEY = "min_discount_pct";

function normalize(value) {
    return Number.isInteger(value) && value >= 0 && value <= 100 ? value : 0;
}

function parse_command_value(text) {
    const trimmed = text.trim();
    if (!trimmed) return undefined;
    const tokens = trimmed.split(/\s+/);
    if (tokens.length !== 1) return undefined;
    let token = tokens[0];
    if (token.endsWith("%")) token = token.slice(0, -1);
    if (token.toLowerCase() === "off") return 0;
    if (!/^(?:100|[0-9]{1,2})$/.test(token)) return undefined;
    return Number(token);
}

export default Plugin.define({
    id: "surplus-intelligence-min-discount",
    async setup(ctx) {
        let minDiscountPct = normalize(await ctx.storage.get(STORAGE_KEY));
        let registration;

        async function currentValue() {
            const stored = await ctx.storage.get(STORAGE_KEY);
            minDiscountPct = stored === undefined ? 0 : normalize(stored);
            return minDiscountPct;
        }

        async function applyValue(raw) {
            const value = normalize(raw);
            const changed = value !== (await currentValue());
            await ctx.storage.set(STORAGE_KEY, value);
            minDiscountPct = value;
            if (changed && registration) {
                await registration.events.emit("changed", { value });
            }
            return value;
        }

        registration = await ctx.rpc.register(MinDiscountRpc, {
            get: async () => ({ value: await currentValue() }),
            set: async (input) => ({ value: await applyValue(input.value) }),
        });

        await ctx.command.transform((editor) => {
            editor.add({
                name: "surplus-min",
                description: "Set the minimum discount for Surplus Intelligence requests (0-100, or off)",
                execute: async ({ prompt }) => {
                    const trimmed = prompt.text.trim();
                    if (!trimmed) {
                        const value = await currentValue();
                        throw new Error(
                            `Minimum discount is ${value > 0 ? `${value}%` : "off"}. Usage: /surplus-min <0-100>.`,
                        );
                    }
                    const value = parse_command_value(trimmed);
                    if (value === undefined) {
                        throw new Error("Usage: /surplus-min <0-100>. Use 0 or off to turn it off.");
                    }
                    await applyValue(value);
                },
            });
        });

        await ctx.session.hook(
            "model.request",
            async (event) => {
                const value = await currentValue();
                if (value > 0) {
                    event.headers["X-Min-Discount"] = String(value);
                }
            },
            { providerID: "llm-budget" },
        );
    },
});
