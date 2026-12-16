import { parseModifiers, stringifyModifier, stringifyModifierValue, type Value } from "module/modifiers/parsing";
import type { ModifierDefinition } from "./catalogue";
import { normalizeValue } from "module/modifiers/parsing/normalizer";
import { parseCostString } from "module/util/costs/costParser";
import { isUnscaledFeature } from "./featureValue";

export interface ModifierInput {
    value: string;
    attributes: Record<string, string>;
}

export function buildModifier(
    definition: ModifierDefinition,
    input: ModifierInput,
    onError: (attribute: string, messageKey: string) => void = () => {}
): string | null {
    const invalid = (attribute: string, reason: string) => {
        onError(attribute, `splittermond.modifierHelper.errors.${reason}`);
        return null;
    };
    if (definition.pathSelection) {
        const { attribute, variants } = definition.pathSelection;
        const variant = variants.find((entry) => entry.value === input.attributes[attribute]);
        if (!variant) return invalid(attribute, "required");
        const attributes = { ...input.attributes };
        delete attributes[attribute];
        return buildModifier(variant.definition, { ...input, attributes }, onError);
    }
    const attributes: Record<string, Value> = {};
    const keys = Object.keys({ ...definition.requiredAttributes, ...definition.optionalAttributes }).filter(
        (key) => key !== "value"
    );
    for (const key of keys) {
        const value = input.attributes[key]?.trim() ?? "";
        if (!value) {
            if (Object.prototype.hasOwnProperty.call(definition.requiredAttributes, key))
                return invalid(key, "required");
            continue;
        }
        attributes[key] = value;
    }
    if (Object.prototype.hasOwnProperty.call(definition.requiredAttributes, "value")) {
        // Feature modifiers need a positive value internally, including features without a level.
        const value = isUnscaledFeature(definition, input.attributes.feature) ? "1" : input.value.trim();
        if (!value) return invalid("value", "required");
        const numeric = Number(value);
        if (
            /^item\.(addFeature|mergeFeature)$/i.test(definition.path) &&
            Number.isFinite(numeric) &&
            (!Number.isInteger(numeric) || numeric <= 0)
        )
            return invalid("value", "featureLevel");
        if (
            definition.path.toLowerCase() === "lowerfumbleresult" &&
            Number.isFinite(numeric) &&
            !Number.isInteger(numeric)
        )
            return invalid("value", "fumbleLevels");
        const normalizedValue = Number.isFinite(numeric) ? numeric : value;
        const valueChoices = definition.requiredAttributes.value?.values;
        if (valueChoices?.length && !valueChoices.some((choice) => choice.value === String(normalizedValue)))
            return invalid("value", "valueChoice");
        attributes.value = normalizedValue;
    }

    const result = stringifyModifier(
        { path: definition.path, attributes },
        {
            explicitSign: !definition.isCostModifier && !definition.path.toLowerCase().endsWith(".multiplier"),
        }
    );
    if ("invalidAttribute" in result) {
        const key = result.invalidAttribute;
        return invalid(key, key === "value" ? "valueSyntax" : "attributeSyntax");
    }
    if (definition.isCostModifier && typeof result.value === "string") {
        const value = normalizeValue(result.value);
        // The cost parser represents malformed cost strings as zero instead of reporting an error.
        if (typeof value === "string" && parseCostString(value).toString() === "0")
            return invalid("value", "costSyntax");
    }
    return result.text;
}

export function readModifierInput(
    raw: string,
    definitions: readonly ModifierDefinition[]
): { definition: ModifierDefinition; input: ModifierInput } | null {
    const parsed = parseModifiers(raw);
    if (parsed.errors.length || parsed.modifiers.length !== 1) return null;
    const modifier = parsed.modifiers[0];
    const pathMatches = (entry: ModifierDefinition) => entry.path.toLowerCase() === modifier.path.toLowerCase();
    const definition = definitions.find((entry) =>
        entry.pathSelection
            ? entry.pathSelection.variants.some((variant) => pathMatches(variant.definition))
            : pathMatches(entry)
    );
    if (!definition) return null;
    const attributes: Record<string, string> = {};
    if (definition.pathSelection) {
        const { attribute, variants } = definition.pathSelection;
        attributes[attribute] = variants.find((variant) => pathMatches(variant.definition))!.value;
    }
    let value = "";
    for (const [key, parsedValue] of Object.entries(modifier.attributes)) {
        const text = stringifyModifierValue(parsedValue);
        if (key === "value") value = text;
        else attributes[key] = text;
    }
    return { definition, input: { value, attributes } };
}
