import { Rpc } from "@opencode/plugin";

const providerIDSchema = { type: "string" };
const modelIDSchema = { type: "string" };

const valueSchema = {
    type: "object",
    properties: {
        value: { type: "integer", minimum: 0, maximum: 100 },
    },
    required: ["value"],
    additionalProperties: false,
};

const getInputSchema = {
    type: "object",
    properties: {
        providerID: providerIDSchema,
        modelID: modelIDSchema,
    },
    required: ["providerID", "modelID"],
    additionalProperties: false,
};

const setInputSchema = {
    type: "object",
    properties: {
        providerID: providerIDSchema,
        modelID: modelIDSchema,
        value: { type: "integer", minimum: 0, maximum: 100 },
    },
    required: ["providerID", "modelID", "value"],
    additionalProperties: false,
};

const changedSchema = {
    type: "object",
    properties: {
        providerID: providerIDSchema,
        modelID: modelIDSchema,
        value: { type: "integer", minimum: 0, maximum: 100 },
    },
    required: ["providerID", "modelID", "value"],
    additionalProperties: false,
};

const shortfallSchema = {
    type: "object",
    properties: {
        providerID: providerIDSchema,
        modelID: modelIDSchema,
        minimum_discount_pct: { type: "number" },
        best_available_discount_pct: { type: "number" },
        minimum_discount_source: { type: "string" },
        suggested_value: { type: "integer", minimum: -1, maximum: 100 },
        hint: { type: "string" },
    },
    required: [
        "providerID",
        "modelID",
        "minimum_discount_pct",
        "best_available_discount_pct",
        "minimum_discount_source",
        "suggested_value",
        "hint",
    ],
    additionalProperties: false,
};

export const MinDiscountRpc = Rpc.define({
    id: "surplus-intelligence-min-discount",
    methods: {
        get: {
            input: getInputSchema,
            output: valueSchema,
        },
        set: {
            input: setInputSchema,
            output: valueSchema,
        },
    },
    events: {
        changed: {
            schema: changedSchema,
        },
        shortfall: {
            schema: shortfallSchema,
        },
    },
});
