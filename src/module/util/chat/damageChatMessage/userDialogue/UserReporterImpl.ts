import { Cost, CostModifier } from "../../../costs/Cost";
import { DamageType } from "../../../../config/damageTypes";
import type { EventReport, UserReporter } from "../../../damage/calculateDamageOnTarget";
import SplittermondActor from "../../../../actor/actor";
import { Immunity } from "../../../damage/immunities";

export interface ProtoUserAdjustment {
    readonly damageAdjustment: number;
    readonly costBase: "K" | "V" | "";
    readonly costBaseChanged: boolean;
    readonly operationCancelled: boolean;
}

export interface UserReport {
    target: SplittermondActor;
    damageReduction: CostModifier;
    event: EventReport;
    records: UserReportRecord[];
    totalDamage: CostModifier;
    overriddenReduction: CostModifier;
    totalFromImplements: CostModifier;
}

export interface UserReportRecord {
    implementName: string;
    damageType: DamageType;
    baseDamage: CostModifier;
    modifiedBy: CostModifier;
    appliedDamage: CostModifier;
    immunity?: Immunity;
}

export class UserReporterImpl implements UserReporter {
    private _target: SplittermondActor | null = null;
    public _event: EventReport | null = null;
    private records: UserReportRecord[] = [];
    public totalDamage: CostModifier = new Cost(0, 0, false).asModifier();
    public overriddenReduction: CostModifier = new Cost(0, 0, false).asModifier();
    public totalFromImplements: CostModifier = new Cost(0, 0, false).asModifier();
    public immunity: Immunity | undefined;
    public resolvedDamageReduction: CostModifier = new Cost(0, 0, false).asModifier();

    set target(value: SplittermondActor) {
        this._target = value;
    }

    set event(value: EventReport) {
        this._event = value;
    }

    addRecord(
        implementName: string,
        damageType: DamageType,
        baseDamage: CostModifier,
        appliedDamage: CostModifier,
        immunity?: Immunity
    ): void {
        this.records.push({
            implementName,
            damageType,
            baseDamage,
            modifiedBy: appliedDamage.subtract(baseDamage),
            appliedDamage,
            immunity,
        });
    }

    getReport(occurrences = 1): UserReport {
        if (this._target === null) {
            throw new Error("A user report without a target is not allowed");
        }
        if (this._event === null) {
            throw new Error("A user report without an event is not allowed");
        }
        // Repeat the resolved hit so resistances and reduction apply to every occurrence.
        const sum = (cost: CostModifier) => (occurrences === 1 ? cost : cost.multiply(occurrences));
        return {
            target: this._target,
            damageReduction: sum(this.resolvedDamageReduction),
            event: this._event,
            records: this.records.map((record) => ({
                ...record,
                baseDamage: sum(record.baseDamage),
                modifiedBy: sum(record.modifiedBy),
                appliedDamage: sum(record.appliedDamage),
                immunity: this.immunity ?? record.immunity,
            })),
            totalDamage: this.immunity ? CostModifier.zero : sum(this.totalDamage),
            overriddenReduction:
                this.immunity && !this._event.ignoreDamageReduction ? CostModifier.zero : sum(this.overriddenReduction),
            totalFromImplements: this.immunity ? CostModifier.zero : sum(this.totalFromImplements),
        };
    }
}
