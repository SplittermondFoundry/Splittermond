import Skill, { SpellOrAttackRollResult } from "./skill";
import {
    asString,
    condense,
    condenseCombineDamageWithModifiers,
    evaluate,
    type Expression,
    mapRoll,
    minus,
    of,
    plus,
} from "../modifiers/expressions/scalar";
import { foundryApi } from "../api/foundryApi.js";
import SplittermondActor from "./actor";
import { splittermond } from "../config";
import { initMapper } from "../util/LanguageMapper";
import { ItemFeaturesModel, mergeFeatures } from "../item/dataModel/propertyModels/ItemFeaturesModel";
import { DamageRoll } from "../util/damage/DamageRoll";
import { toDisplayFormula } from "../util/damage/util";
import { DamageModel } from "../item/dataModel/propertyModels/DamageModel";
import { SplittermondChatCard } from "module/util/chat/SplittermondChatCard";
import { AttackRollMessage } from "module/util/chat/rollMessages/attackChatMessage/AttackRollMessage";
import type { CheckReport } from "module/check";
import { totalDegreesOfSuccess } from "module/check/modifyEvaluation";
import type { SplittermondAttribute } from "module/config/attributes";
import type { DamageType } from "module/config/damageTypes";
import type { CostType } from "module/util/costs/costTypes";
import { fromExpression, isMember } from "module/util/util";
import { filterFeatures } from "module/item/itemFeatureFilter";

type Options<T extends object> = { [K in keyof T]+?: T[K] | null | undefined };

interface AttackItem {
    id: string;
    img: string;
    name: string;
    type: string;
    system: Options<AttackItemData> & { secondaryAttack?: Options<AttackItemData> };
}

interface AttackItemData {
    skill: string;
    attribute1: SplittermondAttribute | "";
    attribute2: SplittermondAttribute | "";
    skillValue: number | null;
    minAttributes: string;
    skillMod: number;
    damageLevel: number;
    range: number;
    features: ItemFeaturesModel;
    damage: DamageModel;
    weaponSpeed: number;
    damageType: DamageType;
    ignoreDamageReduction: boolean;
    costType: CostType;
}

function withDefaults(data: Options<AttackItemData>): AttackItemData {
    return {
        //@formatter:off
        get skill() {
            return data.skill ?? "";
        },
        get attribute1() {
            return data.attribute1 ?? "";
        },
        get attribute2() {
            return data.attribute2 ?? "";
        },
        get skillValue() {
            return data.skillValue ?? null;
        },
        get minAttributes() {
            return data.minAttributes ?? "";
        },
        get skillMod() {
            return data.skillMod ?? 0;
        },
        get damageLevel() {
            return data.damageLevel ?? 0;
        },
        get range() {
            return data.range ?? 0;
        },
        get features() {
            return data.features ?? new ItemFeaturesModel({ internalFeatureList: [] });
        },
        get damage() {
            return data.damage ?? new DamageModel({ stringInput: "1W6" });
        }, //assume that an attack does do some damage
        get weaponSpeed() {
            return data.weaponSpeed ?? 6;
        }, //Splittermond balances damage at 1/tick so with 6 we achieve that average
        get damageType() {
            return data.damageType ?? "physical";
        },
        get ignoreDamageReduction() {
            return data.ignoreDamageReduction ?? false;
        },
        get costType() {
            return data.costType ?? "V";
        },
        //@formatter:on
    };
}

const attributeMapper = initMapper(splittermond.attributes)
    .withTranslator((a) => `splittermond.attribute.${a}.long`)
    .andOtherMappers((a) => `splittermond.attribute.${a}.short`)
    .build();

export default class Attack {
    public readonly item: AttackItem;
    private readonly isSecondaryAttack: boolean;
    private readonly attackData: AttackItemData;

    public readonly id: string;
    public readonly img: string;
    public readonly name: string;
    public readonly skill: Skill;
    public readonly editable: boolean;
    public readonly deletable: boolean;

    static initialize(actor: SplittermondActor, item: AttackItem, secondaryAttack = false) {
        return new Attack(actor, item, secondaryAttack);
    }
    /**
     *
     * @param  actor Actor-Object of attack
     * @param  item Corresponding item for attack
     * @param  secondaryAttack Generate secondary attack of item
     */
    constructor(
        public readonly actor: SplittermondActor,
        item: AttackItem,
        secondaryAttack = false
    ) {
        this.isSecondaryAttack = secondaryAttack;
        this.attackData = withDefaults(
            secondaryAttack && item.system.secondaryAttack ? item.system.secondaryAttack : item.system
        );

        this.editable = ["weapon", "shield", "npcattack"].includes(item.type);
        this.deletable = ["npcattack"].includes(item.type);
        this.id = !this.isSecondaryAttack ? item.id : `${item.id}_secondary`;
        this.img = item.img;
        this.name = !this.isSecondaryAttack
            ? item.name
            : `${item.name} (${foundryApi.localize(`splittermond.skillLabel.${this.attackData.skill}`)})`;
        this.skill = Skill.initialize(
            this.actor,
            this.attackData.skill || this.name,
            this.attackData.attribute1,
            this.attackData.attribute2,
            this.attackData.skillValue
        );
        this.skill.addModifierPath(`skill.${this.id}`);
        if (item.type == "npcattack") this.skill.addModifierPath(`npcattacks`);
        this.item = item;

        let minAttributeMalus = 0;
        this.attackData.minAttributes.split(",").forEach((aStr) => {
            const attribute = aStr.match(/^\S+(?=\s)/)?.[0];
            const minAttributeValue = parseInt(aStr.match(/([0-9]+)$/)?.[0] ?? "0");
            if (attribute) {
                let attr = attributeMapper().toCode(attribute);
                if (attr) {
                    let diff = parseInt(this.actor.attributes[attr].value) - minAttributeValue;
                    if (diff < 0) {
                        minAttributeMalus += diff;
                    }
                }
            }
        });

        if (minAttributeMalus) {
            this.actor.modifier.add(
                `skill.${this.id}`,
                {
                    name: foundryApi.localize("splittermond.minAttributes"),
                    type: "innate",
                },
                of(minAttributeMalus)
            );
            this.actor.modifier.add(
                "weaponspeed",
                {
                    item: this.id,
                    name: foundryApi.localize("splittermond.minAttributes"),
                    type: "innate",
                },
                of(minAttributeMalus)
            );
        }

        //add skill modifier if present AND greater than 0!
        if (this.attackData.skillMod) {
            this.actor.modifier.add(
                `skill.${this.id}`,
                {
                    name: foundryApi.localize("splittermond.skillMod"),
                    type: "innate",
                },
                of(this.attackData.skillMod)
            );
        }

        if (this.attackData.damageLevel > 2) {
            this.actor.modifier.add(
                `skill.${this.id}`,
                {
                    name: foundryApi.localize("splittermond.damageLevel"),
                    type: "innate",
                },
                of(-3)
            );
        }
    }

    get range() {
        return this.attackData.range;
    }

    /**
     * Returns the features of the attack as a string, suitable for display.
     */
    get features() {
        return this.attackData.features.features;
    }

    get featuresAsRef() {
        return this.attackData.features;
    }

    getForDamageRoll() {
        const fromModifiers = this.collectModifiers().map((m) => {
            return {
                damageRoll: DamageRoll.fromExpression(m.damageExpression, m.features),
                damageType: m.damageType as DamageType,
                damageSource: m.damageSource,
            };
        });
        return {
            principalComponent: {
                damageRoll: DamageRoll.from(this.attackData.damage.calculationValue, this.attackData.features),
                damageType: this.attackData.damageType,
                damageSource: this.name,
            },
            otherComponents: fromModifiers,
        };
    }

    get damage() {
        const modifiers = this.collectModifiers()
            .map((m) => m.damageExpression)
            .reduce((a, b) => plus(a, b), of(0));
        const damage = this.attackData.damage.calculationValue;
        const mainComponent = condense(mapRoll(foundryApi.roll(damage)));
        const displayFormula = toDisplayFormula(asString(condenseCombineDamageWithModifiers(mainComponent, modifiers)));
        return displayFormula === "0" ? "" : displayFormula;
    }

    private collectModifiers() {
        const modifiers = this.actor.modifier
            .getForId("item.damage")
            .notSelectable()
            .withAttributeValuesOrAbsent("item", this.name)
            .withAttributeValuesOrAbsent("itemType", this.item.type)
            .withAttributeValuesOrAbsent("skill", this.skill.id)
            .withAttributeValuesOrAbsent("spellType")
            .getModifiers()
            .map((m) => {
                const features = mergeFeatures(
                    ItemFeaturesModel.from(m.attributes.features ?? ""),
                    filterFeatures(this.item, this.featuresAsRef)
                );
                return {
                    damageExpression: m.value,
                    features: features,
                    damageType: m.attributes.damageType ?? this.attackData.damageType,
                    damageSource: m.attributes.name ?? null,
                };
            });
        modifiers.push(...this.getImproviationBonus());
        return modifiers;
    }

    private getImproviationBonus() {
        const improviationBonus =
            !!this.actor.findItem().withType("mastery").withName("improvisation") &&
            this.attackData.features.hasFeature("Improvisiert");
        const modifier = {
            damageExpression: of(2),
            features: this.attackData.features,
            damageType: this.attackData.damageType,
            damageSource: "Improvisation",
        };
        return improviationBonus ? [modifier] : [];
    }

    get damageType() {
        return this.attackData.damageType;
    }

    get ignoreDamageReduction() {
        return this.attackData.ignoreDamageReduction;
    }

    get costType() {
        return this.attackData.costType;
    }

    get weaponSpeed() {
        return fromExpression(() => this.weaponSpeedExpression());
    }

    async weaponSpeedAsync() {
        return evaluate(this.weaponSpeedExpression());
    }

    private weaponSpeedExpression() {
        let weaponSpeed: Expression = of(this.attackData.weaponSpeed);
        const speedModifier = this.actor.modifier
            .getForId("item.weaponspeed")
            .withAttributeValuesOrAbsent("item", this.item.id, this.item.name)
            .withAttributeValuesOrAbsent("itemType", this.item.type)
            .withAttributeValuesOrAbsent("skill", this.skill.id)
            .getModifiers()
            .sumExpressions();
        weaponSpeed = minus(weaponSpeed, speedModifier);
        for (const bonus of this.getImproviationBonus()) {
            weaponSpeed = minus(weaponSpeed, bonus.damageExpression);
        }
        if (["melee", "slashing", "chains", "blades", "staffs"].includes(this.skill.id)) {
            weaponSpeed = plus(weaponSpeed, this.actor.tickMalus.expression);
        }
        return weaponSpeed;
    }

    get isRanged() {
        return isMember(splittermond.skillGroups.ranged, this.skill.id);
    }

    get isPrepared(): boolean {
        return this.isRanged ? this.actor.preparedAttacks.isPrepared(this.id) : true;
    }

    toObject() {
        return {
            id: this.id,
            img: this.img,
            name: this.name,
            skill: this.skill.toObject(),
            range: this.range,
            features: this.features,
            damage: this.damage,
            damageType: this.damageType,
            ignoreDamageReduction: this.ignoreDamageReduction,
            costType: this.costType,
            weaponSpeed: this.weaponSpeed.display,
            editable: this.editable,
            deletable: this.deletable,
            isPrepared: this.isPrepared,
            featureList: this.attackData.features.featuresAsStringList(),
        };
    }

    async makeSnapshot() {
        return {
            ...this.toObject(),
            skill: await this.skill.makeSnapshot(),
            weaponSpeed: await this.weaponSpeed.calculate(),
        };
    }

    async roll(options: Partial<Parameters<typeof this.skill.roll>[0]> = {}) {
        if (!this.actor) return false;

        const attackRollOptions = {
            type: "attack" as const,
            subtitle: this.item.name,
            difficulty: "VTD" as const,
            preSelectedModifier: [this.item.name],
            modifier: 0,
            checkMessageData: {
                weapon: {
                    ...(await this.makeSnapshot()),
                    damageImplements: this.getForDamageRoll(),
                },
            },
            ...structuredClone(options),
        };
        const result = (await this.skill.roll(attackRollOptions)) as SpellOrAttackRollResult | false;
        if (!result) {
            return false;
        }
        const checkReport = this.adaptForGrazingHit(result.report);
        const tickCost = await this.getAfterRollTickCost(checkReport);
        await SplittermondChatCard.create(this.actor, AttackRollMessage.initialize(this, checkReport, tickCost), {
            ...result.rollOptions,
            type: "attackRollMessage",
        } as any).sendToChat();
        // We need to return that to the token action bar so that it knows to delete prepared attacks
        // Ideally, attack preparation would probably be handled here though!
        return true;
    }

    public adaptForGrazingHit(checkReport: CheckReport) {
        const totalDegreesOfSuccess = checkReport.degreeOfSuccess.fromRoll + checkReport.degreeOfSuccess.modification;
        const isGrazingHit = totalDegreesOfSuccess < checkReport.maneuvers.length && checkReport.succeeded;
        const message = isGrazingHit
            ? foundryApi.localize("splittermond.grazingHit")
            : checkReport.degreeOfSuccessMessage;
        return {
            ...checkReport,
            degreeOfSuccessMessage: message,
            grazingHitPenalty: isGrazingHit ? splittermond.grazingHitBasePenalty * checkReport.maneuvers.length : 0,
        };
    }

    private async getAfterRollTickCost(checkReport: CheckReport) {
        const base = this.isRanged ? 3 + (await this.actor.tickMalus.calculate()) : await this.weaponSpeedAsync();
        const isCritSuccess =
            totalDegreesOfSuccess(checkReport) >= splittermond.check.degreeOfSuccess.criticalSuccessThreshold;
        const successReduction = isCritSuccess
            ? splittermond.attackEnhancement.criticalSuccess.weaponspeedReduction
            : 0;
        return base - successReduction;
    }
}
