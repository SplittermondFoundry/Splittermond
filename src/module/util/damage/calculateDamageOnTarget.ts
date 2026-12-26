import SplittermondActor from "../../actor/actor";
import { DamageEvent, DamageImplement } from "./DamageEvent";
import { DamageType } from "../../config/damageTypes";
import { CostModifier } from "../costs/Cost";
import { PrimaryCost } from "../costs/PrimaryCost";
import { CostBase } from "../costs/costTypes";
import { evaluateEventImmunities, evaluateImplementImmunities, Immunity } from "./immunities";

export type EventReport = Pick<DamageEvent, "causer" | "grazingHitPenalty" | "costBase" | "ignoreDamageReduction">;

export interface UserReporter {
    set target(value: SplittermondActor);

    set totalFromImplements(value: CostModifier);

    set overriddenReduction(value: CostModifier);

    set totalDamage(value: CostModifier);

    set event(event: EventReport);

    set immunity(immunity: Immunity | undefined);

    set resolvedDamageReduction(value: CostModifier);

    addRecord(
        implementName: string,
        damageType: DamageType,
        baseDamage: CostModifier,
        appliedDamage: CostModifier,
        immunity?: Immunity
    ): void;
}

export class NoReporter implements UserReporter {
    set target(__: SplittermondActor) {}

    set totalFromImplements(__: CostModifier) {}

    set overriddenReduction(__: CostModifier) {}

    set totalDamage(__: CostModifier) {}

    set event(__: EventReport) {}

    set immunity(__: Immunity | undefined) {}

    set resolvedDamageReduction(__: CostModifier) {}

    addRecord(): void {}
}

export async function calculateDamageOnTarget(
    event: DamageEvent,
    target: SplittermondActor,
    reporter: UserReporter = new NoReporter()
): Promise<PrimaryCost> {
    reporter.event = event;
    reporter.target = target;

    const [damageReduction, protectedDamageReduction, resistances, weaknesses] = await Promise.all([
        target.damageReduction.calculate(),
        event.ignoreDamageReduction ? 0 : target.protectedDamageReduction.calculate(),
        target.resistances.calculate(),
        target.weaknesses.calculate(),
    ]);
    reporter.resolvedDamageReduction = event.costBase.multiply(damageReduction);

    const damageCalculator = new AddedDamageCalculator(event.costBase, resistances, weaknesses);
    let damageBeforeGrazingAndReduction = CostModifier.zero;
    let realizedDamageReductionOverride = CostModifier.zero;

    for (const implement of event.implements) {
        const damageAdded = damageCalculator.calculateAddedDamage(implement);
        const immunity = evaluateImplementImmunities(implement, target);
        if (!immunity) {
            damageBeforeGrazingAndReduction = damageBeforeGrazingAndReduction.add(damageAdded);
            if (!event.ignoreDamageReduction) {
                realizedDamageReductionOverride = realizedDamageReductionOverride.add(implement.ignoredReductionCost);
            }
        }
        reporter.addRecord(
            implement.implementName,
            implement.damageType,
            implement.bruttoHealthCost,
            damageAdded,
            immunity
        );
    }
    const applicableOverriddenReduction = calculateApplicableOverride(
        event,
        damageReduction,
        protectedDamageReduction,
        realizedDamageReductionOverride
    );
    reporter.totalFromImplements = damageBeforeGrazingAndReduction;
    reporter.overriddenReduction = applicableOverriddenReduction;

    const grazingHitPenalty = event.costBase.multiply(event.grazingHitPenalty);
    const damageBeforeReduction = damageBeforeGrazingAndReduction.subtract(grazingHitPenalty);
    const remainingReduction = calculateActualDamageReduction(event, damageReduction, applicableOverriddenReduction);
    const totalDamage = event.costBase.add(damageBeforeReduction.subtract(remainingReduction)).round();
    reporter.totalDamage = totalDamage.toModifier(true);

    const immunity = evaluateEventImmunities(event, target);
    if (immunity) {
        reporter.immunity = immunity;
        return event.costBase.add(CostModifier.zero);
    }
    return totalDamage;
}

class AddedDamageCalculator {
    private remainingReduction: Map<DamageType, CostModifier> = new Map();

    constructor(
        private readonly costBase: CostBase,
        private readonly resistances: Record<DamageType, number>,
        private readonly weaknesses: Record<DamageType, number>
    ) {}

    calculateAddedDamage(implement: DamageImplement) {
        const damageAdjustedForWeakness = implement.bruttoHealthCost.multiply(
            Math.pow(2, this.weaknesses[implement.damageType])
        );
        //wrap in primary cost to ensure that the damage is not negative
        return this.costBase
            .add(this.getResistanceModifiedDamage(damageAdjustedForWeakness, implement.damageType))
            .round()
            .toModifier(true);
    }

    private getResistanceModifiedDamage(damage: CostModifier, damageType: DamageType) {
        const resistance = this.getResistance(damageType);
        const adjustedDamage = damage.subtract(resistance);
        this.remainingReduction.set(damageType, this.costBase.add(adjustedDamage.negate()).toModifier(true));
        return adjustedDamage;
    }

    private getResistance(damageType: DamageType): CostModifier {
        if (this.remainingReduction.has(damageType)) {
            console.warn(
                "Splittermond | Registered multiple damage sources of the same type. This is not intended. Calculation will proceed correctly, but reporting might look weird."
            );
            return this.remainingReduction.get(damageType)!;
        } else {
            return this.costBase.multiply(this.resistances[damageType]);
        }
    }
}

function calculateApplicableOverride(
    event: DamageEvent,
    damageReduction: number,
    protectedDamageReduction: number,
    realizedDamageReductionOverride: CostModifier
) {
    const allReduction = event.costBase.multiply(damageReduction);
    if (event.ignoreDamageReduction) return allReduction;
    const protectedReduction = event.costBase.multiply(protectedDamageReduction);
    const overridableReduction = allReduction.subtract(protectedReduction);
    const applicableReductionOverride = realizedDamageReductionOverride.subtract(protectedReduction);
    const overrideExcess = event.costBase
        .add(applicableReductionOverride)
        .subtract(overridableReduction)
        .toModifier(true);

    return event.costBase.add(applicableReductionOverride).subtract(overrideExcess).toModifier(true);
}

function calculateActualDamageReduction(
    event: DamageEvent,
    damageReduction: number,
    applicableReductionOverride: CostModifier
) {
    const baseReduction = event.costBase.multiply(damageReduction);
    return event.costBase.add(baseReduction.subtract(applicableReductionOverride)).toModifier(true); //Wrap in primary cost to ensure that the reduction is not negative
}
