const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const RPC_ID = "surplus-intelligence-min-discount";
const PAGE_ID = "surplus-intelligence";
const ROW_ID = "surplus-intelligence-min-discount";
const QUICK_VALUES = [0, 50, 75, 90, 100];

function normalize(value) {
    return Number.isInteger(value) && value >= 0 && value <= 100 ? value : 0;
}

function rpcValue(res) {
    const body = res && res.json;
    if (!body) return undefined;
    const output = body.output !== undefined ? body.output : body;
    return output && Number.isInteger(output.value) ? normalize(output.value) : undefined;
}

function rpcError(res) {
    if (!res) return "Request failed";
    if (res.json && typeof res.json.message === "string") return res.json.message;
    if (typeof res.error === "string" && res.error) return res.error;
    if (typeof res.text === "string" && res.text) return res.text;
    return "Request failed";
}

module.exports = plugin.defineWindow((ctx) => {
    const Server = ctx.GetService("Server");
    const Store = ctx.GetService("Store");
    const Toast = ctx.GetService("Toast");
    const Composer = ctx.GetService("Composer");

    const minDiscount = Store.Value("minDiscountPct", 0);
    const changed = ctx.CreateSignal();
    let dragValue = null;
    let saving = false;
    let error = "";
    let pill = null;

    function currentValue() {
        return dragValue ?? normalize(minDiscount.Get());
    }

    function notify() {
        changed.Fire();
        if (pill) pill.Refresh();
    }

    async function syncFromServer() {
        if (!Server.IsLive()) {
            error = "OpenCode server is offline";
            notify();
            return;
        }
        try {
            const res = await Server.RpcAsync(RPC_ID, "get", {});
            const value = rpcValue(res);
            if (value !== undefined) {
                minDiscount.Set(value);
                error = "";
            } else {
                error = rpcError(res);
            }
        } catch (e) {
            error = String(e && e.message ? e.message : e);
        }
        notify();
    }

    async function setValue(raw) {
        const value = normalize(raw);
        const previous = normalize(minDiscount.Get());
        if (value === previous) {
            error = "";
            notify();
            return;
        }
        if (saving) return;
        saving = true;
        error = "";
        minDiscount.Set(value);
        notify();
        try {
            if (!Server.IsLive()) {
                throw new Error("OpenCode server is offline");
            }
            const res = await Server.RpcAsync(RPC_ID, "set", { value });
            const saved = rpcValue(res);
            if (saved === value) {
                minDiscount.Set(saved);
            } else {
                minDiscount.Set(previous);
                error = rpcError(res);
                Toast.Error("Minimum discount not saved", error);
            }
        } catch (e) {
            minDiscount.Set(previous);
            error = String(e && e.message ? e.message : e);
            Toast.Error("Minimum discount not saved", error);
        } finally {
            saving = false;
            notify();
        }
    }

    function valueText(value) {
        return value > 0 ? `${value}%` : "Off";
    }

    function settingsDescription(value) {
        return value > 0
            ? `Require Surplus offers to be at least ${value}% below list price.`
            : "Off. No minimum discount is sent with requests.";
    }

    function renderSlider(key, value, width) {
        return ui.slider({
            key,
            w: width,
            min: 0,
            max: 100,
            step: 1,
            value,
            disabled: saving,
            onChange(event) {
                const next = event.numberValue;
                if (typeof next !== "number") return;
                if (!event.committed) {
                    dragValue = next;
                    changed.Fire();
                    return;
                }
                dragValue = null;
                task.spawn(() => setValue(next));
            },
        });
    }

    function renderPresets(key, value) {
        return ui.row({ key, w: "full", gap: 6 }, QUICK_VALUES.map((pct) => ui.button({
            key: `${key}-${pct}`,
            text: pct === 0 ? "Off" : `${pct}%`,
            size: "small",
            grow: 1,
            variant: value === pct ? "primary" : "outline",
            pressed: value === pct,
            disabled: saving,
            onPress: () => task.spawn(() => setValue(pct)),
        })));
    }

    function renderError(key, size) {
        if (!error) return null;
        return ui.frame({
            key,
            w: "full",
            direction: "row",
            align: "center",
            gap: 8,
            px: 12,
            py: 8,
            radius: 8,
            fill: "status-danger-bg",
            border: "status-danger",
            borderWidth: 1,
        }, [
            ui.icon("circle-exclamation", { size: 14, color: "status-danger", shrink: true }),
            ui.text(error, { size, color: "status-danger-strong", wrap: true, grow: 1 }),
        ]);
    }

    minDiscount.Changed.Connect(() => notify());

    Server.Connected.Connect((connected) => {
        if (connected) task.spawn(syncFromServer);
    });

    Server.OnEvent("rpc.surplus-intelligence-min-discount.changed").Connect((event) => {
        const value = event && event.data ? event.data.value : undefined;
        if (Number.isInteger(value) && value >= 0 && value <= 100) {
            if (normalize(minDiscount.Get()) !== value) minDiscount.Set(value);
        }
    });

    ctx.AddSettingsPage({
        id: PAGE_ID,
        title: "Surplus Intelligence",
        description: "Minimum discount for Surplus Intelligence requests.",
        icon: "sliders",
        entries: [
            {
                id: ROW_ID,
                title: "Minimum discount",
                description: "Minimum discount for Surplus Intelligence requests.",
                keywords: "surplus intelligence minimum discount min routing header",
            },
        ],
        render(view) {
            return view.Memo("page", `${minDiscount.Version()}:${changed.Version()}`, () => {
                const value = currentValue();
                return ui.col({ key: "surplus-intelligence-page", w: "full", gap: 12 }, [
                    ui.settingsList({ key: "surplus-intelligence-settings" }, [
                        ui.settingsRow({
                            key: "surplus-intelligence-min-discount-row",
                            id: ROW_ID,
                            title: "Minimum discount",
                            description: settingsDescription(value),
                        }, renderSlider("surplus-intelligence-min-discount-slider", value, 320)),
                    ]),
                    renderError("surplus-intelligence-min-discount-error", 13),
                    ui.text("0 turns this off. A minimum discount on your Surplus API key still applies.", {
                        key: "surplus-intelligence-min-discount-note",
                        size: 13,
                        color: "text-weak",
                        wrap: true,
                    }),
                ]);
            });
        },
    });

    pill = ctx.AddComposerPill({
        id: "min-discount",
        order: 20,
        show() {
            const model = Composer.Model();
            if (!model || model.providerId !== "llm-budget" || !model.modelId.startsWith("surplus-intelligence/")) {
                return null;
            }
            const value = normalize(minDiscount.Get());
            return {
                label: value > 0 ? `Minimum discount: ${value}%` : "Minimum discount: off",
                tone: value > 0 ? "accent" : undefined,
                title: "Surplus Intelligence minimum discount",
            };
        },
        renderMenu(view) {
            return view.Memo("menu", `${minDiscount.Version()}:${changed.Version()}`, () => {
                const value = currentValue();
                return ui.col({ key: "surplus-intelligence-menu", w: "full", gap: 12, pad: 14 }, [
                    ui.row({ key: "surplus-intelligence-menu-head", w: "full", align: "center", gap: 12 }, [
                        ui.col({ key: "surplus-intelligence-menu-copy", gap: 2, shrink: true, grow: 1 }, [
                            ui.text("Minimum discount", {
                                key: "surplus-intelligence-menu-title",
                                size: 13,
                                weight: "semibold",
                                color: "text-strong",
                            }),
                            ui.text("Surplus Intelligence", {
                                key: "surplus-intelligence-menu-subtitle",
                                size: 11,
                                color: "text-weak",
                                wrap: true,
                            }),
                        ]),
                        ui.metric({
                            key: "surplus-intelligence-menu-value",
                            value,
                            text: valueText(value),
                            size: 22,
                            weight: "semibold",
                            color: value > 0 ? "text-strong" : "text-weak",
                            lineHeight: 24,
                            animate: false,
                            shrink: true,
                        }),
                    ]),
                    renderSlider("surplus-intelligence-menu-slider", value, "full"),
                    renderPresets("surplus-intelligence-menu-presets", value),
                    renderError("surplus-intelligence-menu-error", 12),
                    ui.text("0 turns this off. A minimum discount on your Surplus API key still applies.", {
                        key: "surplus-intelligence-menu-note",
                        size: 11,
                        color: "text-weaker",
                        wrap: true,
                    }),
                ]);
            });
        },
    });

    Composer.PickerChanged.Connect(() => {
        if (pill) pill.Refresh();
    });

    task.spawn(syncFromServer);
});
