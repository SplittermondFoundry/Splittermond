import { ItemType } from "module/config/itemTypes";
import SplittermondActor from "../actor/actor";
import type { MasteryDataModelType, SplittermondItemDataModelType, StrengthDataModelType } from "./index";
import type { IAddModifier } from "module/actor/addModifierAdapter";

export type GenesisTraitField = keyof StrengthDataModelType | keyof MasteryDataModelType;
export type GenesisTraitState = Partial<Record<GenesisTraitField | "effects", true>> & { fallback?: string | null };

declare class SplittermondItem extends Item {
    readonly actor: SplittermondActor;
    type: ItemType;
    prepareActorData(): void;
    system: SplittermondItemDataModelType;
    static genesisTraitFlags(state: GenesisTraitState): { splittermond: { genesisTrait: GenesisTraitState } };
    readonly genesisTrait: Readonly<GenesisTraitState> | undefined;
    setGenesisTrait(changes: GenesisTraitState): Promise<FoundryDocument>;
}

export function setAddModifier(addModifierFn: IAddModifier): void;
export function getAddModifier(): IAddModifier | null;
export default SplittermondItem;
