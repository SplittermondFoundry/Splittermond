import { DataModel } from "./DataModel";

/**
 * Minimal type declaration for Foundry's ActiveEffect document class.
 * Mirrors the pattern used by other API types (e.g. {@link FoundryChatMessage}).
 */
declare class _FoundryActiveEffect extends FoundryDocument {
    readonly id: string;
    readonly uuid: string;
    readonly parent: FoundryDocument | undefined;
    readonly name: string;
    readonly origin: string;
    readonly transfer: boolean;
    readonly disabled: boolean;
    readonly statuses: ReadonlySet<string>;

    get isSuppressed(): boolean;

    /** The source item, if this effect was transferred from an item. */
    get item(): Item | null;

    /** The owning actor or parent of the owning item, if any */
    get actor(): Actor | null;

    duration: ActiveEffectDurationData;

    start: EffectStartData | null;

    updateDuration(context?: object): ActiveEffectDurationData;

    static defineSchema(): object;
}

export interface ActiveEffectDurationData {
    value: number | null;
    units: string;
    expiry: string | null;
    expired: boolean;
    remaining: number;
    label: string;
}

export interface EffectStartData {
    combat: string | null;
    combatant: string | null;
    initiative: number | null;
    round: number | null;
    time: number;
    turn: number | null;
}

// @ts-ignore -- ActiveEffect is a Foundry global
export const FoundryActiveEffect: typeof _FoundryActiveEffect = ActiveEffect;
export type FoundryActiveEffect = _FoundryActiveEffect;

// @ts-ignore
export const FoundryActiveEffectTypeDataModel = foundry.data.ActiveEffectTypeDataModel as typeof DataModel;
