export function normalizePercent(value) {
    return Number.isInteger(value) && value >= 0 && value <= 100 ? value : 0;
}

function trimNumber(value) {
    return String(Math.round(value * 100) / 100);
}

export function multiplierText(value) {
    if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) return "";
    if (value >= 100) return "free";
    const multiplier = 100 / (100 - value);
    return `${trimNumber(multiplier)}x cheaper`;
}

export function comparisonText(value) {
    if (value === null || value === undefined || !Number.isFinite(value)) return "";
    if (value >= 100) return "free";
    if (value > 0) return `${trimNumber(100 / (100 - value))}x cheaper`;
    if (value === 0) return "same as list price";
    return `${trimNumber(-value)}% above list price`;
}

export function formatSetting(value) {
    if (value <= 0) return "Off";
    if (value >= 100) return "100% (free)";
    return `${value}% (${multiplierText(value)})`;
}

function percentText(value) {
    return `${trimNumber(value)}%`;
}

function ending(value) {
    return Number.isInteger(value) ? `${value}%` : percentText(value);
}

function lowerAction(source, floor, configured, best, allowed) {
    const bestSummary = `Best available discount: ${percentText(best)} (${comparisonText(best)}).`;
    const allowedSummary = allowed > 0 ? `${ending(allowed)} or less` : "off (0%)";

    if (source === "key") {
        if (configured !== null && configured > best) {
            return `${bestSummary} The ${ending(floor)} minimum comes from your Surplus API key, and this model is set to ${ending(configured)}. Lower both to ${allowedSummary}.`;
        }
        return `${bestSummary} The ${ending(floor)} minimum comes from your Surplus API key. Lower the key's minimum discount in Surplus to ${allowedSummary}.`;
    }
    if (source === "url") {
        return `${bestSummary} The ${ending(floor)} minimum comes from the endpoint URL. Lower it to ${allowedSummary}.`;
    }
    if (source === "header") {
        return `${bestSummary} Lower this model's minimum discount from ${ending(configured ?? floor)} to ${allowedSummary}.`;
    }
    return `${bestSummary} Lower the minimum discount to ${allowedSummary}.`;
}

export function buildMinimumDiscountGuidance(error, headerValue) {
    if (!error || typeof error !== "object") return null;

    const floor =
        typeof error.minimum_discount_pct === "number" && Number.isFinite(error.minimum_discount_pct)
            ? error.minimum_discount_pct
            : undefined;
    const best =
        typeof error.best_available_discount_pct === "number" && Number.isFinite(error.best_available_discount_pct)
            ? error.best_available_discount_pct
            : undefined;
    const source = typeof error.minimum_discount_source === "string" ? error.minimum_discount_source : undefined;
    const configured = Number.isInteger(headerValue) && headerValue > 0 ? headerValue : null;

    if (best === undefined) {
        const minimum = floor ?? configured ?? 0;
        return {
            text: `Best available discount is unknown. Retry later or lower the minimum discount${minimum > 0 ? ` from ${ending(minimum)}` : ""}.`,
            hint: `Best available discount is unknown. Retry later or lower the minimum discount${minimum > 0 ? ` from ${ending(minimum)}` : ""}.`,
            suggested_value: -1,
            minimum_discount_pct: minimum,
            best_available_discount_pct: undefined,
            minimum_discount_source: source ?? "",
        };
    }

    const floorValue = floor ?? configured ?? 0;
    if (floor !== undefined && best >= floor) return null;

    const allowed = best < 0 ? 0 : Math.min(100, Math.floor(best));
    const needsPluginChange = configured !== null && configured > best;
    const canChangePlugin = needsPluginChange || (source === "header" && best < 100);
    const suggested = canChangePlugin ? allowed : -1;
    const text = lowerAction(source, floorValue, configured, best, allowed);

    return {
        text,
        hint: text,
        suggested_value: suggested,
        minimum_discount_pct: floorValue,
        best_available_discount_pct: best,
        minimum_discount_source: source ?? "",
    };
}

export function rewriteMinimumDiscountError(body, headerValue) {
    if (!body || typeof body !== "object") return null;
    const error = body.error;
    if (!error || typeof error !== "object" || Array.isArray(error)) return null;

    const recognizable =
        error.code === "minimum_discount_not_met" ||
        "minimum_discount_pct" in error ||
        "best_available_discount_pct" in error ||
        "minimum_discount_source" in error;
    if (!recognizable) return null;

    const guidance = buildMinimumDiscountGuidance(error, headerValue);
    if (!guidance) return null;

    const original = typeof error.message === "string" ? error.message.trim() : "";
    if (original) {
        error.message = `${/[.!?]$/.test(original) ? original : `${original}.`} ${guidance.text}`;
    } else {
        error.message = guidance.text;
    }
    return { body, guidance };
}
