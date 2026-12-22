import { buildModifier, type ModifierInput } from "./buildModifier";
import type { ModifierDefinition } from "./catalogue";
import { sharpnessLimit } from "module/util/damage/util";
import { featureAdjustment, type FeatureAdjustment } from "./featureImprovementRules";

export interface FeatureAdjustmentInput {
    enabled: boolean;
    attributes: Record<string, string>;
}

export function defaultFeatureAdjustment(multiple: boolean): FeatureAdjustmentInput {
    return { enabled: multiple, attributes: { currentLevel: "0", die: "6" } };
}

const companionPaths = {
    feature: "item.addFeature",
    sharpness: "item.mergeFeature",
    speed: "item.weaponspeed",
    handicap: "handicap",
    skill: "actor.skills",
    resistance: "resistance",
} as const;

export function featureAdjustmentDefinition(
    adjustment: FeatureAdjustment,
    definitions: readonly ModifierDefinition[]
): ModifierDefinition | undefined {
    if (adjustment.kind === "manual") return undefined;
    const path = companionPaths[adjustment.kind].toLowerCase();
    const definition = definitions.find((entry) => entry.path.toLowerCase() === path);
    if (!definition) return undefined;
    return adjustment.kind === "skill"
        ? { ...definition, requiredAttributes: { value: null, skill: null, emphasis: null } }
        : definition;
}

type AdjustmentResult = { kind: "skipped" } | { kind: "invalid" } | { kind: "created"; text: string };

export function buildFeatureAdjustment(
    featureInput: ModifierInput,
    input: FeatureAdjustmentInput,
    definitions: readonly ModifierDefinition[],
    onError: (attribute: string, messageKey: string) => void = () => {}
): AdjustmentResult {
    const adjustment = featureAdjustment(featureInput.attributes.feature);
    if (!adjustment || adjustment.kind === "manual" || !input.enabled) return { kind: "skipped" };
    const definition = featureAdjustmentDefinition(adjustment, definitions);
    if (!definition) {
        onError("enabled", "splittermond.modifierHelper.adjustments.unavailable");
        return { kind: "invalid" };
    }
    const count = adjustment.countMax ? Number(featureInput.value) : 1;
    const attributes: Record<string, string> = {};
    let value = count;
    if (["feature", "sharpness", "speed"].includes(adjustment.kind)) {
        for (const key of ["item", "itemType", "skill"]) attributes[key] = featureInput.attributes[key] ?? "";
        if (adjustment.target) attributes.feature = adjustment.target;
    }
    if (adjustment.kind === "speed") {
        value = -1;
    } else if (adjustment.kind === "feature") {
        const increment = adjustment.increment ?? 1;
        value = count * increment;
    } else if (adjustment.kind === "sharpness") {
        const current = Number(input.attributes.currentLevel);
        const die = Number(input.attributes.die);
        if (
            !input.attributes.currentLevel?.trim() ||
            !Number.isInteger(current) ||
            current < 0 ||
            ![6, 10].includes(die) ||
            current >= sharpnessLimit(die)
        ) {
            onError("currentLevel", "splittermond.modifierHelper.adjustments.sharpnessLimit");
            return { kind: "invalid" };
        }
        // Merges are applied before additions. An add(+1) + merge(2) pair would incorrectly yield at least 3.
        value = Math.max(2, current + 1);
    }
    if (adjustment.kind === "skill") {
        attributes.skill = input.attributes.skill ?? "";
        attributes.emphasis = input.attributes.emphasis ?? "";
    }
    if (adjustment.kind === "resistance") attributes.damageType = input.attributes.damageType ?? "";
    const text = buildModifier(definition, { value: String(value), attributes }, onError);
    return text === null ? { kind: "invalid" } : { kind: "created", text };
}
