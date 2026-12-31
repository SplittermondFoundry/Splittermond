import SplittermondItem from "./item";
import type { GenesisSpellOrigin, SpellIssue } from "./genesisSpell";
import AttackableItem from "./attackable-item";
import { SpellDataModelType } from "./dataModel/SpellDataModel";
import { DamageInitializer } from "../util/chat/damageChatMessage/initDamage";
import type { PrimaryCost } from "module/util/costs/PrimaryCost";
import type { CastDurationModel } from "module/item/dataModel/propertyModels/CastDurationModel";

type ProtoDamageImplement = Parameters<typeof DamageInitializer.rollFromDamageRoll>[0][number];
declare class SplittermondSpellItem extends AttackableItem(SplittermondItem) {
    type: "spell";
    readonly genesisSpell: GenesisSpellOrigin | undefined;
    readonly importIssues: SpellIssue[];
    readonly incomplete: boolean;
    system: SpellDataModelType;
    constructor(data: any, context: any, availabilityParser: any): void;

    get costs(): string;
    get enhancementCosts(): string;
    get availableIn(): any;
    update(data: any, context?: any): any;

    get skill(): any;
    get enoughFocus(): boolean;
    get difficulty(): any;
    get castDuration(): CastDurationModel;
    get range(): any;
    get effectDuration(): any;
    get effectArea(): any;
    get description(): string;
    get enhancementDescription(): any;
    get degreeOfSuccessOptions(): Exclude<SpellDataModelType["degreeOfSuccessOptions"], null | undefined>;
    get spellType(): string;
    get spellTypeList(): string[];
    get damage(): any;
    get availableInList(): any;

    roll(options: any): Promise<boolean>;
    getCostsForFinishedRoll(degreeOfSuccess: number, successful: boolean): PrimaryCost;
    getForDamageRoll(): { principalComponent: ProtoDamageImplement; otherComponents: ProtoDamageImplement[] };
}

export default SplittermondSpellItem;
