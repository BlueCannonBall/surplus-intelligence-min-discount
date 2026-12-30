const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const RPC_ID = "surplus-intelligence-min-discount";
const QUICK_VALUES = [0, 50, 75, 90, 100];

function normalize(value) {
    return Number.isInteger(value) && value >= 0 && value <= 100 ? value : 0;
}

function trimNumber(value) {
    return String(Math.round(value * 100) / 100);
}

function multiplierText(value) {
    if (!Number.isFinite(value) || value <= 0) return "";
    if (value >= 100) return "free";
    return `${trimNumber(100 / (100 - value))}x cheaper`;
}

function formatSetting(value) {
    if (value <= 0) return "Off";
    if (value >= 100) return "100% (free)";
    return `${value}% (${multiplierText(value)})`;
}

function isSurplusModel(model) {
    return Boolean(
        model &&
            model.providerId === "llm-budget" &&
            typeof model.modelId === "string" &&
            model.modelId.startsWith("surplus-intelligence/"),
    );
}

function modelKeyOf(model) {
    return `${model.providerId}/${model.modelId}`;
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
    const App = ctx.GetService("App");

    const storedValues = Store.Value("minDiscountByModel", {});
    const changed = ctx.CreateSignal();
    const dragValues = new Map();
    const savingModels = new Set();
    const errors = new Map();
    const shortfalls = new Map();
    const shortfallToasts = new Map();
    const loadedModels = new Set();
    const loadingModels = new Set();
    let pill = null;

    function storedMap() {
        const raw = storedValues.Get();
        return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    }

    function storedValue(key) {
        return normalize(storedMap()[key]);
    }

    function setStoredValue(key, value) {
        const next = Object.assign({}, storedMap());
        next[key] = value;
        storedValues.Set(next);
    }

    function currentValue(key) {
        if (dragValues.has(key)) return normalize(dragValues.get(key));
        return storedValue(key);
    }

    function notify() {
        changed.Fire();
        if (pill) pill.Refresh();
    }

    function currentModel() {
        try {
            return Composer.Model();
        } catch {
            return null;
        }
    }

    function modelName(model) {
        if (model.name) return model.name;
        return model.modelId ? model.modelId.replace(/^surplus-intelligence\//, "") : "";
    }

    function dismissShortfallToast(key) {
        const handle = shortfallToasts.get(key);
        if (handle) {
            handle.Dismiss();
            shortfallToasts.delete(key);
        }
    }

    function ensureLoaded(providerID, modelID) {
        const key = `${providerID}/${modelID}`;
        if (!providerID || !modelID || loadedModels.has(key) || loadingModels.has(key)) return;
        if (!Server.IsLive()) return;
        loadingModels.add(key);
        task.spawn(async () => {
            try {
                const res = await Server.RpcAsync(RPC_ID, "get", { providerID, modelID });
                const value = rpcValue(res);
                if (value !== undefined) {
                    setStoredValue(key, value);
                    errors.delete(key);
                } else {
                    errors.set(key, rpcError(res));
                }
                loadedModels.add(key);
            } catch (e) {
                errors.set(key, String(e && e.message ? e.message : e));
                loadedModels.add(key);
            } finally {
                loadingModels.delete(key);
                notify();
            }
        });
    }

    async function setValue(providerID, modelID, raw) {
        const key = `${providerID}/${modelID}`;
        const value = normalize(raw);
        const previous = storedValue(key);
        if (value === previous && loadedModels.has(key)) {
            errors.delete(key);
            notify();
            return;
        }
        if (savingModels.has(key)) return;
        savingModels.add(key);
        errors.delete(key);
        shortfalls.delete(key);
        dismissShortfallToast(key);
        setStoredValue(key, value);
        notify();
        try {
            if (!Server.IsLive()) throw new Error("OpenCode server is offline");
            const res = await Server.RpcAsync(RPC_ID, "set", { providerID, modelID, value });
            const saved = rpcValue(res);
            if (saved === value) {
                setStoredValue(key, saved);
                loadedModels.add(key);
                errors.delete(key);
            } else {
                setStoredValue(key, previous);
                const message = rpcError(res);
                errors.set(key, message);
                Toast.Error("Minimum discount not saved", message);
            }
        } catch (e) {
            setStoredValue(key, previous);
            const message = String(e && e.message ? e.message : e);
            errors.set(key, message);
            Toast.Error("Minimum discount not saved", message);
        } finally {
            savingModels.delete(key);
            notify();
        }
    }

    function valueText(value) {
        return value > 0 ? `${value}%` : "Off";
    }

    function valueDetail(value) {
        if (value <= 0) return "";
        if (value >= 100) return "free";
        return multiplierText(value);
    }

    function pillLabel(value) {
        return value > 0 ? `Minimum discount: ${formatSetting(value)}` : "Minimum discount: off";
    }

    function renderSlider(key, model, value, width) {
        const modelKey = modelKeyOf(model);
        return ui.slider({
            key,
            w: width,
            min: 0,
            max: 100,
            step: 1,
            value,
            disabled: savingModels.has(modelKey),
            onChange(event) {
                const next = event.numberValue;
                if (typeof next !== "number") return;
                if (!event.committed) {
                    dragValues.set(modelKey, next);
                    changed.Fire();
                    return;
                }
                dragValues.delete(modelKey);
                task.spawn(() => setValue(model.providerId, model.modelId, next));
            },
        });
    }

    function renderPresets(key, model, value) {
        const modelKey = modelKeyOf(model);
        return ui.row({ key, w: "full", gap: 6 }, QUICK_VALUES.map((pct) => ui.button({
            key: `${key}-${pct}`,
            text: pct === 0 ? "Off" : `${pct}%`,
            help: pct === 0 ? "Turn off the minimum discount" : `${pct}% = ${multiplierText(pct)}`,
            size: "small",
            grow: 1,
            variant: value === pct ? "primary" : "outline",
            pressed: value === pct,
            disabled: savingModels.has(modelKey),
            onPress: () => task.spawn(() => setValue(model.providerId, model.modelId, pct)),
        })));
    }

    function renderError(key, modelKey, size) {
        const message = errors.get(modelKey) || (!Server.IsLive() ? "OpenCode server is offline" : "");
        if (!message) return null;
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
            ui.text(message, { size, color: "status-danger-strong", wrap: true, grow: 1 }),
        ]);
    }

    function renderShortfall(key, modelKey, providerID, modelID, size) {
        const entry = shortfalls.get(modelKey);
        if (!entry) return null;
        const suggested = Number.isInteger(entry.suggested_value) && entry.suggested_value >= 0 && entry.suggested_value <= 100
            ? entry.suggested_value
            : null;
        const actionText = suggested === null ? null : suggested <= 0 ? "Turn off" : `Use ${suggested}%`;
        return ui.frame({
            key,
            w: "full",
            direction: "col",
            gap: 8,
            px: 12,
            py: 8,
            radius: 8,
            fill: "status-danger-bg",
            border: "status-danger",
            borderWidth: 1,
        }, [
            ui.row({ key: `${key}-row`, w: "full", align: "start", gap: 8 }, [
                ui.icon("circle-exclamation", { size: 14, color: "status-danger", shrink: true }),
                ui.text(entry.hint || "No Surplus offers met the minimum discount.", {
                    size,
                    color: "status-danger-strong",
                    wrap: true,
                    grow: 1,
                }),
            ]),
            actionText === null ? null : ui.row({ key: `${key}-actions`, w: "full", justify: "start" }, [
                ui.button({
                    key: `${key}-apply`,
                    text: actionText,
                    size: "small",
                    variant: "outline",
                    disabled: savingModels.has(modelKey),
                    onPress: () => task.spawn(() => setValue(providerID, modelID, suggested)),
                }),
            ]),
        ]);
    }

    storedValues.Changed.Connect(() => notify());

    Server.Connected.Connect((connected) => {
        if (connected) {
            loadedModels.clear();
            loadingModels.clear();
            errors.clear();
            const model = currentModel();
            if (isSurplusModel(model)) ensureLoaded(model.providerId, model.modelId);
        }
        notify();
    });

    Server.OnEvent(`rpc.${RPC_ID}.changed`).Connect((event) => {
        const data = event && event.data ? event.data : {};
        const providerID = data.providerID;
        const modelID = data.modelID;
        const value = data.value;
        if (providerID && modelID && Number.isInteger(value) && value >= 0 && value <= 100) {
            const key = `${providerID}/${modelID}`;
            if (storedValue(key) !== value) {
                setStoredValue(key, value);
                shortfalls.delete(key);
                dismissShortfallToast(key);
            }
            loadedModels.add(key);
            notify();
        }
    });

    Server.OnEvent(`rpc.${RPC_ID}.shortfall`).Connect((event) => {
        const data = event && event.data ? event.data : null;
        if (!data || !data.providerID || !data.modelID) return;
        const key = `${data.providerID}/${data.modelID}`;
        shortfalls.set(key, data);
        const suggested = Number.isInteger(data.suggested_value) && data.suggested_value >= 0 && data.suggested_value <= 100
            ? data.suggested_value
            : null;
        const spec = {
            title: "Minimum discount not met",
            description: data.hint || "No Surplus offers met the minimum discount.",
            variant: "error",
            duration: 15,
            actions: suggested === null ? undefined : [{
                label: suggested <= 0 ? "Turn off" : `Set to ${suggested}%`,
                variant: "primary",
                run: () => task.spawn(() => setValue(data.providerID, data.modelID, suggested)),
            }],
        };
        const handle = shortfallToasts.get(key);
        if (handle) handle.Update(spec);
        else shortfallToasts.set(key, Toast.Show(spec));
        notify();
    });

    App.RouteChanged.Connect(() => {
        const model = currentModel();
        if (isSurplusModel(model)) ensureLoaded(model.providerId, model.modelId);
        notify();
    });

    pill = ctx.AddComposerPill({
        id: "min-discount",
        order: 20,
        show(props) {
            const model = currentModel();
            if (!isSurplusModel(model)) return null;
            const modelKey = modelKeyOf(model);
            ensureLoaded(model.providerId, model.modelId);
            const value = currentValue(modelKey);
            return {
                label: pillLabel(value),
                tone: value > 0 ? "accent" : undefined,
                title: `Surplus Intelligence minimum discount for ${modelName(model)}`,
            };
        },
        renderMenu(view, props) {
            const model = currentModel();
            if (!isSurplusModel(model)) return null;
            const modelKey = modelKeyOf(model);
            ensureLoaded(model.providerId, model.modelId);
            return view.Memo("menu", `${storedValues.Version()}:${changed.Version()}:${modelKey}`, () => {
                const value = currentValue(modelKey);
                const detail = valueDetail(value);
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
                        ui.col({ key: "surplus-intelligence-menu-value-col", align: "end", gap: 0, shrink: true }, [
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
                            detail ? ui.text(detail, {
                                key: "surplus-intelligence-menu-detail",
                                size: 11,
                                color: "text-weak",
                                wrap: false,
                            }) : null,
                        ]),
                    ]),
                    renderSlider("surplus-intelligence-menu-slider", model, value, "full"),
                    renderPresets("surplus-intelligence-menu-presets", model, value),
                    renderShortfall(
                        "surplus-intelligence-menu-shortfall",
                        modelKey,
                        model.providerId,
                        model.modelId,
                        12,
                    ),
                    renderError("surplus-intelligence-menu-error", modelKey, 12),
                    ui.text("Applies to this model only. 0 turns this off; a minimum discount on your Surplus API key still applies.", {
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
        const model = currentModel();
        if (isSurplusModel(model)) ensureLoaded(model.providerId, model.modelId);
        if (pill) pill.Refresh();
    });

    const initialModel = currentModel();
    if (isSurplusModel(initialModel)) ensureLoaded(initialModel.providerId, initialModel.modelId);
});
