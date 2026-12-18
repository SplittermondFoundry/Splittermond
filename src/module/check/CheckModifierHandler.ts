import type { ModifierErrorLogger } from "module/modifiers/parsing/ParseErrors";
import { type Config, IModifier, makeConfig, ModifierHandler, type ModifierType } from "module/modifiers";
import { Expression, isZero } from "module/modifiers/expressions/scalar";
import type { ScalarModifier, Value } from "module/modifiers/parsing";
import { Modifier } from "module/activeEffect";
import type { IModifierSource } from "module/modifiers/IModifierSource";
import { type CheckSuccessState, successStates } from "module/check/modifyEvaluation";
import { initMapper, LanguageMapper } from "module/util/LanguageMapper";
import { CommonNormalizers } from "module/modifiers/impl/CommonNormalizers";
import { validateMembered } from "module/check/validateMembered";
import { modifierChoices } from "module/modifiers/ModifierConfig";

export const checkTypes = ["attack", "spell", "defense", "skill"] as const;
export const checkTypeChoices = modifierChoices(checkTypes, mapCheckTypes);

export class CheckModifierHandler extends ModifierHandler<ScalarModifier> {
    static config: Config = makeConfig({
        topLevelPath: "check",
        hasEffect: false,
        subSegments: {
            result: {
                description: "splittermond.modifierHelper.descriptions.checkResult",
                requiredAttributes: {
                    value: null,
                    category: { values: modifierChoices(successStates, mapSuccessMessage) },
                },
                optionalAttributes: {
                    skill: null,
                    spellType: { hint: "splittermond.modifierHelper.attributes.checkResultSpellType" },
                    type: {
                        values: checkTypeChoices,
                        label: "splittermond.modifierHelper.checkType",
                        hint: "splittermond.modifierHelper.attributes.checkType",
                    },
                },
            },
        },
    });
    private readonly commonNormalizers: CommonNormalizers;

    constructor(
        logErrors: ModifierErrorLogger,
        private readonly sourceItem: IModifierSource,
        private readonly modifierType: ModifierType
    ) {
        super(logErrors, CheckModifierHandler.config);
        this.commonNormalizers = new CommonNormalizers(
            this.validateDescriptor.bind(this),
            this.reportInvalidDescriptor.bind(this)
        );
    }
    protected omitForValue(value: Expression): boolean {
        return isZero(value);
    }

    protected buildModifier(modifier: ScalarModifier): IModifier[] {
        const rawSpellType = modifier.attributes.spellType;
        const spellType = typeof rawSpellType === "string" ? rawSpellType.trim().toLowerCase() : undefined;
        if ("spellType" in modifier.attributes && !spellType) {
            this.reportInvalidDescriptor(modifier.path, "spellType", String(rawSpellType));
            return [];
        }
        const emphasis = this.commonNormalizers.validatedAttribute(modifier.attributes.emphasis);
        const attributes = {
            name: emphasis ?? this.sourceItem.name,
            category: this.validateOutcomeCategory(modifier.attributes.category),
            skill: this.commonNormalizers.normalizeSkill(modifier.path, modifier.attributes.skill),
            checkType: this.validateCheckType(modifier.attributes.type),
            spellType,
            type: this.modifierType,
            emphasis,
        };
        return [
            Modifier.create(
                modifier.path,
                modifier.value,
                attributes,
                !!attributes.emphasis,
                () => this.sourceItem.actor
            ),
        ];
    }

    validateOutcomeCategory(category: Value): string | undefined {
        return validateMembered(
            "category",
            category,
            successStates,
            successStateMapper,
            this.reportInvalidDescriptor.bind(this),
            this.commonNormalizers,
            CheckModifierHandler.config.topLevelPath
        );
    }
    validateCheckType(type: Value): string | undefined {
        return validateMembered(
            "type",
            type,
            checkTypes,
            checkTypeMapper,
            this.reportInvalidDescriptor.bind(this),
            this.commonNormalizers,
            CheckModifierHandler.config.topLevelPath
        );
    }
}
const successStateMapper = initMapper(successStates)
    .withTranslator((s) => `splittermond.degreeOfSuccessClassification.${s}`)
    .andOtherMappers(mapSuccessMessage)
    .build();

function mapSuccessMessage(successState: CheckSuccessState): string {
    switch (successState) {
        case "outstanding":
            return "splittermond.successMessage.5";
        case "success":
            return "splittermond.successMessage.1";
        case "nearmiss":
            return "splittermond.failMessage.0";
        case "failure":
            return "splittermond.failMessage.1";
        case "devastating":
            return "splittermond.failMessage.5";
    }
}

export type CheckType = (typeof checkTypes)[number];

export const checkTypeMapper: () => LanguageMapper<CheckType> = initMapper(checkTypes)
    .withTranslator(mapCheckTypes)
    .andDirectMap("activeDefense", "defense")
    .build();

function mapCheckTypes(checkType: CheckType): string {
    switch (checkType) {
        case "attack":
        case "spell":
        case "skill":
            return `splittermond.${checkType}`;
        case "defense":
            return "splittermond.activeDefense";
    }
}
