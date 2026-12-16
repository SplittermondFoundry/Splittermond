import CheckDialog, { type CheckDialogData, type CheckDialogInput } from "../apps/dialog/check-dialog";
import { Dice } from "../check/dice";
import { Chat } from "../util/chat";
import * as Tooltip from "../util/tooltip";
import { parseRollDifficulty, RollDifficultyType } from "../util/rollDifficultyParser";
import { asString, condense, evaluate, type Expression, of, plus } from "module/modifiers/expressions/scalar";
import { foundryApi } from "../api/foundryApi";
import { splittermond } from "../config";
import { modifyEvaluation } from "module/check/modifyEvaluation";
import { DataModelSchemaType, fieldExtensions, fields, SplittermondDataModel } from "../data/SplittermondDataModel";
import SplittermondActor from "./actor";
import { ChatMessage, FoundryChatMessage } from "module/api/ChatMessage";
import type Attribute from "module/actor/attribute";
import type { IModifier } from "module/modifiers";
import type { SplittermondAttribute } from "module/config/attributes";
import { fromExpression, isMember } from "module/util/util";
import Modifiable from "module/actor/modifiable";
import { rollType, RollType } from "module/config/check";
import { CheckReport, type GenericRollEvaluation } from "module/check";
import { SplittermondSkill } from "module/config/skillGroups";
import { registerHook } from "module/hooks";
import type { CharacterDataModelType } from "module/actor/dataModel/CharacterDataModel";
import type { NpcDataModelType } from "module/actor/dataModel/NpcDataModel";

function newSkillAttribute() {
    const id = new fieldExtensions.StringEnumField({
        required: true,
        nullable: false,
        validate: (x: SplittermondAttribute | "") => x === "" || isMember(splittermond.attributes, x),
    });
    const label = new fields.SchemaField(
        {
            long: new fields.StringField({ required: true, nullable: false }),
            short: new fields.StringField({ required: true, nullable: false }),
        },
        { required: true, nullable: false }
    );
    const value = new fields.NumberField({ required: true, nullable: false, initial: 0 });
    return new fields.SchemaField({ id, value, label }, { required: true, nullable: false });
}
type SkillAttribute = { id: string; value: number; label: { short: string; long: string } };

function SkillSchema() {
    return {
        actorUuid: new fields.StringField({ required: true, nullable: false }),
        id: new fields.StringField({ required: true, nullable: false }),
        label: new fields.StringField({ required: true, nullable: false }),
        _attribute1: newSkillAttribute(),
        _attribute2: newSkillAttribute(),
        _skillValue: new fields.NumberField({ required: true, nullable: true, initial: null }),
        _modifierPath: new fields.ArrayField(new fields.StringField({}), { required: true, nullable: false }),
    };
}

type SkillType = DataModelSchemaType<typeof SkillSchema>;
export interface SkillRollOptions {
    difficulty?: RollDifficultyType;
    preSelectedModifier?: string[];
    subtitle?: string;
    title?: string;
    type?: "attack" | "spell" | "defense" | "skill";
    modifier?: number;
    checkMessageData?: Record<string, unknown>;
    rollType?: RollType;
    askUser?: boolean;
}

export type SpellOrAttackRollResult = {
    rollOptions: object;
    report: CheckReport;
};

/**
 * Skill class representing a character's skill
 * @property {string} id
 * @property {string} label
 */
export default class Skill extends Modifiable(SplittermondDataModel<SkillType>) {
    static defineSchema = SkillSchema;

    private _actor: SplittermondActor | null = null;
    private _attribute1Cache: Attribute | null = null;
    private _attribute2Cache: Attribute | null = null;
    private _cache = {
        enabled: false,
        value: null as Expression | null,
    };

    /**
     * Initializer function that replaces the constructor logic
     * @param actor Actor-Object for the skill
     * @param skill Skill name/id
     * @param attribute1 First attribute
     * @param attribute2 Second attribute
     * @param skillValue Optional skill value override
     */
    static initialize(
        actor: SplittermondActor,
        skill: string,
        attribute1?: SplittermondAttribute | "",
        attribute2?: SplittermondAttribute | "",
        skillValue: number | null = null
    ): Skill {
        const id = skill.toLowerCase().trim();
        let label = skill;
        let attr1: Attribute | null = null;
        let attr2: Attribute | null = null;

        if ((actor.system.skills as any)[skill]) {
            label = foundryApi.localize(`splittermond.skillLabel.${id}`);
            const finalAttribute1 = attribute1 ? attribute1 : (splittermond.skillAttributes as any)[skill][0];
            const finalAttribute2 = attribute2 ? attribute2 : (splittermond.skillAttributes as any)[skill][1];
            attr1 = (actor.attributes as Attribute[])[finalAttribute1];
            attr2 = (actor.attributes as Attribute[])[finalAttribute2];
        }

        const skillInstance = new Skill({
            actorUuid: actor.uuid,
            id,
            label,
            _attribute1: {
                id: (attr1?.id ?? "") as SplittermondAttribute | "",
                value: attr1?.value ?? 0,
                label: attr1?.label ?? { short: "", long: attribute1 ?? "" },
            },
            _attribute2: {
                id: (attr2?.id ?? "") as SplittermondAttribute | "",
                value: attr2?.value ?? 0,
                label: attr1?.label ?? { short: "", long: attribute2 ?? "" },
            },
            _skillValue: skillValue,
            _modifierPath: [id, "woundmalus"],
        });

        skillInstance._actor = actor;
        skillInstance._attribute1Cache = attr1;
        skillInstance._attribute2Cache = attr2;
        return skillInstance;
    }

    get actor(): SplittermondActor {
        if (this._actor === null) {
            const actor = foundryApi.utils.fromUUIDSync(this.actorUuid);
            if (!actor) {
                throw new Error(`Failed to retrieve actor with UUID: ${this.actorUuid}`);
            }
            this._actor = actor as SplittermondActor;
        }
        return this._actor;
    }

    toObject() {
        const superObject = super.toObject();
        return {
            ...superObject,
            id: this.id,
            label: this.label,
            attribute1: this.attribute1,
            attribute2: this.attribute2,
            value: this.value.display,
        };
    }

    async makeSnapshot() {
        return {
            ...this.toObject(),
            value: await this.value.calculate(),
        };
    }

    addModifierPath(...path: string[]) {
        this.updateSource({ _modifierPath: [...this._modifierPath, ...path] });
    }
    get attribute1(): SkillAttribute {
        return this._attribute1Cache?.toObject() ?? this._attribute1;
    }

    get attribute2(): SkillAttribute {
        return this._attribute2Cache?.toObject() ?? this._attribute2;
    }

    get points(): number {
        //No actual skill value can have a value of null or undefined. Therefore, if we encounter this,
        // we're dealing with a proper skill (one calculated from attributes and points), meaning that we can just
        // read out the points from the actor.
        if (isMember([null, undefined], this._skillValue)) {
            const id = this.id;
            if (isMember(splittermond.skillGroups.all, id)) {
                return (
                    (this.actor.system.skills as (CharacterDataModelType | NpcDataModelType)["skills"])[id]?.points ?? 0
                );
            } else {
                console.warn(
                    `Splittermond | Unknown skill ${id} found for actor ${this.actor.name}. Assuming a skill of 0`
                );
                return 0;
            }
        } else {
            return this._skillValue - (this.attribute1?.value || 0) - (this.attribute2?.value || 0);
        }
    }
    get baseValue() {
        return (this.attribute1?.value || 0) + (this.attribute2?.value || 0) + this.points;
    }

    get value() {
        const getExpression = () => this.valueExpression();
        return {
            ...fromExpression(getExpression),
            get display() {
                return asString(condense(getExpression(), true));
            },
        };
    }

    private valueExpression() {
        if (this._cache.enabled && this._cache.value !== null) return this._cache.value;

        let value: Expression = of(this.baseValue);
        value = plus(value, this.mod.expression);

        if (this._cache.enabled && this._cache.value === null) this._cache.value = value;
        return value;
    }

    get selectableModifier(): IModifier[] {
        const fromPath = this.actor.modifier
            .getForIds(...(this._modifierPath as any))
            .selectable()
            .getModifiers();
        const fromSkill = this.skillModifiers().selectable().getModifiers();
        fromPath.push(...fromSkill);
        return fromPath;
    }

    get isGrandmaster() {
        return this.actor.items.find(
            (i: any) => i.type === "mastery" && (i.system.isGrandmaster || 0) && i.system.skill === this.id
        );
    }

    enableCaching() {
        this._cache.enabled = true;
    }

    disableCaching() {
        this._cache.enabled = false;
        this._cache.value = null;
    }

    get maneuvers() {
        return this.actor.items.filter(
            (i: any) => i.type === "mastery" && (i.system.isManeuver || false) && i.system.skill === this.id
        );
    }

    /** @return {Record<string,number>} */
    get attributeValues(): Record<string, number> {
        const skillAttributes: Record<string, number> = {};
        [this.attribute1, this.attribute2].forEach((attribute) => {
            if (attribute?.id && attribute?.value) {
                skillAttributes[attribute.id] = attribute.value;
            }
        });
        return skillAttributes;
    }
    additionalModifiers() {
        return this.skillModifiers().notSelectable().getModifiers();
    }
    private skillModifiers() {
        return this.actor.modifier
            .getForId("actor.skills")
            .withAttributeValuesOrAbsent("attribute1", this.attribute1?.id ?? "", this.attribute2?.id ?? "")
            .withAttributeValuesOrAbsent("attribute2", this.attribute2?.id ?? "", this.attribute1?.id ?? "")
            .withAttributeValuesOrAbsent("skill", this.id);
    }

    async roll(options: SkillRollOptions): Promise<false | FoundryChatMessage | SpellOrAttackRollResult> {
        const checkData = await this.finalizeCheckInputData(
            options.preSelectedModifier,
            options.title,
            options.subtitle,
            options.difficulty,
            options.modifier,
            options.rollType,
            options.type,
            options.askUser ?? true
        );
        if (!checkData) {
            return false;
        }
        return this.rollWithInput(checkData, options);
    }

    async rollWithInput(checkData: CheckDialogData, options: SkillRollOptions, token?: TokenDocument) {
        beforeCheck.call(this, checkData);
        const principalTarget = Array.from(foundryApi.currentUser.targets)[0] as any;
        const rollDifficulty = parseRollDifficulty(checkData.difficulty);
        const hideDifficulty = rollDifficulty.isTargetDependentValue();
        if (principalTarget) {
            await rollDifficulty.evaluate(principalTarget);
        }
        const parsedDifficulty = rollDifficulty.difficulty;
        if (this.isGrandmaster && checkData.rollType && !checkData.rollType.endsWith("Grandmaster")) {
            checkData.rollType = (checkData.rollType + "Grandmaster") as RollType;
        }
        let condensedModifiers = 0;
        const mappedModifiers: {
            isMalus: boolean;
            value: string;
            description: string | undefined;
        }[] = [];
        for (const mod of checkData.modifierElements) {
            const value = await evaluate(mod.value);
            condensedModifiers += value;
            mappedModifiers.push({
                isMalus: value < 0,
                value: `${Math.abs(value)}`,
                description: mod.description,
            });
        }

        const transferObject = { parsedDifficulty, rollType: checkData.rollType, condensedModifiers };
        beforeRoll.call(this, transferObject);
        const immediateRollResult = await Dice.check(
            this,
            transferObject.parsedDifficulty,
            transferObject.rollType,
            transferObject.condensedModifiers
        );
        afterRoll.call(this, immediateRollResult);
        let rollResult = await modifyEvaluation(
            {
                ...immediateRollResult,
                skill: this.id,
                type: options.type ?? "skill",
            },
            this.actor
        );
        let skillAttributes = this.attributeValues;

        //it may make sense to revisit each value and refactor the code to only use what is really needed.
        if (options.type === "spell" || options.type === "attack") {
            const report: CheckReport = {
                skill: {
                    id: this.id as SplittermondSkill,
                    attributes: skillAttributes,
                    points: this.points,
                },
                difficulty: rollResult.difficulty,
                defenseType: rollDifficulty.defenseType,
                rollType: checkData.rollType,
                roll: {
                    total: rollResult.roll.total,
                    //check report only needs the dice total, but that is a getter. We map it here explicitly
                    dice: rollResult.roll.dice.map((die) => ({ total: die.total })),
                    tooltip: await rollResult.roll.getTooltip(),
                },
                modifierElements: [...this.#getStaticModifiersForReport(), ...mappedModifiers],
                succeeded: rollResult.succeeded,
                isFumble: rollResult.isFumble,
                isCrit: rollResult.isCrit,
                degreeOfSuccess: rollResult.degreeOfSuccess,
                degreeOfSuccessMessage: rollResult.degreeOfSuccessMessage,
                hideDifficulty,
                maneuvers: checkData.maneuvers.map((item) => ({
                    uuid: item.uuid,
                    name: item.name,
                    description: item.system.description,
                })),
            };
            afterCheck.call(this, report);
            return {
                rollOptions: ChatMessage.applyMode(
                    {
                        rolls: [rollResult.roll],
                        style: foundryApi.chatMessageStyles.OTHER,
                    },
                    checkData.messageMode
                ),
                report,
            };
        }

        let checkMessageData = {
            type: options.type || "skill",
            skill: this.id,
            skillValue: await this.value.calculate(),
            skillPoints: this.points,
            skillAttributes: skillAttributes,
            difficulty: rollResult.difficulty,
            rollType: checkData.rollType,
            modifierElements: [...this.#getStaticModifiersForReport(), ...mappedModifiers],
            succeeded: rollResult.succeeded,
            isFumble: rollResult.isFumble,
            isCrit: rollResult.isCrit,
            degreeOfSuccess: rollResult.degreeOfSuccess,
            availableSplinterpoints:
                this.actor.type === "character" ? (this.actor.system as any).splinterpoints.value : 0,
            hideDifficulty,
            maneuvers: checkData.maneuvers || [],
            ...(options.checkMessageData || {}),
        };

        return foundryApi.createChatMessage(
            await Chat.prepareCheckMessageData(
                this.actor,
                checkData.messageMode,
                rollResult.roll,
                checkMessageData,
                token
            )
        );
    }

    private resolvePresetRollType(
        programmatic: RollType | undefined,
        checkType: string | undefined
    ): RollType | undefined {
        const matchingModifiers = this.actor.modifier
            .getForId("check.require")
            .notSelectable()
            .withAttributeValuesOrAbsent("skill", this.id)
            .withAttributeValuesOrAbsent("checkType", checkType ?? "")
            .getModifiers();

        const rollTypes = matchingModifiers.map((m) => m.attributes.rollType as RollType);
        if (rollTypes.length === 0 && this.actor.defaultRollType) {
            rollTypes.push(this.actor.defaultRollType);
        }

        if (rollTypes.length === 0) {
            return programmatic;
        }

        const hasConflict = new Set(rollTypes).size > 1;

        if (hasConflict) {
            foundryApi.warnUser("splittermond.check.require.conflict");
        }

        const preset = rollTypes[0];

        if (programmatic && programmatic !== preset) {
            console.warn(
                `Splittermond | check.require modifier overrode programmatic rollType ${programmatic} with ${preset}`
            );
        }

        return preset;
    }

    async finalizeCheckInputData(
        selectedModifiers?: string[],
        title?: string,
        subtitle?: string,
        difficulty?: RollDifficultyType,
        modifier?: number,
        rollType?: RollType,
        checkType?: string,
        askUser: boolean = true
    ): Promise<CheckDialogData | null> {
        const resolvedRollType = this.resolvePresetRollType(rollType, checkType);
        if (!askUser) {
            return {
                difficulty: (difficulty || splittermond.check.defaultDifficulty).toString(),
                maneuvers: [],
                modifierElements: modifier
                    ? [{ value: of(modifier), description: foundryApi.localize("splittermond.modifier") }]
                    : [],
                messageMode: "public",
                rollType: resolvedRollType ?? "standard",
            };
        }
        return this.prepareRollDialog(selectedModifiers ?? [], title, subtitle, difficulty, modifier, resolvedRollType);
    }

    async prepareRollDialog(
        selectedModifiers: string[],
        title?: string,
        subtitle?: string,
        difficulty?: RollDifficultyType,
        modifier?: number,
        presetRollType?: RollType
    ): Promise<CheckDialogData | null> {
        const options = { preSelectedModifier: selectedModifiers, title, subtitle, difficulty, modifier };
        return CheckDialog.create(this.#buildDialogInput(options, presetRollType));
    }

    getCheckDialogInput(options: SkillRollOptions): CheckDialogInput {
        return this.#buildDialogInput(options, this.resolvePresetRollType(options.rollType, options.type));
    }

    #buildDialogInput(options: SkillRollOptions, presetRollType?: RollType): CheckDialogInput {
        const { title, subtitle, difficulty, modifier } = options;
        let selectedModifiers = options.preSelectedModifier ?? [];
        let emphasisData: CheckDialogInput["emphasis"] = [];
        let selectableModifier = this.selectableModifier;
        if (selectableModifier) {
            selectedModifiers = selectedModifiers.map((s) => s.trim().toLowerCase());
            emphasisData = selectableModifier
                .map((mod: IModifier) => [mod.attributes.name, condense(mod.value)] as const)
                .map(([key, numericValue]) => {
                    const displayValue = asString(numericValue);
                    const operator = /(?<=^\s*)[+-]/.exec(displayValue)?.[0] ?? "+";
                    const cleanedValue = displayValue.replace(/^\s*[+-]/, "").trim();
                    return {
                        name: key,
                        label: `${key} ${operator} ${cleanedValue}`,
                        value: displayValue,
                        numericValue,
                        active: selectedModifiers.includes(key.trim().toLowerCase()),
                    };
                });
        }

        let skillFormula = this.getFormula();
        skillFormula.addOperator("=");
        skillFormula.addPart(this.value.display, foundryApi.localize("splittermond.skillValueAbbrev"));

        return {
            difficulty: difficulty || splittermond.check.defaultDifficulty,
            modifier: modifier || 0,
            emphasis: emphasisData,
            messageMode: foundryApi.settings.get("core", "messageMode"),
            rollModes: foundryApi.rollModes,
            title: this.#createRollDialogTitle(title, subtitle),
            skill: this,
            skillTooltip: skillFormula.render(),
            presetRollType,
        };
    }

    #createRollDialogTitle(title?: string, subtitle?: string): string {
        const displayTitle = title || foundryApi.localize(this.label);
        const displaySubtitle = subtitle || "";
        return displaySubtitle ? displayTitle : `${displayTitle} - ${displaySubtitle}`;
    }

    #getStaticModifiersForReport() {
        return this.collectModifiers().map((mod: any) => ({
            isMalus: mod.isMalus,
            value: asString(condense(mod.value)),
            description: mod.attributes.name,
        }));
    }

    getFormula() {
        let formula = new Tooltip.TooltipFormula();
        if (this.attribute1) {
            formula.addPart(this.attribute1.value, this.attribute1.label.short);
        }
        if (this.attribute2) {
            formula.addOperator("+");
            formula.addPart(this.attribute2.value, this.attribute2.label.short);
        }
        if (this.attribute1 || this.attribute2) {
            formula.addOperator(this.points < 0 ? "-" : "+");
        }
        formula.addPart(Math.abs(this.points), foundryApi.localize("splittermond.skillPointsAbbrev"));

        this.addModifierTooltipFormulaElements(formula);
        return formula;
    }

    tooltip() {
        return this.getFormula().render();
    }
}

const present = { required: true, nullable: false } as const;
const beforeCheck = registerHook("splittermond.check.onBeforeCheck", () => [
    new fields.EmbeddedDataField(Skill, present),
    new fieldExtensions.TypedObjectField({ ...present, validate: (x: CheckDialogData) => typeof x === "object" }),
]);
const beforeRoll = registerHook("splittermond.check.onBeforeRoll", () => [
    new fields.EmbeddedDataField(Skill, present),
    new fields.SchemaField(
        {
            parsedDifficulty: new fields.NumberField(present),
            rollType: new fieldExtensions.StringEnumField({
                ...present,
                validate: (x: RollType) => isMember(Object.keys(rollType), x),
            }),
            condensedModifiers: new fields.NumberField(present),
        },
        present
    ),
]);
const afterRoll = registerHook("splittermond.check.onAfterRoll", () => [
    new fields.EmbeddedDataField(Skill, present),
    new fieldExtensions.TypedObjectField({ ...present, validate: (x: GenericRollEvaluation) => typeof x === "object" }),
]);
const afterCheck = registerHook("splittermond.check.onAfterCheck", () => [
    new fields.EmbeddedDataField(Skill, present),
    new fieldExtensions.TypedObjectField({ ...present, validate: (x: CheckReport) => typeof x === "object" }),
]);
