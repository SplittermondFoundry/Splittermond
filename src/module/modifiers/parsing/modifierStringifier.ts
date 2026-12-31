import { isRoll } from "module/api/Roll";
import { foundryApi } from "module/api/foundryApi";
import type { ParsedModifier, Value } from "./index";
import { parseModifiers } from "./parser";

type StringifyResult = { text: string; value: Value | undefined } | { invalidAttribute: string };

export function stringifyModifier(
    { path, attributes }: Pick<ParsedModifier, "path" | "attributes">,
    { explicitSign = false } = {}
): StringifyResult {
    const fragments = [path];
    for (const [key, value] of Object.entries(attributes)) {
        if (key === "value") continue;
        const text = typeof value === "string" ? quoteAttribute(value) : stringifyModifierValue(value);
        if (!text) return { invalidAttribute: key };
        fragments.push(`${key}=${text}`);
    }
    if ("value" in attributes) {
        const value = trailingValue(attributes.value, explicitSign);
        if (!value) return { invalidAttribute: "value" };
        fragments.push(value);
    }

    const text = fragments.join(" ");
    const { modifiers, errors } = parseModifiers(text);
    const [parsed] = modifiers;
    if (errors.length || modifiers.length !== 1 || parsed.path !== path) return { invalidAttribute: "value" };
    // Quoting alone does not prevent the parser from interpreting a descriptor as a number or reference.
    for (const [key, value] of Object.entries(attributes)) {
        if (
            !(key in parsed.attributes) ||
            (key !== "value" && typeof value === "string" && parsed.attributes[key] !== value)
        )
            return { invalidAttribute: key };
    }
    if (Object.keys(parsed.attributes).length !== Object.keys(attributes).length) return { invalidAttribute: "value" };
    return { text, value: parsed.attributes.value };
}

function quoteAttribute(value: string): string | null {
    if (/[=\r\n]/.test(value)) return null;
    const quote = value.includes('"') ? "'" : '"';
    if (value.includes(quote)) return null;
    return `${quote}${value}${quote}`;
}

function trailingValue(value: Value, explicitSign: boolean): string | null {
    if (typeof value === "number" && explicitSign && value >= 0) return `+${value}`;
    const text = stringifyModifierValue(value);
    if (/[=,\r\n]/.test(text)) return null;
    if (!/\s/.test(text) || text.includes("${")) return text;
    if (foundryApi.rollInfra.validate(text.replace(/[Ww]/g, "d"))) return text.replace(/\s+/g, "");
    // A translated reference such as "Geschichte und Mythen" needs the named value form.
    const quoted = quoteAttribute(text);
    return quoted && `value=${quoted}`;
}

export function stringifyModifierValue(value: Value): string {
    if (typeof value !== "object") return String(value);
    if (isRoll(value)) return value.formula.replace(/\s+/g, "");
    return `${value.sign < 0 ? "-" : ""}\${${value.propertyPath}}`;
}
