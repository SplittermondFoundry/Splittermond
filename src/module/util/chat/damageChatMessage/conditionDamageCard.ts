import type SplittermondActor from "module/actor/actor";
import { AgentReference } from "module/data/references/AgentReference";
import type { StatusEffectDataModel } from "module/item/dataModel/StatusEffectDataModel";
import { CostBase } from "../../costs/costTypes";
import { conditionDamageFormula } from "../../damage/conditionDamage";
import { DamageRoll } from "../../damage/DamageRoll";
import { DamageInitializer } from "./initDamage";

export async function createConditionDamageCard(
    actor: SplittermondActor,
    name: string,
    condition: StatusEffectDataModel,
    whisper: string[],
    occurrences: number
) {
    const input = condition.damage.stringInput;
    const hasHealthLevels = /GS|HL/i.test(input);
    const healthPoints = hasHealthLevels ? await actor.healthPointsPerLevel.calculate() : 0;
    const formula = conditionDamageFormula(input, healthPoints, condition.damagePerLevel ? condition.level : 1);
    return DamageInitializer.rollFromDamageRoll(
        [
            {
                damageRoll: DamageRoll.from(formula, condition.features),
                damageSource: name,
                damageType: condition.damageType ?? "physical",
            },
        ],
        {
            costBase: CostBase.create(condition.costType ?? "V"),
            grazingHitPenalty: 0,
            ignoreDamageReduction: condition.ignoreDamageReduction,
            condition: {
                target: AgentReference.initialize(actor),
                whisper,
                occurrences,
                healthFormula: hasHealthLevels ? input : undefined,
            },
        },
        actor
    );
}
