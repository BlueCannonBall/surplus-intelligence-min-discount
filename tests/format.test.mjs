import assert from "node:assert/strict";
import test from "node:test";
import { formatSetting, multiplierText, rewriteMinimumDiscountError } from "../src/format.js";

test("formats settings as both percentage and multiplier", () => {
    assert.equal(formatSetting(0), "Off");
    assert.equal(formatSetting(50), "50% (2x cheaper)");
    assert.equal(formatSetting(80), "80% (5x cheaper)");
    assert.equal(formatSetting(85), "85% (6.67x cheaper)");
    assert.equal(formatSetting(90), "90% (10x cheaper)");
    assert.equal(formatSetting(100), "100% (free)");
    assert.equal(multiplierText(0), "");
});

test("rewrites header-floor refusal with exact lower setting", () => {
    const body = {
        error: {
            code: "minimum_discount_not_met",
            message: "No marketplace sellers currently meet the minimum 85% estimated discount.",
            minimum_discount_pct: 85,
            best_available_discount_pct: 74.3,
            minimum_discount_source: "header",
        },
        request_id: "req_1",
    };
    const result = rewriteMinimumDiscountError(body, 85);
    assert.equal(result.guidance.suggested_value, 74);
    assert.match(body.error.message, /Best available discount: 74\.3% \(3\.89x cheaper\)\./);
    assert.match(body.error.message, /Lower this model's minimum discount from 85% to 74% or less\.$/);
    assert.equal(body.request_id, "req_1");
});

test("explains when the Surplus API key is the stricter floor", () => {
    const body = {
        type: "error",
        error: {
            type: "invalid_request_error",
            message: "No sellers meet the floor.",
            minimum_discount_pct: 90,
            best_available_discount_pct: 74.3,
            minimum_discount_source: "key",
        },
    };
    const result = rewriteMinimumDiscountError(body, 80);
    assert.equal(result.guidance.suggested_value, 74);
    assert.match(body.error.message, /comes from your Surplus API key/);
    assert.match(body.error.message, /model is set to 80%/);
    assert.match(body.error.message, /Lower both to 74% or less/);
});

test("does not suggest changing the plugin when only the key or URL blocks", () => {
    const body = {
        error: {
            code: "minimum_discount_not_met",
            message: "No sellers meet the floor.",
            minimum_discount_pct: 90,
            best_available_discount_pct: 74.3,
            minimum_discount_source: "key",
        },
    };
    const result = rewriteMinimumDiscountError(body, 50);
    assert.equal(result.guidance.suggested_value, -1);
    assert.match(body.error.message, /Lower the key's minimum discount in Surplus to 74% or less/);
});

test("leaves unrelated errors and non-floor failures alone", () => {
    const other = { error: { code: "model_not_found", message: "Unknown model" } };
    assert.equal(rewriteMinimumDiscountError(other, 50), null);

    const filtered = {
        error: {
            code: "minimum_discount_not_met",
            message: "Drop tool_choice instead.",
            minimum_discount_pct: 30,
            best_available_discount_pct: 95,
        },
    };
    assert.equal(rewriteMinimumDiscountError(filtered, 30), null);
    assert.equal(filtered.error.message, "Drop tool_choice instead.");
});

test("handles a negative best estimate by recommending off", () => {
    const body = {
        error: {
            code: "minimum_discount_not_met",
            message: "No sellers meet the floor.",
            minimum_discount_pct: 10,
            best_available_discount_pct: -5,
            minimum_discount_source: "header",
        },
    };
    const result = rewriteMinimumDiscountError(body, 10);
    assert.equal(result.guidance.suggested_value, 0);
    assert.match(body.error.message, /5% above list price/);
    assert.match(body.error.message, /to off \(0%\)\.$/);
});
