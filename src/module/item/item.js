import { foundryApi } from "../api/foundryApi";
import { isGenerated, rebuildModifierEffects } from "../activeEffect/effectBuilder.ts";
import { stripSchwerpunktPrefix, substituteName, substituteSkill } from "module/activeEffect/sentinelSubstitution.ts";
import { modifiers } from "module/config/modifiers";
import { copyCompendiumEffectToItem } from "module/activeEffect/compendiumEffectAssignment.ts";
import { pipe } from "module/util/util.ts";
import { applyLiveItemModifiers } from "./deprecated/liveItemModifierFallback.ts";

/** @type {import("module/modifiers/modifierAddition").AddModifierResult extends object ? Function : never} */
let _addModifier = null;

/**
 * Inject the addModifier function produced by initializeModifiers.
 * Must be called during system init before any items are created.
 */
export function setAddModifier(addModifierFn) {
    _addModifier = addModifierFn;
}

export function getAddModifier() {
    return _addModifier;
}

export default class SplittermondItem extends Item {
    constructor(data, context = {}) {
        if (context?.splittermond?.ready) {
            super(data, context);
        } else {
            //In my opinion, this line shouldn't do anything, However, I don't have the time to test.
            foundryApi.utils.mergeObject(context, { splittermond: { ready: true } });
            const ItemConstructor = CONFIG.splittermond.Item.documentClasses[data.type];
            return ItemConstructor ? new ItemConstructor(data, context) : new SplittermondItem(data, context);
        }
    }

    prepareBaseData() {
        //console.log(`prepareBaseData() - ${this.type}: ${this.name}`);
        super.prepareBaseData();

        const data = this.system;

        //TODO: This stuff is NEVER active!
        if (data.id) {
            if (!data.description) {
                const descriptionId = `${this.type}.${data.id}.desc`;
                const descriptionText = foundryApi.localize(descriptionId);
                if (descriptionId !== descriptionText) {
                    data.description = descriptionText;
                }
            }

            if (this.type === "spell") {
                const enhancementDescriptionId = `${this.type}.${data.id}.enhan`;
                const enhancementDescriptionText = game.i18n.localize(enhancementDescriptionId);
                if (enhancementDescriptionText !== enhancementDescriptionId) {
                    data.enhancementDescription = enhancementDescriptionText;
                }
            }

            if (this.type === "strength") {
                if (data.level === false || data.level === true) {
                    data.multiSelectable = data.level;
                    data.level = 1;
                }
                if (data.quantity) {
                    data.quantity = 1;
                }
            }
        }
    }

    prepareActorData() {
        applyLiveItemModifiers(this);
    }

    /** @override */
    async _onCreate(data, options, userId) {
        await super._onCreate(data, options, userId);
        if (foundryApi.currentUser.id !== userId) return;
        const config = this.#modifierRebuildConfig();
        if (config) {
            await this.#rebuildItemModifierEffects(config);
            await this.#syncCompendiumEffectsWithName();
        }
    }

    /** @override */
    async _onUpdate(changed, options, userId) {
        await super._onUpdate(changed, options, userId);
        if (foundryApi.currentUser.id !== userId) return;
        const config = this.#modifierRebuildConfig(changed);
        if ("name" in changed) await this.#syncCompendiumEffectsWithName(!!config && this.effects.some(isGenerated));
        if (config) await this.#rebuildItemModifierEffects(config);
    }

    willChangeEffects(changed) {
        if (this.effects.some(isGenerated) && this.#modifierRebuildConfig(changed)) return true;
        return (!changed || "name" in changed) && !!this.#compendiumEffectChanges();
    }

    #modifierRebuildConfig(changed) {
        const config = this.#modifierRebuildConfigForType();
        if (changed === undefined) return config;
        // Mastery modifiers can refer to the item's name.
        if (this.type === "mastery" && "name" in changed) return config;
        return config?.rebuildTrigger(changed.system ?? {}) ? config : null;
    }

    /**
     * Per-type rebuild configuration mirroring prepareActorData's switch.
     * Returns null for item types that do not carry a `system.modifier` field.
     */
    #modifierRebuildConfigForType() {
        switch (this.type) {
            case "weapon":
                return {
                    modifierType: "equipment",
                    //minAttributes and skillMod are handled on attack level (because they exist separately for primary and secondary)
                    /**@param {Partial<WeaponDataModel>} system*/
                    rebuildTrigger: (system) => "modifier" in system || "features" in system,
                };
            case "shield":
                return {
                    modifierType: "equipment",
                    rebuildTrigger: (system) =>
                        "modifier" in system ||
                        "defenseBonus" in system ||
                        "handicap" in system ||
                        "tickMalus" in system ||
                        "minAttributes" in system,
                };
            case "armor":
                return {
                    modifierType: "equipment",
                    rebuildTrigger: (system) =>
                        "modifier" in system ||
                        "defenseBonus" in system ||
                        "handicap" in system ||
                        "tickMalus" in system ||
                        "damageReduction" in system ||
                        "minStr" in system,
                };
            case "equipment":
                return {
                    modifierType: "equipment",
                    rebuildTrigger: (system) => "modifier" in system,
                };
            case "strength":
                return {
                    modifierType: "innate",
                    rebuildTrigger: (system) => "modifier" in system,
                };
            case "statuseffect":
                return {
                    modifierType: "innate",
                    rebuildTrigger: (system) => "modifier" in system,
                };
            case "spelleffect":
                return {
                    modifierType: "magic",
                    rebuildTrigger: (system) => "modifier" in system,
                };
            case "mastery":
                return {
                    modifierType: "innate",
                    rebuildTrigger: (system) => "modifier" in system || "skill" in system,
                };
            case "npcfeature":
            case "culturelore":
                return {
                    modifierType: "innate",
                    rebuildTrigger: (system) => "modifier" in system,
                };
            default:
                return null;
        }
    }

    async #rebuildItemModifierEffects(config) {
        let modifierString = this.system.modifier ?? "";
        if (this.type === "mastery") {
            const name = stripSchwerpunktPrefix(this.name);
            modifierString = modifierString.replaceAll("${skill}", this.system.skill ?? "").replaceAll("${name}", name);
        }
        return rebuildModifierEffects(_addModifier, this, config.modifierType, modifierString);
    }

    #compendiumEffectChanges() {
        if (!["strength", "mastery"].includes(this.type)) return null;

        const targetUuid = modifiers[this.name.toLowerCase()] ?? null;
        const staleEffects = this.effects.filter((e) => {
            const sourceId = e.flags?.core?.sourceId;
            return !!sourceId && Object.values(modifiers).includes(sourceId) && sourceId !== targetUuid;
        });
        const add = targetUuid && !this.effects.some((e) => e.flags?.core?.sourceId === targetUuid) ? targetUuid : null;
        return staleEffects.length || add ? { staleEffects, add } : null;
    }

    async #syncCompendiumEffectsWithName(rebuilding = false) {
        const changes = this.#compendiumEffectChanges();
        if (!changes) return;
        const { staleEffects, add } = changes;
        if (staleEffects.length) {
            await this.deleteEmbeddedDocuments(
                "ActiveEffect",
                staleEffects.map((effect) => effect.id),
                {
                    splittermond: { effectsPending: !!add || rebuilding },
                }
            );
        }
        if (!add) return;

        const substitutor = pipe(substituteSkill(this.system.skill), substituteName(this.name));
        await copyCompendiumEffectToItem(this, add, substitutor, { splittermond: { effectsPending: rebuilding } });
    }
}
