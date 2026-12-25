import type { IModifier } from "module/modifiers";
import type { ICostModifier } from "module/util/costs/spellCostManagement";
import type {
    ActionEffectDataModel,
    HasCostModifiers,
    HasModifiers,
} from "module/activeEffect/dataModel/ActionEffectDataModel";
import { SplittermondBaseActiveEffect } from "module/data/SplittermondBaseActiveEffect";
import { and } from "module/util/util";
import { foundryApi } from "module/api/foundryApi";
import type { EffectType } from "module/activeEffect/dataModel/effectTypes";
import type SplittermondWeaponItem from "module/item/weapon";
import type SplittermondShieldItem from "module/item/shield";
import type SplittermondArmorItem from "module/item/armor";
import type { StatusEffectDataModel } from "module/item/dataModel/StatusEffectDataModel";
import type { ActiveEffectDurationData, EffectDurationData } from "module/api/ActiveEffect";
import { effectTime } from "./effectTime";

interface HasActiveFlag {
    system: { active: boolean };
}

export type DurationMode = "timed" | "channelled" | "permanent";

interface TimingInput {
    start?: { time?: number } | null;
    duration?: { units?: string; value?: number | null };
    flags?: {
        splittermond?: { durationMode?: DurationMode; preciseStart?: number | null; preciseSeconds?: number | null };
    };
}

/**
 * Splittermond system subclass of ActiveEffect.
 */
export class SplittermondActiveEffect extends SplittermondBaseActiveEffect {
    declare type: EffectType | "base";
    declare system: ActionEffectDataModel | {};
    get multiplier(): number {
        const item = this.item;
        if (!item) return 1;
        switch (item.type) {
            case "strength":
                return (item.system as { quantity?: number }).quantity ?? 1;
            case "statuseffect":
                return (item.system as StatusEffectDataModel).level;
            default:
                return 1;
        }
    }

    override get isSuppressed(): boolean {
        return super.isSuppressed || this.isSuppressedByItem;
    }

    get isSuppressedByItem(): boolean {
        const sourceItem = this.item;
        if (!sourceItem) return false;

        switch (sourceItem.type) {
            case "weapon":
                return !(sourceItem as SplittermondWeaponItem).system.equipped;
            case "shield":
                return !(sourceItem as SplittermondShieldItem).system.equipped;
            case "armor":
                return !(sourceItem as SplittermondArmorItem).system.equipped;
            case "spelleffect":
                return !(sourceItem as unknown as HasActiveFlag).system.active;
            case "statuseffect":
                return (sourceItem.system as StatusEffectDataModel).level === 0;
            default:
                return false;
        }
    }

    /**
     * Returns the {@link IModifier} collection from this effect's system data
     * if it is backed by an {@link ActionEffectDataModel},
     * otherwise an empty array.
     */
    get asModifiers(): IModifier[] {
        if (this.type === "base") return [];
        const system = this.system as HasModifiers;
        return system.asModifiers ?? [];
    }

    /**
     * Returns the {@link ICostModifier} collection from this effect's system data
     * if this effect is backed by an {@link ActionEffectDataModel},
     * otherwise an empty array.
     */
    get asCostModifiers(): ICostModifier[] {
        if (this.type === "base") return [];
        const system = this.system as HasCostModifiers;
        return system.asCostModifiers ?? [];
    }

    get durationMode(): DurationMode {
        const value = this.getFlag("splittermond", "durationMode");
        if (value === "timed" || value === "channelled" || value === "permanent") return value;
        return "permanent";
    }

    set durationMode(mode: DurationMode) {
        this.setFlag("splittermond", "durationMode", mode);
    }

    protected static override _preCleanData(
        data: TimingInput,
        options: foundry.abstract.types.DataModelCleaningOptions,
        state: object
    ): void {
        // Both fields are rounded before create/update hooks run. Partial edits can omit the mode and unit.
        const mode = data.flags?.splittermond?.durationMode;
        if (mode === "timed" || (options.partial && mode === undefined)) {
            const time = data.start?.time;
            const seconds = data.duration?.value;
            if (typeof time === "number" && !Number.isInteger(time)) timingFlags(data).preciseStart = time;
            if (
                typeof seconds === "number" &&
                !Number.isInteger(seconds) &&
                (data.duration?.units ?? "seconds") === "seconds"
            ) {
                timingFlags(data).preciseSeconds = seconds;
            }
        }
        super._preCleanData(data, options, state);
    }

    protected override _preUpdateSource(
        data: TimingInput,
        options: foundry.abstract.types.DataModelUpdateOptions,
        state: object
    ): void {
        // An integer edit may be identical to the rounded native value and otherwise produce an empty diff.
        if (this.durationMode === "timed") {
            if (data.start?.time !== undefined && this.getFlag("splittermond", "preciseStart") != null) {
                timingFlags(data).preciseStart ??= null;
            }
            if (data.duration?.value !== undefined && this.getFlag("splittermond", "preciseSeconds") != null) {
                timingFlags(data).preciseSeconds ??= null;
            }
        }
        super._preUpdateSource(data, options, state);
    }

    get worldTimeStart(): number | undefined {
        const precise = this.getFlag("splittermond", "preciseStart");
        return typeof precise === "number" && Math.round(precise) === this.start?.time ? precise : this.start?.time;
    }

    timingStart() {
        const time = foundryApi.time.worldTime;
        const actor = this.actor;
        const combat = actor && foundryApi.getCombatForActor(actor);
        return {
            start: { ...SplittermondActiveEffect.getEffectStart(combat?.started ? combat : null), time },
            "flags.splittermond.preciseStart": Number.isInteger(time) ? null : time,
        };
    }

    initializeTiming(): void {
        if (!this.actor || (this.item && !this.transfer) || this.durationMode !== "timed") return;
        this.updateSource(this.timingStart());
    }

    override get isExpiryTrackable(): boolean {
        // Foundry's expiry registry writes a one-way expired flag. System durations are reversible.
        return this.getFlag("splittermond", "durationMode") == null && super.isExpiryTrackable;
    }

    protected override _prepareDuration(duration?: EffectDurationData, context?: object): ActiveEffectDurationData {
        const prepared = super._prepareDuration(duration, context);
        if (this.durationMode !== "timed") return prepared;
        const start = this.actor ? this.worldTimeStart : undefined;
        // A world item's sheet resubmits the duration even when only the name changes.
        const precise = this.getFlag("splittermond", "preciseSeconds");
        if (prepared.units === "seconds" && typeof precise === "number" && Math.round(precise) === prepared.value) {
            prepared.value = prepared.seconds = precise;
            if (start === undefined) {
                prepared.remaining = prepared.secondsRemaining = precise;
                prepared.label = secondsLabel(precise);
            }
        }
        // Outside combat Foundry presents rounds as seconds, losing the configured end-of-tick boundary.
        const source: EffectDurationData = this.toObject().duration;
        if (source.units === "rounds") {
            prepared.units = source.units;
            prepared.value = source.value;
            prepared.expiry = source.expiry;
        } else if (start === undefined) return prepared;
        // A template shows its full tick duration until it is applied to an actor.
        const now = foundryApi.time.worldTime;
        const timing = effectTime(prepared, start ?? now, now);
        if (!timing) return prepared;
        const label = remainingLabel(prepared, timing);
        return { ...prepared, ...timing, label };
    }

    override prepareDerivedData(): void {
        super.prepareDerivedData();
        if (this.durationMode === "channelled") {
            this.duration.label = foundryApi.localize("splittermond.activeEffect.duration.channelled");
        } else if (this.durationMode === "permanent") {
            this.duration.label = foundryApi.localize("splittermond.activeEffect.duration.permanent");
        }
    }

    /**
     * Collect all {@link IModifier} instances from a collection of active effects,
     * filtering out suppressed and disabled effects.
     */
    static getModifiers(effects: Iterable<SplittermondActiveEffect>): IModifier[] {
        return getModifiers(effects, ableAndUnsuppressed);
    }
    static withFilter(func: (e: SplittermondActiveEffect) => boolean) {
        const fullFilter = and(ableAndUnsuppressed, func);
        return {
            getModifiers: (e: Iterable<SplittermondActiveEffect>) => getModifiers(e, fullFilter),
            getCostModifiers: (e: Iterable<SplittermondActiveEffect>) => getCostModifiers(e, fullFilter),
        };
    }

    /**
     * Collect all {@link ICostModifier} instances from a collection of active effects,
     * filtering out suppressed and disabled effects.
     */
    static getCostModifiers(effects: Iterable<SplittermondActiveEffect>): ICostModifier[] {
        return getCostModifiers(effects, ableAndUnsuppressed);
    }
}

function timingFlags(data: TimingInput) {
    data.flags ??= {};
    return (data.flags.splittermond ??= {});
}

function remainingLabel(prepared: ActiveEffectDurationData, timing: NonNullable<ReturnType<typeof effectTime>>) {
    if (prepared.units === "rounds") {
        if (timing.remaining === 1) return foundryApi.localize("splittermond.activeEffect.duration.oneTick");
        return `${timing.remaining} ${foundryApi.localize("splittermond.activeEffect.duration.unitTicks")}`;
    }
    if (prepared.secondsRemaining === timing.secondsRemaining && Number.isInteger(timing.secondsRemaining)) {
        return prepared.label;
    }
    return secondsLabel(timing.secondsRemaining);
}

function secondsLabel(seconds: number) {
    return foundryApi.format("splittermond.activeEffect.duration.remainingSeconds", { seconds: String(seconds) });
}

type EffectFilter = (effect: SplittermondActiveEffect) => boolean;
function ableAndUnsuppressed(effect: SplittermondActiveEffect) {
    return !effect.isSuppressed && !effect.disabled;
}

function* filterEffects(effects: Iterable<SplittermondActiveEffect>, filter: EffectFilter) {
    for (const effect of effects) {
        if (!filter(effect)) continue;
        yield effect;
    }
}

function getModifiers(effects: Iterable<SplittermondActiveEffect>, filter: EffectFilter): IModifier[] {
    const result: IModifier[] = [];
    for (const effect of filterEffects(effects, (e) => filter(e))) {
        result.push(...effect.asModifiers);
    }
    return result;
}

function getCostModifiers(effects: Iterable<SplittermondActiveEffect>, filter: EffectFilter): ICostModifier[] {
    const result: ICostModifier[] = [];
    for (const effect of filterEffects(effects, (e) => filter(e))) {
        result.push(...effect.asCostModifiers);
    }
    return result;
}
