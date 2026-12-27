import { Rpc } from "@opencode/plugin";

const valueSchema = {
    type: "object",
    properties: {
        value: { type: "integer", minimum: 0, maximum: 100 },
    },
    required: ["value"],
    additionalProperties: false,
};

export const MinDiscountRpc = Rpc.define({
    id: "surplus-intelligence-min-discount",
    methods: {
        get: {
            input: { type: "object", additionalProperties: false },
            output: valueSchema,
        },
        set: {
            input: valueSchema,
            output: valueSchema,
        },
    },
    events: {
        changed: {
            schema: valueSchema,
        },
    },
});
