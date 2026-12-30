import { Plugin } from "@opencode/plugin";
import { MinDiscountRpc } from "./rpc.js";
import { formatSetting, normalizePercent, rewriteMinimumDiscountError } from "./format.js";

const STORAGE_PREFIX = "min_discount_pct:";

function storageKey(providerID, modelID) {
    return `${STORAGE_PREFIX}${providerID}/${modelID}`;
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

function headerValue(request) {
    const raw = request.headers.get("x-min-discount");
    if (raw === null) return null;
    const trimmed = raw.trim();
    if (!/^(?:100|[0-9]{1,2})$/.test(trimmed)) return null;
    return Number(trimmed);
}

function isSurplusModel(model) {
    return Boolean(
        model &&
            model.providerID === "llm-budget" &&
            typeof model.id === "string" &&
            model.id.startsWith("surplus-intelligence/"),
    );
}

function modelLabel(model) {
    return model.id.startsWith("surplus-intelligence/")
        ? model.id.slice("surplus-intelligence/".length)
        : model.id;
}

async function resolveSessionModel(ctx, sessionID) {
    const session = await ctx.session.get({ sessionID });
    if (session && session.model) return session.model;
    const agents = await ctx.agent.list();
    const list = agents && Array.isArray(agents.data) ? agents.data : [];
    const agent = session && session.agent ? list.find((item) => item.id === session.agent) : list[0];
    return agent && agent.model ? agent.model : undefined;
}

export default Plugin.define({
    id: "surplus-intelligence-min-discount",
    async setup(ctx) {
        let registration;

        async function readValue(providerID, modelID) {
            const stored = await ctx.storage.get(storageKey(providerID, modelID));
            return stored === undefined ? 0 : normalizePercent(stored);
        }

        async function applyValue(providerID, modelID, raw) {
            const value = normalizePercent(raw);
            const previous = await readValue(providerID, modelID);
            await ctx.storage.set(storageKey(providerID, modelID), value);
            if (value !== previous && registration) {
                await registration.events.emit("changed", { providerID, modelID, value });
            }
            return value;
        }

        registration = await ctx.rpc.register(MinDiscountRpc, {
            get: async (input) => ({ value: await readValue(input.providerID, input.modelID) }),
            set: async (input) => ({
                value: await applyValue(input.providerID, input.modelID, input.value),
            }),
        });

        await ctx.command.transform((editor) => {
            editor.add({
                name: "surplus-min",
                description: "Set the minimum discount for the current model (0-100, or off)",
                execute: async ({ sessionID, prompt }) => {
                    const model = await resolveSessionModel(ctx, sessionID);
                    if (!model) {
                        throw new Error("Select a Surplus Intelligence model first.");
                    }
                    if (!isSurplusModel(model)) {
                        throw new Error(`The current model (${model.id}) is not a Surplus Intelligence model.`);
                    }
                    const trimmed = prompt.text.trim();
                    if (!trimmed) {
                        const value = await readValue(model.providerID, model.id);
                        throw new Error(
                            `Minimum discount for ${modelLabel(model)} is ${value > 0 ? formatSetting(value) : "off"}. Usage: /surplus-min <0-100>.`,
                        );
                    }
                    const value = parse_command_value(trimmed);
                    if (value === undefined) {
                        throw new Error("Usage: /surplus-min <0-100>. Use 0 or off to turn it off.");
                    }
                    await applyValue(model.providerID, model.id, value);
                },
            });
        });

        await ctx.session.hook(
            "model.request",
            async (event) => {
                if (!isSurplusModel(event.model)) return;
                const value = await readValue(event.model.providerID, event.model.id);
                if (value > 0) {
                    event.headers["X-Min-Discount"] = String(value);
                }
            },
            { providerID: "llm-budget" },
        );

        await ctx.session.hook(
            "http.response",
            async (event) => {
                if (event.response.status !== 404) return;
                let body;
                try {
                    body = JSON.parse(await event.response.clone().text());
                } catch {
                    return;
                }
                const configured = headerValue(event.request);
                const rewritten = rewriteMinimumDiscountError(body, configured ?? undefined);
                if (!rewritten) return;

                const headers = new Headers(event.response.headers);
                headers.delete("content-length");
                headers.delete("content-encoding");
                headers.delete("transfer-encoding");
                event.response = new Response(JSON.stringify(rewritten.body), {
                    status: event.response.status,
                    statusText: event.response.statusText,
                    headers,
                });

                const guidance = rewritten.guidance;
                if (
                    typeof guidance.best_available_discount_pct === "number" &&
                    event.model &&
                    typeof event.model.providerID === "string" &&
                    typeof event.model.id === "string"
                ) {
                    try {
                        await registration.events.emit("shortfall", {
                            providerID: event.model.providerID,
                            modelID: event.model.id,
                            minimum_discount_pct: guidance.minimum_discount_pct,
                            best_available_discount_pct: guidance.best_available_discount_pct,
                            minimum_discount_source: guidance.minimum_discount_source,
                            suggested_value: guidance.suggested_value,
                            hint: guidance.hint,
                        });
                    } catch {
                        // Error guidance is already in the response; a missed UI hint is not fatal.
                    }
                }
            },
            { providerID: "llm-budget" },
        );
    },
});
